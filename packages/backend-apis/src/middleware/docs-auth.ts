import { Request, Response, NextFunction } from 'express';
import { config } from '../config/environment';
import { ApiError } from '../http/errors';
import { secretEquals } from '../utils/secret-equals';

export function docsAuth(req: Request, res: Response, next: NextFunction) {
  const { user, password } = config.docs;

  if (!user || !password) {
    return next(new ApiError(503, 'DocsUnavailable', 'The API docs are not available'));
  }

  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="MyWallet Docs", charset="UTF-8"');
    res.status(401).send('Authentication required');
    return;
  }

  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf-8');
  const idx = decoded.indexOf(':');
  const providedUser = idx >= 0 ? decoded.slice(0, idx) : '';
  const providedPass = idx >= 0 ? decoded.slice(idx + 1) : '';

  const userMatches = secretEquals(providedUser, user);
  const passwordMatches = secretEquals(providedPass, password);
  if (!userMatches || !passwordMatches) {
    res.setHeader('WWW-Authenticate', 'Basic realm="MyWallet Docs", charset="UTF-8"');
    res.status(401).send('Invalid credentials');
    return;
  }

  next();
}
