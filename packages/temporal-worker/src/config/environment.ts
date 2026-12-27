import * as dotenv from 'dotenv';
import * as path from 'path';
import { assertEncryptionKeys } from '../../../temporal-workflows/src/infrastructure/security/credential-cipher';

// Load environment variables from project root
const envPath = path.resolve(process.cwd(), '../../.env');
const result = dotenv.config({ path: envPath });

if (result.error) {
  // Try alternative path if first attempt fails
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
}

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',

  temporal: {
    address: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
    namespace: process.env.TEMPORAL_NAMESPACE || 'default',
    taskQueue: process.env.TEMPORAL_TASK_QUEUE || 'email-processing-queue'
  },

  mongodb: {
    uri: process.env.MONGODB_URI || ''
  },

  // The Google OAuth application. Users link their own mailboxes through it.
  gmail: {
    clientId: process.env.GMAIL_CLIENT_ID || '',
    clientSecret: process.env.GMAIL_CLIENT_SECRET || ''
  },

  // LiteLLM proxy configuration.
  // All AI calls are routed through LiteLLM — never directly to a model.
  // LITELLM_API_KEY must match LITELLM_MASTER_KEY in the llm-platform secret.
  // OPENAI_MODEL must match a model_name in the LiteLLM configmap.
  litellm: {
    apiKey: process.env.LITELLM_API_KEY || '',
    model: process.env.OPENAI_MODEL || 'groq/gpt-oss-120b',
    endpoint: process.env.LITELLM_BASE_URL || ''
  },

  logging: {
    level: process.env.LOG_LEVEL || 'info'
  }
};

/**
 * Stops the worker when it could not do its job safely: without a database, or in
 * production without the key that protects stored credentials. Settings of a single
 * feature are only reported, so the others keep working.
 */
export function checkConfig(): void {
  if (!config.mongodb.uri) throw new Error('Missing required setting: MONGODB_URI');
  assertEncryptionKeys();

  const optional = {
    GMAIL_CLIENT_ID: config.gmail.clientId,
    GMAIL_CLIENT_SECRET: config.gmail.clientSecret,
    LITELLM_API_KEY: config.litellm.apiKey,
    LITELLM_BASE_URL: config.litellm.endpoint
  };
  const missing = Object.entries(optional).filter(([, value]) => !value).map(([name]) => name);
  if (missing.length > 0) {
    console.warn(`Missing settings, the features that need them will fail: ${missing.join(', ')}`);
  }
}
