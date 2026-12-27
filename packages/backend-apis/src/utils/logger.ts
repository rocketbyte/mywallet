import winston from 'winston';
import { looksLikeCardNumber } from './sensitive-data';
import { config } from '../config/environment';

export const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          return `${timestamp} [${level}]: ${message}${metaStr}`;
        })
      )
    })
  ]
});

// Keys whose values are secrets or tokens and must never reach the logs.
// Compared case-insensitively against object keys.
const REDACTED_KEYS = new Set([
  'authorization',
  'refreshtoken',
  'currentaccesstoken',
  'accesstoken',
  'access_token',
  'refresh_token',
  'code',
  'password',
  'privatekey',
  'private_key',
  'token',
  'idtoken',
  'id_token',
  'x-admin-key',
  'x-api-key',
]);

const REDACTED = '[REDACTED]';

/**
 * A request's body or query as it may be logged. Card requests are never logged: a
 * client can send a card number or PIN by mistake, and it must not outlive the rejection.
 */
export function loggableInput(path: string, input: unknown): unknown {
  return /^\/api\/credit-cards/i.test(path) ? REDACTED : redact(input);
}

/**
 * Deep-clones `value`, replacing any secret-bearing field (see REDACTED_KEYS)
 * or text that looks like a card number with a placeholder so request bodies/headers can be logged without leaking
 * OAuth tokens, credentials, or bearer tokens. Guards against cycles and caps
 * recursion depth so a hostile payload can't blow the stack.
 */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string' || typeof value === 'number') {
    return looksLikeCardNumber(String(value)) ? REDACTED : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[Truncated]';
  if (seen.has(value as object)) return '[Circular]';
  seen.add(value as object);

  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = REDACTED_KEYS.has(key.toLowerCase()) ? REDACTED : redact(val, depth + 1, seen);
  }
  return out;
}
