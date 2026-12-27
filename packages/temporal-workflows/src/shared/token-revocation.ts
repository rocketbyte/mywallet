import { TOKEN_REFRESH_CONFIG } from './constants';

/**
 * Returns true if the error message matches any known revocation indicator.
 * When true, the refresh token has been permanently revoked by the user or
 * by Google and no amount of retrying will recover it.
 */
export function isRevocationError(error: unknown): boolean {
  // Temporal wraps activity errors — the real message may be in the cause chain.
  // Walk the entire chain so invalid_grant is caught regardless of wrapping depth.
  let current: unknown = error;
  while (current) {
    const msg = (current as Partial<Error>).message ?? (typeof current === 'string' ? current : '');
    if (TOKEN_REFRESH_CONFIG.REVOCATION_ERROR_TYPES.some(p =>
      msg.toLowerCase().includes(p.toLowerCase())
    )) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
