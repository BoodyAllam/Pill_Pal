import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { DEFAULT_PARAMS } from '../constants.js';
import { conflict, unprocessable } from '../errors.js';
import { runMigrations } from './migrator.js';

// Global parsers for real `pg`: return UTC ISO strings and YYYY-MM-DD text instead of JS Date objects.
pg.types.setTypeParser(1184, (v) => (v === null ? null : new Date(v).toISOString()));
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

const DATE_ONLY_COLS = new Set(['expiry_date', 'license_expiry']);
const JSON_COLS = new Set(['payload', 'inspection_checklist', 'params', 'details']);
const INTERNAL_COLS = new Set(['seq']);

const COLS = {
  governorates: ['id', 'name_en', 'name_ar', 'lat', 'lng'],
  categories: ['id', 'name_en', 'name_ar'],
  partners: [
    'id', 'type', 'name_en', 'name_ar', 'address_en', 'address_ar',
    'governorate_id', 'license_no', 'license_expiry', 'lat', 'lng', 'working_hours', 'status',
    'license_status', 'license_verified_at', 'license_verified_by', 'license_note',
  ],
  catalog_items: [
    'id', 'name_en', 'name_ar', 'active_ingredient', 'strength', 'dosage_form',
    'category', 'category_id', 'rx_required', 'restricted', 'restriction_reason', 'active',
  ],
  users: [
    'id', 'name', 'mobile', 'email', 'password_hash', 'role', 'governorate_id', 'area', 'language',
    'verification_level', 'status', 'block_reason', 'partner_id', 'token_version', 'policy_version', 'policy_accepted_at', 'created_at', 'updated_at',
  ],
  otp_challenges: ['key', 'purpose', 'mobile', 'code_hash', 'attempts', 'expires_at', 'last_sent_at', 'payload'],
  refresh_tokens: ['id', 'user_id', 'token_hash', 'token_version', 'expires_at', 'revoked_at'],
  listings: [
    'id', 'donor_id', 'catalog_id', 'name_en', 'name_ar', 'active_ingredient', 'strength', 'dosage_form',
    'quantity', 'expiry_date', 'batch_no', 'storage_condition', 'pack_status', 'governorate_id', 'area', 'lat', 'lng',
    'partner_id', 'rx_required', 'status', 'reviewer_id', 'review_note', 'reviewed_at', 'submitted_at', 'declared_at',
    'created_at', 'updated_at',
  ],
  listing_images: ['id', 'listing_id', 'type', 'storage_uri', 'checksum', 'created_at'],
  reviews: [
    'id', 'listing_id', 'reviewer_id', 'decision',
    'chk_identity', 'chk_expiry', 'chk_packaging', 'chk_storage', 'chk_not_restricted', 'note', 'created_at',
  ],
  requests: [
    'id', 'listing_id', 'seeker_id', 'quantity', 'partner_id', 'prescription_uri', 'status', 'respond_by',
    'cancel_reason', 'cancelled_by', 'created_at', 'updated_at',
  ],
  handovers: [
    'request_id', 'dropoff_code', 'collection_code', 'codes_expire_at', 'dropoff_used_at', 'collection_used_at',
    'inspection_result', 'inspection_checklist', 'inspection_note', 'received_staff_id', 'received_at',
    'released_staff_id', 'released_at', 'identity_checked', 'prescription_verified',
    'needs_disposition', 'disposition', 'disposition_note', 'disposition_by', 'disposition_at',
  ],
  notifications: ['id', 'user_id', 'template', 'params', 'mandatory', 'channels', 'read_at', 'created_at'],
  notification_preferences: ['user_id', 'push', 'sms', 'email'],
  reports: ['id', 'reporter_id', 'target_type', 'target_id', 'category', 'description', 'status', 'resolution_note', 'resolved_by', 'resolved_at', 'created_at'],
  devices: ['user_id', 'token', 'platform', 'updated_at'],
  audit_logs: ['id', 'actor_id', 'role', 'action', 'object_type', 'object_id', 'ip', 'details', 'created_at'],
};

