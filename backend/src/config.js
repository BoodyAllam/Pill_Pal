import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const bool = (v, fallback) => {
  if (v === undefined || String(v).trim() === '') return fallback;
  const s = String(v).trim().toLowerCase();
  return s === 'true' || s === '1';
};

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  'dev-only-secret-change-me-please',
  'change-me-to-a-long-random-string',
  'change-me-to-a-separate-long-random-string',
  'changeme',
  'change-me',
  'change_me',
  'super-secret-pass',
]);

const WEAK_SECRET_PATTERNS = [
  /^change[-_]?me/i,
  /^replace[-_]?me/i,
  /^dev[-_]?only/i,
  /^placeholder/i,
  /^your[-_]?secret/i,
  /^test[-_]?secret/i,
  /^pillpal([-_]?secret)?$/i,
  /^secret([-_]?key)?$/i,
  /^default([-_]?secret)?$/i,
  /^example/i,
  /^123456/,
];

function assertStrongProdSecret(name, value) {
  const trimmed = String(value ?? '').trim();
  if (KNOWN_PLACEHOLDER_SECRETS.has(trimmed.toLowerCase()) || WEAK_SECRET_PATTERNS.some((re) => re.test(trimmed))) {
    throw new Error(`${name} must not use a development, example, or placeholder secret in production.`);
  }
  if (new Set(trimmed).size < 6) {
    throw new Error(`${name} has insufficient entropy for production (generate 32+ random bytes).`);
  }
}

const parseCorsOrigins = (raw, isProd) => {
  if (raw === undefined || raw.trim() === '') return isProd ? [] : true;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
};

/**
 * All configuration comes from environment variables (see .env.example).
 * `overrides` is used by the tests.
 */
