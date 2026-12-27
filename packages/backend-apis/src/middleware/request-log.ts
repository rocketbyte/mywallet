import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger';

declare module 'express-serve-static-core' {
  interface Request {
    /** Links a response to its log lines. */
    requestId?: string;
  }
}

/**
 * Gives each request an id and writes one line when it ends. The line holds the route
 * pattern, never the real path or the query: those carry ids, searches and amounts.
 */
export function requestLog(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  res.on('close', () => {
    const route = req.route as { path: string } | undefined;
    logger.info('request', {
      method: req.method,
      route: route ? `${req.baseUrl}${route.path}` : 'unmatched',
      status: res.statusCode,
      durationMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6),
      requestId: req.requestId,
      userId: req.user?.id,
      ...(!res.writableFinished && { aborted: true }),
    });
  });
  next();
}
