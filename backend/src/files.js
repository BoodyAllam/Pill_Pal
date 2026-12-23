import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { notFound, unprocessable } from './errors.js';
import { newId, sha256 } from './util.js';
import { MAX_PHOTO_BYTES } from './constants.js';

const SAFE_URI_RE = /^[A-Za-z0-9._-]+$/;

/** Rejects path traversal attempts (/, \, .., null bytes) on storage keys/filenames. */
export function assertSafeUri(uri) {
  const s = String(uri ?? '');
  if (!s || s === '.' || s === '..' || s.includes('..') || !SAFE_URI_RE.test(s)) {
    throw unprocessable('ERR_IMAGE_INVALID', 'Invalid file identifier');
  }
  return s;
}

/**
 * Validates and re-encodes an uploaded photo.
 * - Rejects anything that is not a real image (422 ERR_IMAGE_INVALID).
 * - rotate() applies the EXIF orientation, then re-encoding drops ALL metadata,
 *   including GPS location (FR-LST-02).
 * - Resizes to max 1600 px and compresses (FR-LST-02).
 */
export async function processImage(buffer) {
  if (!buffer || buffer.length === 0) throw unprocessable('ERR_IMAGE_INVALID', 'Empty file');
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw unprocessable('ERR_PHOTO_TOO_LARGE', 'Each photo must be at most 5 MB');
  }
  try {
    const out = await sharp(buffer, { failOn: 'error' })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
    return { buffer: out, checksum: sha256(out.toString('base64')) };
  } catch {
    throw unprocessable('ERR_IMAGE_INVALID', 'The file is not a supported image (JPEG, PNG or HEIC)');
  }
}

/**
 * Local-disk storage adapter (single API instance).
 * Public files = listing photos (random unguessable names). Private = prescriptions.
 */
export function createDiskStorage({ uploadDir, privateDir, publicBaseUrl }) {
  const save = async (dir, buffer) => {
    await fs.mkdir(dir, { recursive: true });
    const uri = `${newId()}.jpg`;
    await fs.writeFile(path.join(dir, uri), buffer);
    return uri;
  };
  return {
    kind: 'disk',
    savePublic: (buffer) => save(uploadDir, buffer),
    savePrivate: (buffer) => save(privateDir, buffer),
    readPrivate: (uri) => fs.readFile(path.join(privateDir, assertSafeUri(uri))),
    readPublic: (uri) => fs.readFile(path.join(uploadDir, assertSafeUri(uri))),
    deletePublic: (uri) => fs.rm(path.join(uploadDir, assertSafeUri(uri)), { force: true }),
    deletePrivate: (uri) => fs.rm(path.join(privateDir, assertSafeUri(uri)), { force: true }),
    publicUrl: (uri) => `${publicBaseUrl}/files/${assertSafeUri(uri)}`,
  };
}

const hmacBuf = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest();

/** Builds AWS Signature Version 4 headers for path-style S3 / MinIO / R2 requests. */
export function signS3Request({ method, url, region, accessKey, secretKey, payloadHash, contentType, now = new Date() }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const headers = {
    host: u.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(contentType ? { 'content-type': contentType } : {}),
  };
  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [method, u.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');

  const kDate = hmacBuf(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacBuf(kDate, region);
  const kService = hmacBuf(kRegion, 's3');
  const kSigning = hmacBuf(kService, 'aws4_request');
  const signature = hmacBuf(kSigning, stringToSign).toString('hex');

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/**
 * S3-compatible object storage adapter (AWS S3, MinIO, Cloudflare R2, DigitalOcean Spaces).
 * Uses path-style object URLs (`<s3Endpoint>/<s3Bucket>/<public|private>/<uri>`) signed with SigV4.
 */
export function createS3Storage(cfg, { fetchFn = fetch, nowFn = () => new Date(), timeoutMs = cfg.externalTimeoutMs ?? 15_000 } = {}) {
  const endpoint = cfg.s3Endpoint.replace(/\/$/, '');
  const bucket = cfg.s3Bucket;
  const region = cfg.s3Region ?? 'us-east-1';
  const publicBase = cfg.s3PublicBaseUrl || `${endpoint}/${bucket}/public`;

  const objectUrl = (prefix, uri) => `${endpoint}/${bucket}/${prefix}/${assertSafeUri(uri)}`;

  const request = async (method, prefix, uri, body = null, contentType = null) => {
    const url = objectUrl(prefix, uri);
    const payloadHash = body ? sha256(body) : sha256('');
    const headers = signS3Request({
      method,
      url,
      region,
      accessKey: cfg.s3AccessKey,
      secretKey: cfg.s3SecretKey,
      payloadHash,
      contentType,
      now: nowFn(),
    });
    const res = await fetchFn(url, {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(body ? { body } : {}),
    });
    if (res.status === 404 && method === 'GET') throw notFound('ERR_NOT_FOUND', 'Stored file not found');
    if (res.status === 404 && method === 'DELETE') return res;
    if (!res.ok) throw new Error(`Object storage ${method} failed with status ${res.status}`);
    return res;
  };

  return {
    kind: 's3',
    async savePublic(buffer) {
      const uri = `${newId()}.jpg`;
      await request('PUT', 'public', uri, buffer, 'image/jpeg');
      return uri;
    },
    async savePrivate(buffer) {
      const uri = `${newId()}.jpg`;
      await request('PUT', 'private', uri, buffer, 'image/jpeg');
      return uri;
    },
    async readPublic(uri) {
      const res = await request('GET', 'public', uri);
      return Buffer.from(await res.arrayBuffer());
    },
    async readPrivate(uri) {
      const res = await request('GET', 'private', uri);
      return Buffer.from(await res.arrayBuffer());
    },
    async deletePublic(uri) {
      await request('DELETE', 'public', uri);
    },
    async deletePrivate(uri) {
      await request('DELETE', 'private', uri);
    },
    publicUrl: (uri) => `${publicBase}/${assertSafeUri(uri)}`,
  };
}

export function createStorage(config) {
  return config.storageDriver === 's3' ? createS3Storage(config) : createDiskStorage(config);
}
