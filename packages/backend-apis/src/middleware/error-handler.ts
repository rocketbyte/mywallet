import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../http/errors';
import { describeError, logger } from '../utils/logger';

/** Errors the body parser raises, by its `type`. Its own messages quote the body. */
const BODY_ERRORS: Record<string, ApiError> = {
  'entity.parse.failed': new ApiError(400, 'ValidationError', 'The request body is not valid JSON'),
  'entity.too.large': new ApiError(413, 'PayloadTooLarge', 'The request body is too large'),
};

const UNREADABLE_BODY = new ApiError(400, 'ValidationError', 'The request body could not be read');
const INTERNAL = new ApiError(500, 'InternalServerError', 'Something went wrong');

/** The error a client may see for anything thrown while handling a request. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const { type, status } = (error ?? {}) as { type?: string; status?: number };
  if (type && status && status < 500) return BODY_ERRORS[type] ?? UNREADABLE_BODY;
  return INTERNAL;
}

/** The one error shape: `error` (stable code), `message` (safe to show) and `requestId`. */
function errorBody(error: ApiError, requestId?: string): Record<string, unknown> {
  return { ...error.extra, error: error.code, message: error.message, requestId };
}

/** Logs what a client must not see. Rejected input is not a fault and is not logged. */
export function logIfInternal(error: unknown, requestId?: string): void {
  if (toApiError(error).status >= 500) {
    logger.error('Request failed', { requestId, error: describeError(error) });
  }
}

export function errorHandler(error: unknown, req: Request, res: Response, next: NextFunction): void {
  logIfInternal(error, req.requestId);
  if (res.headersSent) return next(error);
  const shown = toApiError(error);
  if (shown.status === 401) res.setHeader('WWW-Authenticate', 'Bearer realm="MyWallet API"');
  res.status(shown.status).json(errorBody(shown, req.requestId));
}
