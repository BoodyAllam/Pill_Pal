import { ZodError } from 'zod';
import multer from 'multer';
import { ApiError, forbidden, tooMany, unauthorized, unprocessable } from './errors.js';
import { MAX_PHOTO_BYTES, MAX_PHOTOS } from './constants.js';
import { verifyAccess } from './services/auth.js';

/** Bearer token -> req.user (loaded fresh, so blocked/deleted accounts lose access immediately). */
export const authenticate = (ctx) => async (req, _res, next) => {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) throw unauthorized();
  const claims = verifyAccess(ctx, header.slice(7));
  const user = await ctx.repo.getUser(claims.sub);
  const tokenVer = claims.tv === undefined ? 0 : claims.tv;
  if (!user || user.status !== 'ACTIVE' || !Number.isInteger(tokenVer) || tokenVer !== (user.tokenVersion ?? 0)) {
    throw unauthorized('ERR_TOKEN_INVALID', 'Invalid or expired token');
  }
  req.user = { ...user, ip: req.ip };
  next();
};

/** FR-UAM-06: 403 when the role is not allowed. */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};

/** Optional auth for public endpoints that personalise when a valid token is present. */
export const optionalAuth = (ctx) => async (req, _res, next) => {
  if (!(req.headers.authorization ?? '').startsWith('Bearer ')) return next();
  return authenticate(ctx)(req, _res, next);
};

export const anonymousActor = (req, _res, next) => {
  req.actor = { id: null, role: null, ip: req.ip };
  next();
};

/** Parse a zod schema against body/query; errors become 400 ERR_VALIDATION. */
export const parse = (schema, data) => schema.parse(data ?? {});

/** Fixed-window limiter per scope + client key (FR-UAM / abuse protection). In-memory; use Redis behind several instances. */
export function rateLimit({ perMinute, clock, scope, keyFn }) {
  const hits = new Map();
  return (req, _res, next) => {
    const now = clock.now().getTime();
    const bucket = scope ?? req.path;
    const subject = keyFn ? keyFn(req) : req.ip;
    const key = `${bucket}:${subject}`;
    const rec = hits.get(key);
    if (!rec || now - rec.start >= 60_000) hits.set(key, { start: now, n: 1 });
    else if (++rec.n > perMinute) throw tooMany('ERR_RATE_LIMIT', 'Too many attempts. Please wait a minute.');
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start >= 60_000) hits.delete(k);
    next();
  };
}

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/octet-stream', // some mobile pickers send generic octet-stream; sharp verifies magic bytes
]);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
      return cb(unprocessable('ERR_IMAGE_INVALID', 'The file is not a supported image (JPEG, PNG or HEIC)'));
    }
    cb(null, true);
  },
});

// eslint-disable-next-line no-unused-vars
export function errorHandler(ctx) {
  return (err, req, res, _next) => {
    let status = 500;
    let body = { code: 'ERR_INTERNAL', message: 'Something went wrong' };
    if (err instanceof ApiError) {
      status = err.status;
      body = { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) };
    } else if (err instanceof ZodError) {
      status = 400;
      body = {
        code: 'ERR_VALIDATION',
        message: 'Some fields are invalid',
        details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      };
    } else if (err instanceof multer.MulterError) {
      status = 422;
      body = err.code === 'LIMIT_FILE_SIZE'
        ? { code: 'ERR_PHOTO_TOO_LARGE', message: 'Each photo must be at most 5 MB' }
        : { code: 'ERR_PHOTO_COUNT', message: `Upload at most ${MAX_PHOTOS} photos` };
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      body = { code: 'ERR_BAD_JSON', message: 'Request body is not valid JSON' };
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      body = { code: 'ERR_TOO_LARGE', message: 'Request body too large' };
    } else {
      console.error('[error]', req.method, req.path, err);
    }
    res.status(status).json(body);
  };
}
