import * as dotenv from 'dotenv';
import * as path from 'path';

const envPath = path.resolve(process.cwd(), '../../.env');
if (dotenv.config({ path: envPath }).error) dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

function positiveInteger(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

export const config = {
  nodeEnv,
  isProduction,
  port: parseInt(process.env.PORT || '3000', 10),

  // How many proxies in front of the API may be trusted to report the client's
  // address. One (the ingress) in production, none in development.
  trustProxyHops: parseInt(process.env.TRUST_PROXY_HOPS || (isProduction ? '1' : '0'), 10),
  mongodbUri: process.env.MONGODB_URI || '',
  temporal: {
    address: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
    namespace: process.env.TEMPORAL_NAMESPACE || 'default',
    // Bound the gRPC connection attempt so a frontend that accepts the TCP port
    // but isn't yet serving can't make callers hang indefinitely (this is what
    // stalled the deploy-time recurring-schedule seed hook). Fail fast instead.
    connectTimeoutMs: parseInt(process.env.TEMPORAL_CONNECT_TIMEOUT_MS || '10000', 10)
  },

  logging: {
    level: process.env.LOG_LEVEL || 'info'
  },

  // Cross-origin browser access is restricted to this allowlist. Empty in
  // production means "deny all cross-origin" (see CORS middleware); empty in
  // dev means "allow all" for developer convenience.
  cors: {
    // CORS_ALLOWED_ORIGINS is the canonical name; ALLOWED_ORIGINS is accepted
    // for backwards compatibility with existing deployments.
    allowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  },

  // Internal credential gating the admin-only Gmail routes (status/:userId,
  // link, unlink). Fail-closed: when unset the routes are denied entirely.
  admin: {
    apiKey: process.env.ADMIN_API_KEY || '',
  },

  // Google Pub/Sub push delivers a Google-signed OIDC token; its audience and the
  // service account that sent it are checked before a webhook is processed.
  pubsub: {
    verificationAudience: process.env.PUBSUB_VERIFICATION_AUDIENCE || '',
    serviceAccountEmail: process.env.PUBSUB_SERVICE_ACCOUNT_EMAIL || '',
  },

  // Largest request body, measured after decompression.
  maxJsonBytes: process.env.MAX_JSON_BYTES || '256kb',
  docs: {
    user: process.env.DOCS_USER || '',
    password: process.env.DOCS_PASSWORD || ''
  },

  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
    // Private key in env files is escaped with \n; convert back to real newlines.
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    authBypass: process.env.AUTH_BYPASS === 'true',
  },

  // LiteLLM proxy — same gateway the temporal worker uses. Reads the same
  // env vars (LITELLM_API_KEY, LITELLM_BASE_URL, OPENAI_MODEL) so anywhere
  // the worker's AI is configured, the chat endpoint inherits that config.
  // LITELLM_MASTER_KEY is accepted as a local-dev fallback to match
  // .env.example. OPENAI_MODEL must be a `model_name` in litellm-config.yaml.
  litellm: {
    baseURL: process.env.LITELLM_BASE_URL || '',
    apiKey: process.env.LITELLM_API_KEY || process.env.LITELLM_MASTER_KEY || '',
    model: process.env.OPENAI_MODEL || 'groq/gpt-oss-120b',
    // Chat uses its own model so the worker pipeline (OPENAI_MODEL) and
    // the chat endpoint can be tuned independently.
    chatModel: process.env.CHAT_MODEL || process.env.OPENAI_MODEL || 'groq/gpt-oss-120b',
    // Tokens, in and out, a tenant may use in the chat in one of its days.
    chatDailyTokenLimit: positiveInteger(process.env.CHAT_DAILY_TOKEN_LIMIT, 200_000),
  },
};

/**
 * Settings that protect data or verify a caller. Development works without them, so
 * production refuses to start instead of running unprotected.
 */
const REQUIRED_IN_PRODUCTION = [
  'MONGODB_URI',
  'TOKEN_ENCRYPTION_KEY',
  'PUBSUB_VERIFICATION_AUDIENCE',
  'PUBSUB_SERVICE_ACCOUNT_EMAIL',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
];

/** Throws an error that names every protection setting production lacks. */
export function assertProductionSettings(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  const missing = REQUIRED_IN_PRODUCTION.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Refusing to start in production. Missing settings: ${missing.join(', ')}`);
  }
  if (env.AUTH_BYPASS === 'true') {
    throw new Error('Refusing to start in production. AUTH_BYPASS turns off sign-in; unset it');
  }
}

if (!config.litellm.baseURL || !config.litellm.apiKey) {
  // The assistant is one feature among many, so this does not stop the server.
  console.warn('[chat] Set LITELLM_BASE_URL and LITELLM_API_KEY; the assistant fails without them.');
}
