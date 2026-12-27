import winston from 'winston';
import { looksLikeCardNumber } from './sensitive-data';
import { config } from '../config/environment';

const redactSecrets = winston.format((info) => {
  for (const key of Object.keys(info)) {
    if (key !== 'level' && key !== 'message') info[key] = redact({ [key]: info[key] })[key];
  }
  return info;
});

export const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(winston.format.timestamp(), redactSecrets()),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          return `${String(timestamp)} [${level}]: ${String(message)}${metaStr}`;
        }),
      ),
    }),
  ],
});

export { describeError } from '../../../temporal-workflows/src/shared/describe-error';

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
 * Deep-clones `value`, replacing any secret-bearing field (see REDACTED_KEYS)
 * or text that looks like a card number with a placeholder. Every log line goes
 * through it, so a token or a card number added to one by mistake is not written. Guards against cycles and caps
 * recursion depth so a hostile payload can't blow the stack.
 */
export function redact(value: Record<string, unknown>): Record<string, unknown>;
export function redact(value: unknown, depth?: number, seen?: WeakSet<object>): unknown;
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string' || typeof value === 'number') {
    return looksLikeCardNumber(String(value)) ? REDACTED : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[Truncated]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = REDACTED_KEYS.has(key.toLowerCase()) ? REDACTED : redact(val, depth + 1, seen);
  }
  return out;
}