function toRecord(row) {
  if (!row) return null;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (INTERNAL_COLS.has(k)) continue;
    if (v instanceof Date) {
      out[camel(k)] = DATE_ONLY_COLS.has(k) ? v.toISOString().slice(0, 10) : v.toISOString();
    } else {
      out[camel(k)] = v;
    }
  }
  if (('passwordHash' in out || 'tokenHash' in out) && out.tokenVersion == null) out.tokenVersion = 0;
  return out;
}

const dbValue = (col, v) => (JSON_COLS.has(col) && v !== null && v !== undefined ? JSON.stringify(v) : v);

function sanitizeDbError(err) {
  if (!err || typeof err !== 'object') return new Error('Database operation failed');
  if (err.code === '23505') {
    if (err.constraint?.includes('mobile')) return conflict('ERR_MOBILE_EXISTS', 'An account with this mobile number already exists');
    if (err.constraint?.includes('email')) return conflict('ERR_EMAIL_EXISTS', 'This email is already in use');
    return conflict('ERR_CONFLICT', 'A record with this unique value already exists');
  }
  if (err.code === '23503') return unprocessable('ERR_REFERENCE_INVALID', 'Referenced record does not exist');
  if (err.code === '23514') return unprocessable('ERR_VALIDATION_CONSTRAINT', 'Record violates a database constraint');
  return err;
}

export function buildPoolConfig(url, opts = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// scheme.');
  }
  const sslMode = opts.sslMode ?? parsed.searchParams.get('sslmode');
  let ssl;
  if (sslMode === 'require' || sslMode === 'verify-full' || sslMode === 'true') {
    ssl = { rejectUnauthorized: true };
  } else if (sslMode === 'no-verify') {
    ssl = { rejectUnauthorized: false };
  } else if (sslMode === 'disable' || sslMode === 'false') {
    ssl = false;
  }

  return {
    connectionString: url,
    max: opts.poolMax ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: opts.statementTimeoutMs ?? 15_000,
    idle_in_transaction_session_timeout: opts.idleInTxTimeoutMs ?? 30_000,
    ...(ssl !== undefined ? { ssl } : {}),
    ...(opts.schemaName ? { options: `-c search_path=${opts.schemaName}` } : {}),
  };
}

/**
 * PostgreSQL implementation of the repository interface (src/db/repository.md).
 * Supports both real `pg.Pool` connections and an injected compatible pool for testing.
 */
