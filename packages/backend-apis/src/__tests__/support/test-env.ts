/** Settings for the API tests. Imported before the app, which reads them as it loads. */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'error';
process.env.ADMIN_API_KEY = 'test-admin-key';
// Nothing listens here: a test must never start a workflow on a real Temporal server.
process.env.TEMPORAL_ADDRESS = '127.0.0.1:1';
process.env.TEMPORAL_CONNECT_TIMEOUT_MS = '50';
// A test key, so what the tests store is encrypted as it is in production.
process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
