import { ApiError } from '../http/errors';

export class NotPrimaryUserError extends ApiError {
  constructor(message: string) {
    super(403, 'not_primary', message);
  }
}

export class MemberNotFoundError extends ApiError {
  constructor(message: string) {
    super(404, 'member_not_found', message);
  }
}

export class CannotRemovePrimaryError extends ApiError {
  constructor(message: string) {
    super(400, 'cannot_remove_primary', message);
  }
}
