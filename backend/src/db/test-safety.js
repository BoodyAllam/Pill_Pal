const PROD_LIKE_NAMES = new Set(['prod', 'production', 'live', 'main', 'master', 'staging', 'pillpal']);

/**
 * Validates that TEST_DATABASE_URL points strictly to a dedicated test database and never to
 * production or DATABASE_URL. Credentials are never included in thrown error messages.
 */
export function assertSafeTestDatabaseUrl(testUrl, prodUrl = process.env.DATABASE_URL) {
  if (!testUrl || typeof testUrl !== 'string' || !testUrl.trim()) {
    throw new Error('TEST_DATABASE_URL must be non-empty.');
  }
  if (prodUrl && testUrl.trim() === prodUrl.trim()) {
    throw new Error('TEST_DATABASE_URL must not match DATABASE_URL.');
  }
  let parsed;
  try {
    parsed = new URL(testUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('TEST_DATABASE_URL must use the postgres:// or postgresql:// scheme.');
  }
  const dbName = parsed.pathname.replace(/^\/+/, '').toLowerCase();
  if (!dbName) {
    throw new Error('TEST_DATABASE_URL must include a target database name.');
  }
  if (PROD_LIKE_NAMES.has(dbName) || !dbName.includes('test')) {
    throw new Error(
      `Refusing to run automated tests against database "${dbName}". ` +
      'Target database name must explicitly contain "test" (for example pillpal_test).',
    );
  }
  return { dbName, host: parsed.hostname };
}