export async function createPgRepo(url, opts = {}) {
  const { isolatedSchema = false, pool: injectedPool = null, runMigrationsOnInit = false } = opts;
  const schemaName = isolatedSchema ? `t_${crypto.randomBytes(6).toString('hex')}` : null;
  if (schemaName && !injectedPool) {
    const boot = new pg.Client(buildPoolConfig(url, opts));
    try {
      await boot.connect();
      await boot.query(`CREATE SCHEMA ${schemaName}`);
    } catch (err) {
      const safe = new Error(`Failed to initialize PostgreSQL repository (${err.code ?? 'DB_INIT_ERROR'}): ${err.message}`);
      safe.cause = err;
      throw safe;
    } finally {
      await boot.end().catch(() => {});
    }
  }
  const pool = injectedPool ?? new pg.Pool(buildPoolConfig(url, { ...opts, schemaName }));
  const ownsPool = !injectedPool;

  if (ownsPool) {
    pool.on('error', (err) => {
      console.error('[pg-pool]', err.code ?? 'POOL_ERROR', err.message);
    });
  }

  try {
    if (schemaName) {
      if (injectedPool) await pool.query(`CREATE SCHEMA ${schemaName}`);
      await runMigrations(pool);
    } else if (runMigrationsOnInit) {
      await runMigrations(pool);
    } else {
      await pool.query('SELECT 1');
    }
  } catch (err) {
    if (ownsPool) await pool.end().catch(() => {});
    const safe = new Error(`Failed to initialize PostgreSQL repository (${err.code ?? 'DB_INIT_ERROR'}): ${err.message}`);
    safe.cause = err;
    throw safe;
  }

  const als = new AsyncLocalStorage();
  const runner = () => als.getStore()?.client ?? pool;
  const inTx = () => !!als.getStore();

  const query = async (sql, params = []) => {
    try {
      return await runner().query(sql, params);
    } catch (err) {
      throw sanitizeDbError(err);
    }
  };
  const many = async (sql, params = []) => (await query(sql, params)).rows.map(toRecord);
  const one = async (sql, params = []) => (await many(sql, params))[0] ?? null;

  async function insertRow(table, rec) {
    const allowed = COLS[table];
    const cols = Object.keys(rec).map(snake).filter((c) => allowed.includes(c));
    const vals = cols.map((c) => dbValue(c, rec[camel(c)]));
    const marks = cols.map((_, i) => `$${i + 1}`);
    return one(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`, vals);
  }

  async function updateRow(table, keyCol, id, patch) {
    const allowed = COLS[table];
    const cols = Object.keys(patch).map(snake).filter((c) => allowed.includes(c) && c !== keyCol);
    if (!cols.length) return one(`SELECT * FROM ${table} WHERE ${keyCol} = $1`, [id]);
    const sets = cols.map((c, i) => `${c} = $${i + 2}`);
    const vals = cols.map((c) => dbValue(c, patch[camel(c)]));
    return one(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${keyCol} = $1 RETURNING *`, [id, ...vals]);
  }

  const asList = (v) => (v === undefined || v === null ? null : Array.isArray(v) ? v : [v]);
  const inClause = (col, values, params) => {
    if (values.length === 0) return '1 = 0';
    const placeholders = values.map((v) => {
      params.push(v);
      return `$${params.length}`;
    });
    return `${col} IN (${placeholders.join(', ')})`;
  };

  let closePromise = null;
  const repo = {
    kind: 'postgres',

    async ping() {
      await query('SELECT 1');
      return true;
    },

    async tx(fn) {
      if (inTx()) return fn(repo);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await als.run({ client }, () => fn(repo));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    close() {
      if (closePromise) return closePromise;
      closePromise = (async () => {
        if (schemaName) {
          await pool.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
        }
        if (ownsPool) await pool.end();
      })();
      return closePromise;
    },

    // ----------------------------------------------------------- reference
    async putGovernorate(g) {
      await query(
        `INSERT INTO governorates (id, name_en, name_ar, lat, lng)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           name_en = EXCLUDED.name_en,
           name_ar = EXCLUDED.name_ar,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng`,
        [Number(g.id), g.nameEn, g.nameAr, g.lat, g.lng],
      );
    },
    async listGovernorates() {
      return many('SELECT * FROM governorates ORDER BY id ASC');
    },
    async getGovernorate(id) {
      const n = Number(id);
      if (!Number.isInteger(n)) return null;
      return one('SELECT * FROM governorates WHERE id = $1', [n]);
    },
    updateGovernorate(id, changes) {
      const n = Number(id);
      if (!Number.isInteger(n)) return Promise.resolve(null);
      return updateRow('governorates', 'id', n, changes);
    },
    async putCategory(c) {
      await query(
        `INSERT INTO categories (id, name_en, name_ar)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET
           name_en = EXCLUDED.name_en,
           name_ar = EXCLUDED.name_ar`,
        [Number(c.id), c.nameEn, c.nameAr],
      );
    },
    listCategories: () => many('SELECT * FROM categories ORDER BY id ASC'),
    async getCategory(id) {
      const n = Number(id);
      if (!Number.isInteger(n)) return null;
      return one('SELECT * FROM categories WHERE id = $1', [n]);
    },
    updateCategory(id, changes) {
      const n = Number(id);
      if (!Number.isInteger(n)) return Promise.resolve(null);
      return updateRow('categories', 'id', n, changes);
    },
    async putPartner(p) {
      await query(
        `INSERT INTO partners (id, type, name_en, name_ar, address_en, address_ar, governorate_id, license_no, license_expiry, lat, lng, working_hours, status, license_status, license_verified_at, license_verified_by, license_note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (id) DO UPDATE SET
           type = EXCLUDED.type,
           name_en = EXCLUDED.name_en,
           name_ar = EXCLUDED.name_ar,
           address_en = EXCLUDED.address_en,
           address_ar = EXCLUDED.address_ar,
           governorate_id = EXCLUDED.governorate_id,
           license_no = EXCLUDED.license_no,
           license_expiry = EXCLUDED.license_expiry,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           working_hours = EXCLUDED.working_hours,
           status = EXCLUDED.status,
           license_status = EXCLUDED.license_status,
           license_verified_at = EXCLUDED.license_verified_at,
           license_verified_by = EXCLUDED.license_verified_by,
           license_note = EXCLUDED.license_note`,
        [
          p.id, p.type, p.nameEn, p.nameAr, p.addressEn, p.addressAr, p.governorateId,
          p.licenseNo, p.licenseExpiry, p.lat, p.lng, p.workingHours, p.status,
          p.licenseStatus ?? 'VERIFIED', p.licenseVerifiedAt ?? null, p.licenseVerifiedBy ?? null, p.licenseNote ?? null,
        ],
      );
    },
    listPartners: () => many('SELECT * FROM partners ORDER BY id ASC'),
    getPartner: (id) => one('SELECT * FROM partners WHERE id = $1', [id]),
    updatePartner: (id, changes) => updateRow('partners', 'id', id, changes),
    async putCatalogItem(c) {
      await query(
        `INSERT INTO catalog_items (id, name_en, name_ar, active_ingredient, strength, dosage_form, category, category_id, rx_required, restricted, restriction_reason, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO UPDATE SET
           name_en = EXCLUDED.name_en,
           name_ar = EXCLUDED.name_ar,
           active_ingredient = EXCLUDED.active_ingredient,
           strength = EXCLUDED.strength,
           dosage_form = EXCLUDED.dosage_form,
           category = EXCLUDED.category,
           category_id = EXCLUDED.category_id,
           rx_required = EXCLUDED.rx_required,
           restricted = EXCLUDED.restricted,
           restriction_reason = EXCLUDED.restriction_reason,
           active = EXCLUDED.active`,
        [
          c.id, c.nameEn, c.nameAr, c.activeIngredient, c.strength, c.dosageForm,
          c.category ?? null, c.categoryId ?? null, !!c.rxRequired, !!c.restricted,
          c.restrictionReason ?? null, c.active !== false,
        ],
      );
    },
    listCatalog: () => many('SELECT * FROM catalog_items ORDER BY id ASC'),
    getCatalogItem: (id) => one('SELECT * FROM catalog_items WHERE id = $1', [id]),
    updateCatalogItem: (id, changes) => updateRow('catalog_items', 'id', id, changes),
    async listRestrictedTerms() {
      const res = await query('SELECT term FROM restricted_terms ORDER BY term ASC');
      return res.rows.map((r) => r.term);
    },
    async addRestrictedTerm(term) {
      await query('INSERT INTO restricted_terms (term) VALUES ($1) ON CONFLICT (term) DO NOTHING', [term]);
    },
    async removeRestrictedTerm(term) {
      const res = await query('DELETE FROM restricted_terms WHERE term = $1', [term]);
      return res.rowCount > 0;
    },
    async getParams() {
      const res = await query('SELECT key, value FROM business_params');
      return { ...DEFAULT_PARAMS, ...Object.fromEntries(res.rows.map((r) => [r.key, Number(r.value)])) };
    },
    async setParams(changes) {
      for (const [k, v] of Object.entries(changes)) {
        await query(
          'INSERT INTO business_params (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
          [k, v],
        );
      }
      return repo.getParams();
    },

    // --------------------------------------------------------------- users
    insertUser: (u) => insertRow('users', { tokenVersion: 0, updatedAt: u.createdAt, ...u }),
    getUser: (id) => one(`SELECT * FROM users WHERE id = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [id]),
    findUserByMobile: (mobile) => one('SELECT * FROM users WHERE mobile = $1', [mobile]),
    findUserByEmail: (email) => one('SELECT * FROM users WHERE email = $1', [email]),
    updateUser: (id, changes) => updateRow('users', 'id', id, changes),
    listUsers({ role, status } = {}) {
      const conds = [];
      const params = [];
      if (role) {
        params.push(role);
        conds.push(`role = $${params.length}`);
      }
      if (status) {
        params.push(status);
        conds.push(`status = $${params.length}`);
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      return many(`SELECT * FROM users ${where} ORDER BY created_at ASC`, params);
    },

    // ---------------------------------------------------------- otp / tokens
    getOtp: (key) => one(`SELECT * FROM otp_challenges WHERE key = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [key]),
    async putOtp(rec) {
      await query(
        `INSERT INTO otp_challenges (key, purpose, mobile, code_hash, attempts, expires_at, last_sent_at, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (key) DO UPDATE SET
           purpose = EXCLUDED.purpose,
           mobile = EXCLUDED.mobile,
           code_hash = EXCLUDED.code_hash,
           attempts = EXCLUDED.attempts,
           expires_at = EXCLUDED.expires_at,
           last_sent_at = EXCLUDED.last_sent_at,
           payload = EXCLUDED.payload`,
        [rec.key, rec.purpose, rec.mobile, rec.codeHash, rec.attempts, rec.expiresAt, rec.lastSentAt, dbValue('payload', rec.payload ?? null)],
      );
    },
    async deleteOtp(key) {
      await query('DELETE FROM otp_challenges WHERE key = $1', [key]);
    },
    insertRefresh: (rec) => insertRow('refresh_tokens', { tokenVersion: 0, ...rec }),
    getRefreshByHash: (tokenHash) => one(`SELECT * FROM refresh_tokens WHERE token_hash = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [tokenHash]),
    async revokeRefresh(id, at) {
      await query('UPDATE refresh_tokens SET revoked_at = $2 WHERE id = $1', [id, at]);
    },
    async revokeAllRefresh(userId, at) {
      await query('UPDATE refresh_tokens SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL', [userId, at]);
    },

    // ------------------------------------------------------------- listings
    insertListing: (l) => insertRow('listings', l),
    getListing: (id) => one(`SELECT * FROM listings WHERE id = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [id]),
    updateListing: (id, changes) => updateRow('listings', 'id', id, changes),
    findListings({ status, donorId, ids } = {}) {
      const conds = [];
      const params = [];
      const st = asList(status);
      if (st) conds.push(inClause('status', st, params));
      if (donorId) {
        params.push(donorId);
        conds.push(`donor_id = $${params.length}`);
      }
      if (ids) conds.push(inClause('id', ids, params));
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      return many(`SELECT * FROM listings ${where}`, params);
    },
    insertImage: (i) => insertRow('listing_images', i),
    getImage: (id) => one('SELECT * FROM listing_images WHERE id = $1', [id]),
    listImages: (listingId) => many('SELECT * FROM listing_images WHERE listing_id = $1 ORDER BY created_at ASC, seq ASC', [listingId]),
    async deleteImage(id) {
      const res = await query('DELETE FROM listing_images WHERE id = $1', [id]);
      return res.rowCount > 0;
    },

    insertReview: (r) => insertRow('reviews', r),
    listReviews({ listingId, reviewerId, limit = 100 } = {}) {
      const conds = [];
      const params = [];
      if (listingId) {
        params.push(listingId);
        conds.push(`listing_id = $${params.length}`);
      }
      if (reviewerId) {
        params.push(reviewerId);
        conds.push(`reviewer_id = $${params.length}`);
      }
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      params.push(lim);
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      return many(`SELECT * FROM reviews ${where} ORDER BY created_at DESC, seq DESC LIMIT $${params.length}`, params);
    },

    // ------------------------------------------------------------- requests
    insertRequest: (r) => insertRow('requests', r),
    getRequest: (id) => one(`SELECT * FROM requests WHERE id = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [id]),
    updateRequest: (id, changes) => updateRow('requests', 'id', id, changes),
    findRequests({ seekerId, listingId, listingIds, status, partnerId, respondByBefore } = {}) {
      const conds = [];
      const params = [];
      if (seekerId) {
        params.push(seekerId);
        conds.push(`seeker_id = $${params.length}`);
      }
      if (listingId) {
        params.push(listingId);
        conds.push(`listing_id = $${params.length}`);
      }
      if (listingIds) conds.push(inClause('listing_id', listingIds, params));
      const st = asList(status);
      if (st) conds.push(inClause('status', st, params));
      if (partnerId) {
        params.push(partnerId);
        conds.push(`partner_id = $${params.length}`);
      }
      if (respondByBefore) {
        params.push(respondByBefore);
        conds.push(`respond_by < $${params.length}`);
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      return many(`SELECT * FROM requests ${where}`, params);
    },
    insertHandover: (h) => insertRow('handovers', h),
    getHandover: (requestId) => one(`SELECT * FROM handovers WHERE request_id = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [requestId]),
    updateHandover: (requestId, changes) => updateRow('handovers', 'request_id', requestId, changes),
    async findHandoverByCode(code) {
      const h = await one(
        `SELECT * FROM handovers WHERE dropoff_code = $1 OR collection_code = $1 ${inTx() ? 'FOR UPDATE' : ''}`,
        [code],
      );
      if (!h) return null;
      return { handover: h, kind: h.dropoffCode === code ? 'DROP' : 'COLLECT' };
    },

    // -------------------------------------------------------- notifications
    insertNotification: (n) => insertRow('notifications', n),
    getNotification: (id) => one('SELECT * FROM notifications WHERE id = $1', [id]),
    listNotifications(userId, { unreadOnly = false, limit = 100 } = {}) {
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      const unreadSql = unreadOnly ? 'AND read_at IS NULL' : '';
      return many(
        `SELECT * FROM notifications WHERE user_id = $1 ${unreadSql} ORDER BY created_at DESC, seq DESC LIMIT $2`,
        [userId, lim],
      );
    },
    updateNotification: (id, changes) => updateRow('notifications', 'id', id, changes),
    async markAllNotificationsRead(userId, at) {
      await query('UPDATE notifications SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL', [userId, at]);
    },
    getPrefs: (userId) => one('SELECT * FROM notification_preferences WHERE user_id = $1', [userId]),
    async setPrefs(userId, prefs) {
      return one(
        `INSERT INTO notification_preferences (user_id, push, sms, email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET
           push = EXCLUDED.push,
           sms = EXCLUDED.sms,
           email = EXCLUDED.email
         RETURNING *`,
        [userId, !!prefs.push, !!prefs.sms, !!prefs.email],
      );
    },

    // ---------------------------------------------------- reports / devices
    insertReport: (r) => insertRow('reports', { resolutionNote: null, resolvedBy: null, resolvedAt: null, ...r }),
    getReport: (id) => one(`SELECT * FROM reports WHERE id = $1 ${inTx() ? 'FOR UPDATE' : ''}`, [id]),
    updateReport: (id, changes) => updateRow('reports', 'id', id, changes),
    listReports: () => many('SELECT * FROM reports ORDER BY created_at ASC'),
    async upsertDevice(d) {
      await query(
        `INSERT INTO devices (user_id, token, platform, updated_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, token) DO UPDATE SET
           platform = EXCLUDED.platform,
           updated_at = EXCLUDED.updated_at`,
        [d.userId, d.token, d.platform, d.updatedAt],
      );
    },
    listDevices: (userId) => many('SELECT * FROM devices WHERE user_id = $1 ORDER BY updated_at ASC', [userId]),
    async removeDevice(userId, token) {
      const res = await query('DELETE FROM devices WHERE user_id = $1 AND token = $2', [userId, token]);
      return res.rowCount > 0;
    },

    // ---------------------------------------------------------------- audit (append-only)
    async insertAudit(a) {
      await insertRow('audit_logs', a);
    },
    listAudit({ limit = 100, action, objectId } = {}) {
      const conds = [];
      const params = [];
      if (action) {
        params.push(action);
        conds.push(`action = $${params.length}`);
      }
      if (objectId) {
        params.push(objectId);
        conds.push(`object_id = $${params.length}`);
      }
      const lim = Math.max(1, Math.min(500, Number(limit) || 100));
      params.push(lim);
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      return many(`SELECT * FROM audit_logs ${where} ORDER BY created_at DESC, seq DESC LIMIT $${params.length}`, params);
    },
  };
  return repo;
}
