/**
 * Encrypts mailbox credentials (AES-256-GCM) before they are stored or put in a
 * workflow's history.
 *
 * TOKEN_ENCRYPTION_KEY is the key in use. To change it, set the new key there and move
 * the old one to TOKEN_ENCRYPTION_KEY_PREVIOUS (comma-separated): credentials under an
 * old key still open, and are stored under the new one the next time they are used.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const PREFIX = 'enc1';
const IV_BYTES = 12;

interface Key {
  id: string;
  bytes: Buffer;
}

function parseKey(raw: string): Key {
  const text = raw.trim();
  const bytes = Buffer.from(text, /^[0-9a-f]{64}$/i.test(text) ? 'hex' : 'base64');
  if (bytes.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, written in base64 or hex');
  }
  return { id: createHash('sha256').update(bytes).digest('hex').slice(0, 8), bytes };
}

function currentKey(): Key | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (raw) return parseKey(raw);
  if (process.env.NODE_ENV === 'production') {
    throw new Error('TOKEN_ENCRYPTION_KEY is not set');
  }
  return null;
}

function allKeys(): Key[] {
  const previous = (process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS ?? '').split(',').filter((k) => k.trim());
  const current = currentKey();
  return [...(current ? [current] : []), ...previous.map(parseKey)];
}

/** Fails when the settings hold a key that cannot be used. For start-up checks. */
export function assertEncryptionKeys(): void {
  allKeys();
}

/**
 * Encrypts a credential of `userId`. It opens only for that user, so a value copied to
 * another account's row is useless. Without a key, as in development, it stays readable.
 */
export function encryptCredential(userId: string, credential: string): string {
  const key = currentKey();
  if (!key) return credential;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key.bytes, iv);
  cipher.setAAD(Buffer.from(userId));
  const text = Buffer.concat([cipher.update(credential, 'utf8'), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), text].map((part) => part.toString('base64url'));
  return [PREFIX, key.id, ...parts].join(':');
}

/** Opens a stored credential. One stored before encryption existed is returned as it is. */
export function decryptCredential(userId: string, stored: string): string {
  if (!stored.startsWith(`${PREFIX}:`)) return stored;
  const [, keyId, iv, tag, text] = stored.split(':');
  const key = allKeys().find((k) => k.id === keyId);
  if (!key) throw new Error('No configured key opens this credential');
  const decipher = createDecipheriv('aes-256-gcm', key.bytes, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(text, 'base64url')), decipher.final()]).toString('utf8');
}

/** True when a stored credential is not yet under the key in use. */
export function needsEncryption(stored: string): boolean {
  const key = currentKey();
  return key !== null && !stored.startsWith(`${PREFIX}:${key.id}:`);
}
