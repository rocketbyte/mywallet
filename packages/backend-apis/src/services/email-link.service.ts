import { createHash, randomBytes } from 'crypto';
import { EmailLinkRequest } from '../../../temporal-workflows/src/models';
import type { AuthState, EmailProviderType } from '../providers';

/** Time a user has to finish at the provider what they started here. */
const LINK_TTL_MS = 10 * 60 * 1000;

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

/**
 * Remembers who started linking a mailbox. The provider sends the user back without a
 * session, so the single-use code in `state` is the only proof of who they are.
 */
export class EmailLinkService {
  /** Starts a request and returns the `state` to send to the provider. */
  async start(link: { userId: string; email: string; provider: EmailProviderType }): Promise<string> {
    const nonce = randomBytes(32).toString('base64url');
    await EmailLinkRequest.create({
      ...link,
      codeHash: hash(nonce),
      expiresAt: new Date(Date.now() + LINK_TTL_MS),
    });
    const state: AuthState = { ...link, nonce };
    return Buffer.from(JSON.stringify(state)).toString('base64url');
  }

  /**
   * Uses up the request that `state` belongs to. Null when it was altered, expired or
   * already used. The stored values are returned, never those the address carries.
   */
  async finish(rawState: string | undefined, provider: string): Promise<{ userId: string; email: string } | null> {
    const state = parseState(rawState);
    if (!state) return null;
    const request = await EmailLinkRequest.findOneAndDelete({ codeHash: hash(state.nonce) }).lean();
    if (!request || request.expiresAt.getTime() <= Date.now()) return null;
    const unchanged =
      request.userId === state.userId &&
      request.email === state.email &&
      request.provider === state.provider &&
      request.provider === provider;
    return unchanged ? { userId: request.userId, email: request.email } : null;
  }
}

function parseState(raw: string | undefined): AuthState | null {
  if (!raw) return null;
  try {
    const state = JSON.parse(Buffer.from(raw, 'base64url').toString('utf-8')) as AuthState | null;
    return typeof state?.nonce === 'string' ? state : null;
  } catch {
    return null;
  }
}
