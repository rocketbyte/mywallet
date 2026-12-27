/** One invalid field of a request. */
export interface FieldIssue {
  field: string;
  message: string;
}

/**
 * An error the client is meant to see. `code` is the stable `error` value of the
 * response and `message` a sentence safe to show. Anything else that is thrown
 * reaches the client as a generic 500, with the detail only in the logs.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Extra response fields, such as `details`. */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends ApiError {
  constructor(message: string, details?: FieldIssue[]) {
    super(400, 'ValidationError', message, details && { details });
  }
}

export class NotFoundError extends ApiError {
  constructor(what: string, code = 'NotFound') {
    super(404, code, `${what} not found`);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message: string) {
    super(401, 'Unauthorized', message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message: string, code = 'Forbidden') {
    super(403, code, message);
  }
}
