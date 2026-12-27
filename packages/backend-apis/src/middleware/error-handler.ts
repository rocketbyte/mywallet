import { Request, Response, NextFunction } from 'express';
import { config } from '../config/environment';
import { logger } from '../utils/logger';

interface HttpError extends Error {
  status?: number;
  statusCode?: number;
  /** Set by the body parser. */
  type?: string;
}

/**
 * Terminal error handler. Logs the full error (including stack) server-side
 * only, and returns the standard envelope. In production the body never leaks
 * the raw message for unexpected (5xx) errors — it returns a generic
 * "Something went wrong" — so internal details (paths, driver errors) don't
 * reach clients. Typed errors that set `status`/`statusCode` keep their code
 * and message (those are deliberate, client-facing).
 */
export function errorHandler(
  err: HttpError,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  // The JSON parser quotes the body in its message, which may hold a secret or a
  // card number. Neither the logs nor the response may repeat it.
  const isBadJson = err.type === 'entity.parse.failed';
  const message = isBadJson ? 'The request body is not valid JSON' : err.message;

  logger.error('Request error', {
    error: message,
    stack: isBadJson ? undefined : err.stack,
    path: req.path,
    method: req.method
  });

  const status = err.status ?? err.statusCode ?? 500;

  if (status >= 500) {
    res.status(status).json({
      error: 'InternalServerError',
      // Surface the real message outside production to aid debugging.
      message: config.isProduction ? 'Something went wrong' : message
    });
    return;
  }

  res.status(status).json({
    error: err.name && err.name !== 'Error' ? err.name : 'RequestError',
    message
  });
}
