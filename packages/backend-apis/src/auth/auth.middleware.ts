import type { Request, RequestHandler } from 'express';
import { UnauthorizedError } from '../http/errors';
import { describeError, logger } from '../utils/logger';
import type { AuthVerifierInterface } from './types';

/**
 * Identifies the caller. A request that cannot be identified goes on without a user,
 * and the access check of its route rejects it with the reason kept here. That way it
 * still counts against the limit of its address.
 */
export function authenticate(verifier: AuthVerifierInterface): RequestHandler {
  const identify = async (req: Request) => {
    try {
      req.user = await verifier.verify(req);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        req.authError = error;
      } else {
        logger.error('Could not verify the caller', {
          requestId: req.requestId,
          error: describeError(error),
        });
        req.authError = new UnauthorizedError('Authentication failed');
      }
    }
  };
  return (req, _res, next) => {
    identify(req).then(() => next(), next);
  };
}
