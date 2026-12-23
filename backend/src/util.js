import crypto from 'node:crypto';

export const DAY_MS = 24 * 3600 * 1000;
export const HOUR_MS = 3600 * 1000;

/** Injectable clock so tests can move time forward (OTP expiry, 48 h window, 7-day codes...). */
export function createClock() {
  let offset = 0;
  return {
    now: () => new Date(Date.now() + offset),
    iso: () => new Date(Date.now() + offset).toISOString(),
    advance: (ms) => {
      offset += ms;
    },
  };
}

export const newId = () => crypto.randomUUID();
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('hex');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Codes avoid look-alike characters (0/O, 1/I). */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode(len = 6) {
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}
export const randomOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// ---------------------------------------------------------------- dates

/** Whole days from `now` until the YYYY-MM-DD date (end of that day, UTC). */
export function daysUntil(dateStr, now) {
  const end = Date.parse(`${dateStr}T23:59:59Z`);
  return Math.floor((end - now.getTime()) / DAY_MS);
}

export function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ------------------------------------------------------------------ geo

export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/** FR-SRC-03: distance is shown rounded to 0.5 km. */
export const roundHalfKm = (km) => Math.round(km * 2) / 2;

/** ~1 km precision, so stored coordinates can never reveal a street address. */
export const reduceCoord = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- search

/** Lower-case, strip Arabic diacritics and unify common letter variants. */
export function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[b.length];
}

/** FR-SRC-01: misspellings within edit distance 2 still match. */
export function fuzzyMatch(query, fields) {
  const q = normalizeText(query);
  if (!q) return true;
  for (const field of fields) {
    const f = normalizeText(field);
    if (f.includes(q)) return true;
    for (const word of f.split(/[\s/\-,]+/)) {
      if (!word) continue;
      if (q.length >= 4 && levenshtein(q, word) <= 2) return true;
      if (q.length >= 4 && word.length > q.length && levenshtein(q, word.slice(0, q.length)) <= 1) {
        return true;
      }
    }
  }
  return false;
}