export function loadConfig(overrides = {}) {
  const env = process.env;
  const isProd = overrides.isProd ?? (env.NODE_ENV === 'production');
  const rawDemoOtp = env.DEMO_OTP === undefined ? null : (String(env.DEMO_OTP).trim() || null);
  const rawEnableDemo = bool(env.ENABLE_DEMO, !isProd);

  const cfg = {
    env: env.NODE_ENV ?? 'development',
    isProd,
    port: Number(env.PORT ?? 3000),
    databaseUrl: env.DATABASE_URL?.trim() || null,
    dbPoolMax: Number(env.DB_POOL_MAX ?? 10),
    dbSsl: env.DB_SSL?.trim() || undefined,
    dbStatementTimeoutMs: Number(env.DB_STATEMENT_TIMEOUT_MS ?? 15_000),
    dbIdleInTxTimeoutMs: Number(env.DB_IDLE_IN_TX_TIMEOUT_MS ?? 30_000),
    jwtSecret: env.JWT_SECRET ?? (isProd ? undefined : 'dev-only-secret-change-me-please'),
    qrSecret: env.QR_HMAC_SECRET?.trim() || null,
    accessTtlSec: Number(env.ACCESS_TTL_SEC ?? 15 * 60),
    refreshTtlSec: Number(env.REFRESH_TTL_SEC ?? 30 * 24 * 3600),
    bcryptCost: Number(env.BCRYPT_COST ?? 10),
    // true = reflect any origin in dev / Flutter web. Production fails closed unless explicit origins are configured.
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS, isProd),
    publicBaseUrl: (env.PUBLIC_BASE_URL ?? '').replace(/\/$/, ''),
    // Storage driver: 'disk' (single server) or 's3' (S3/MinIO/R2 object storage).
    storageDriver: (env.STORAGE_DRIVER ?? 'disk').trim().toLowerCase(),
    // Listing photos are public. Prescriptions are private and never served statically.
    uploadDir: env.UPLOAD_DIR ?? path.join(root, 'uploads', 'public'),
    privateDir: env.PRIVATE_DIR ?? path.join(root, 'uploads', 'private'),
    s3Bucket: env.S3_BUCKET?.trim() || null,
    s3Region: env.S3_REGION?.trim() || 'us-east-1',
    s3Endpoint: (env.S3_ENDPOINT?.trim() || '').replace(/\/$/, '') || null,
    s3AccessKey: env.S3_ACCESS_KEY?.trim() || null,
    s3SecretKey: env.S3_SECRET_KEY?.trim() || null,
    s3PublicBaseUrl: (env.S3_PUBLIC_BASE_URL?.trim() || '').replace(/\/$/, '') || null,
    // Fixed OTP for demos. Always null in production.
    demoOtp: isProd ? null : (env.DEMO_OTP ?? '123456'),
    enableDemo: bool(env.ENABLE_DEMO, !isProd),
    seed: bool(env.SEED_DEMO, !isProd),
    authRateLimitPerMin: Number(env.AUTH_RATE_LIMIT ?? 30),
    writeRateLimitPerMin: Number(env.WRITE_RATE_LIMIT ?? 30),
    handoverRateLimitPerMin: Number(env.HANDOVER_RATE_LIMIT ?? 60),
    adminRateLimitPerMin: Number(env.ADMIN_RATE_LIMIT ?? 120),
    searchRateLimitPerMin: Number(env.SEARCH_RATE_LIMIT ?? 60),
    externalTimeoutMs: Number(env.EXTERNAL_TIMEOUT_MS ?? 10_000),
    // External notification & messaging providers (safe log/noop defaults for local dev)
    smsProvider: (env.SMS_PROVIDER ?? 'log').trim().toLowerCase(),
    smsWebhookUrl: env.SMS_WEBHOOK_URL?.trim() || null,
    smsApiKey: env.SMS_API_KEY?.trim() || null,
    smsSenderId: env.SMS_SENDER_ID?.trim() || 'PillPal',
    twilioAccountSid: env.TWILIO_ACCOUNT_SID?.trim() || null,
    twilioAuthToken: env.TWILIO_AUTH_TOKEN?.trim() || null,
    twilioFrom: env.TWILIO_FROM?.trim() || null,
    pushProvider: (env.PUSH_PROVIDER ?? 'noop').trim().toLowerCase(),
    fcmProjectId: env.FCM_PROJECT_ID?.trim() || null,
    fcmAccessToken: env.FCM_ACCESS_TOKEN?.trim() || null,
    pushWebhookUrl: env.PUSH_WEBHOOK_URL?.trim() || null,
    pushApiKey: env.PUSH_API_KEY?.trim() || null,
    emailProvider: (env.EMAIL_PROVIDER ?? 'noop').trim().toLowerCase(),
    emailWebhookUrl: env.EMAIL_WEBHOOK_URL?.trim() || null,
    emailApiKey: env.EMAIL_API_KEY?.trim() || null,
    emailFrom: env.EMAIL_FROM?.trim() || 'no-reply@pillpal.local',
    // Number of reverse proxies in front of the API (0 = none). Needed so the rate limiter sees real client IPs.
    trustProxy: Number(env.TRUST_PROXY ?? 0),
    expiryJobIntervalMs: Number(env.EXPIRY_JOB_INTERVAL_MS ?? 15 * 60 * 1000),
    logRequests: bool(env.LOG_REQUESTS, !isProd),
    ...overrides,
  };

  if (!cfg.jwtSecret || cfg.jwtSecret.length < 16) {
    throw new Error('JWT_SECRET must be set (at least 16 characters).');
  }
  if (cfg.qrSecret !== null && cfg.qrSecret.length < 16) {
    throw new Error('QR_HMAC_SECRET must be at least 16 characters when set.');
  }
  if (cfg.isProd) {
    assertStrongProdSecret('JWT_SECRET', cfg.jwtSecret);
    if (cfg.qrSecret !== null) assertStrongProdSecret('QR_HMAC_SECRET', cfg.qrSecret);
  }
  cfg.qrSecret = cfg.qrSecret ?? cfg.jwtSecret;
  if (!['disk', 's3'].includes(cfg.storageDriver)) {
    throw new Error('STORAGE_DRIVER must be "disk" or "s3".');
  }
  if (cfg.storageDriver === 's3') {
    for (const [k, v] of [
      ['S3_BUCKET', cfg.s3Bucket],
      ['S3_ENDPOINT', cfg.s3Endpoint],
      ['S3_ACCESS_KEY', cfg.s3AccessKey],
      ['S3_SECRET_KEY', cfg.s3SecretKey],
    ]) {
      if (!v) throw new Error(`${k} must be set when STORAGE_DRIVER=s3.`);
    }
  }
  if (!['log', 'webhook', 'twilio'].includes(cfg.smsProvider)) {
    throw new Error('SMS_PROVIDER must be "log", "webhook", or "twilio".');
  }
  if (cfg.smsProvider === 'webhook' && !cfg.smsWebhookUrl) {
    throw new Error('SMS_WEBHOOK_URL must be set when SMS_PROVIDER=webhook.');
  }
  if (cfg.smsProvider === 'twilio') {
    for (const [k, v] of [
      ['TWILIO_ACCOUNT_SID', cfg.twilioAccountSid],
      ['TWILIO_AUTH_TOKEN', cfg.twilioAuthToken],
      ['TWILIO_FROM', cfg.twilioFrom],
    ]) {
      if (!v) throw new Error(`${k} must be set when SMS_PROVIDER=twilio.`);
    }
  }
  if (!['noop', 'fcm', 'webhook'].includes(cfg.pushProvider)) {
    throw new Error('PUSH_PROVIDER must be "noop", "fcm", or "webhook".');
  }
  if (cfg.pushProvider === 'fcm') {
    if (!cfg.fcmProjectId || !cfg.fcmAccessToken) {
      throw new Error('FCM_PROJECT_ID and FCM_ACCESS_TOKEN must be set when PUSH_PROVIDER=fcm.');
    }
  }
  if (cfg.pushProvider === 'webhook' && !cfg.pushWebhookUrl) {
    throw new Error('PUSH_WEBHOOK_URL must be set when PUSH_PROVIDER=webhook.');
  }
  if (!['noop', 'webhook'].includes(cfg.emailProvider)) {
    throw new Error('EMAIL_PROVIDER must be "noop" or "webhook".');
  }
  if (cfg.emailProvider === 'webhook' && !cfg.emailWebhookUrl) {
    throw new Error('EMAIL_WEBHOOK_URL must be set when EMAIL_PROVIDER=webhook.');
  }
  if (cfg.isProd && (rawDemoOtp || cfg.demoOtp)) throw new Error('DEMO_OTP must not be used in production.');
  if (cfg.isProd && (cfg.enableDemo || (overrides.enableDemo === undefined && rawEnableDemo))) {
    throw new Error('ENABLE_DEMO must not be enabled in production.');
  }
  if (cfg.isProd && cfg.seed) throw new Error('SEED_DEMO must not be enabled in production.');
  if (cfg.databaseUrl) {
    let parsedDb;
    try {
      parsedDb = new URL(cfg.databaseUrl);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
    }
    if (!['postgres:', 'postgresql:'].includes(parsedDb.protocol)) {
      throw new Error('DATABASE_URL must use postgres:// or postgresql://.');
    }
  } else if (cfg.isProd) {
    throw new Error('DATABASE_URL must be set in production (in-memory fallback is disabled).');
  }
  if (cfg.isProd) {
    if (cfg.corsOrigins === true) {
      throw new Error('CORS_ORIGINS must be explicitly configured in production (wildcard reflection is not allowed).');
    }
    if (cfg.corsOrigins !== false) {
      if (!Array.isArray(cfg.corsOrigins) || cfg.corsOrigins.length === 0 || cfg.corsOrigins.includes('*')) {
        throw new Error('CORS_ORIGINS must contain one or more explicit origins in production (wildcards are not allowed).');
      }
      for (const origin of cfg.corsOrigins) {
        let parsed;
        try {
          parsed = new URL(origin);
        } catch {
          throw new Error(`Invalid CORS_ORIGINS entry: "${origin}". Must be an explicit http/https origin.`);
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
          throw new Error(`Invalid CORS_ORIGINS entry: "${origin}". Provide scheme + host (+ optional port) only.`);
        }
      }
    }
  }
  return cfg;
}
