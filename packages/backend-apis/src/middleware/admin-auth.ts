import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/environment';
import { ForbiddenError } from '../http/errors';
import { secretEquals } from '../utils/secret-equals';

/**
 * Lets an administrator through: a signed-in user who also sends `x-admin-key`. When
 * ADMIN_API_KEY is not set nobody is one, so these routes are never open by mistake.
 */
export function requireAdminKey(req: Request, _res: Response, next: NextFunction): void {
  const provided = req.header('x-admin-key') ?? '';
  const isAdmin = config.admin.apiKey !== '' && secretEquals(provided, config.admin.apiKey);
  next(isAdmin ? undefined : new ForbiddenError('Only an administrator can do this'));
}
