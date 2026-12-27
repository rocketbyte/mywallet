import { ApiError } from '../http/errors';
import type { EmailProviderType } from './types';

export class UnsupportedProviderError extends ApiError {
  constructor(supported: readonly EmailProviderType[]) {
    const available = supported.join(', ') || 'none';
    super(400, 'unsupported_provider', `This provider is not supported. Available: ${available}`, {
      supported,
    });
  }
}

export class AccountNotFoundError extends ApiError {
  constructor() {
    super(404, 'account_not_found', 'No email account is linked');
  }
}
