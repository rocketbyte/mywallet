import type { Request, RequestHandler, Response, Router } from 'express';
import type { ZodError, ZodType, output } from 'zod';
import { isMemberContext } from '../auth/wallet-context';
import { requireAdminKey } from '../middleware/admin-auth';
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from './errors';

/**
 * Who may call an endpoint:
 * - `public`: anyone. Only for callers that cannot sign in: probes, Pub/Sub, OAuth.
 * - `user`: any signed-in user, members of a shared wallet included.
 * - `owner`: a signed-in user acting in their own wallet.
 * - `admin`: a signed-in user who also sends the administrator key.
 */
export type Access = 'public' | 'user' | 'owner' | 'admin';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Schema = ZodType | undefined;
type Parsed<S extends Schema> = S extends ZodType ? output<S> : undefined;

export interface RouteInput<
  P extends Schema = undefined,
  Q extends Schema = undefined,
  B extends Schema = undefined,
> {
  params: Parsed<P>;
  query: Parsed<Q>;
  body: Parsed<B>;
}

interface RouteOptions<P extends Schema, Q extends Schema, B extends Schema> {
  access: Access;
  params?: P;
  query?: Q;
  body?: B;
  /** Middleware between the access check and the validation. */
  before?: RequestHandler[];
}

type Handler<P extends Schema, Q extends Schema, B extends Schema> = (
  req: Request,
  res: Response,
  input: RouteInput<P, Q, B>,
) => unknown;

/** The access check of a route, marked so a test can find routes that have none. */
export interface AccessGuard extends RequestHandler {
  access: Access;
}

/**
 * The only way to add an endpoint. It checks the caller, validates the input and
 * sends every failure to the error handler. The handler receives the parsed input;
 * a part without a schema is `undefined`, so nothing unchecked is used by accident.
 */
export function route<
  P extends Schema = undefined,
  Q extends Schema = undefined,
  B extends Schema = undefined,
>(
  router: Router,
  method: Method,
  path: string,
  options: RouteOptions<P, Q, B>,
  handler: Handler<P, Q, B>,
): void {
  const run: RequestHandler = (req, res, next) => {
    const answer = async () => {
      await handler(req, res, {
        params: parseParams(options.params as P, req.params),
        query: parse(options.query as Q, req.query),
        body: parseBody(options.body as B, req.body),
      });
    };
    answer().catch(next);
  };
  router[method](path, accessGuard(options.access), ...(options.before ?? []), run);
}

function accessGuard(access: Access): AccessGuard {
  const guard: RequestHandler = (req, res, next) => {
    if (access === 'public') return next();
    if (!req.user) return next(req.authError ?? new UnauthorizedError('Sign in to continue'));
    if (access === 'owner' && isMemberContext(req)) {
      return next(
        new ForbiddenError('Members have read-only access to this wallet', 'READ_ONLY_MEMBER'),
      );
    }
    if (access === 'admin') return requireAdminKey(req, res, next);
    next();
  };
  return Object.assign(guard, { access });
}

function parse<S extends Schema>(schema: S, value: unknown): Parsed<S> {
  if (!schema) return undefined as Parsed<S>;
  const result = schema.safeParse(value ?? {});
  if (!result.success) throw invalidInput(result.error);
  return result.data as Parsed<S>;
}

/** An id that cannot exist is reported like one that does not. */
function parseParams<S extends Schema>(schema: S, value: unknown): Parsed<S> {
  try {
    return parse(schema, value);
  } catch {
    throw new NotFoundError('Resource');
  }
}

/** Unknown fields are ignored unless the schema is strict; snake_case names are a mistake. */
function parseBody<S extends Schema>(schema: S, value: unknown): Parsed<S> {
  if (schema && value !== null && typeof value === 'object') {
    const field = Object.keys(value).find((key) => /^[a-z0-9]+(_[a-z0-9]+)+$/.test(key));
    if (field) {
      const message = 'unexpected field; field names are camelCase';
      throw new ValidationError(`${field}: ${message}`, [{ field, message }]);
    }
  }
  return parse(schema, value);
}

function invalidInput(error: ZodError): ValidationError {
  const details = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  const { field, message } = details[0];
  return new ValidationError(field ? `${field}: ${message}` : message, details);
}
