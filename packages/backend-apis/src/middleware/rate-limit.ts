import type { Request } from 'express';
import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { ApiError } from '../http/errors';

const WINDOW_MS = 60 * 1000;

/** Signed-in requests count per user, so people behind one address never share a limit. */
function callerKey(req: Request): string {
  return req.user ? `user:${req.user.id}` : `address:${addressKey(req.ip)}`;
}

/** One home or server owns a whole IPv6 /64, so it counts as one address. */
export function addressKey(ip = 'unknown'): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array<string>(Math.max(0, zeros)).fill('0'), ...end];
  return groups.slice(0, 4).join(':');
}

export function limitPerMinute(limit: number, skip: (req: Request) => boolean = () => false): RateLimitRequestHandler {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skip,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: callerKey,
    // The address is taken from the proxy setting of the app, checked by a test.
    validate: { trustProxy: false, xForwardedForHeader: false },
    handler: (_req, _res, next) =>
      next(new ApiError(429, 'TooManyRequests', 'Too many requests. Wait a moment and try again')),
  });
}

/** Per caller, over the whole API. Generous: it stops scraping and brute force. */
export const API_LIMIT = 300;
/** Per address, on endpoints that anyone can reach. */
export const PUBLIC_LIMIT = 60;
/** Per address, on the Gmail webhook: every notification comes from a few Google addresses. */
export const WEBHOOK_LIMIT = 600;
/** Per user, on the assistant: every message costs tokens. */
export const CHAT_LIMIT = 20;
