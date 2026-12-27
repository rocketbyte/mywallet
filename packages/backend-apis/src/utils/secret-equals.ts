import { createHash, timingSafeEqual } from 'crypto';

/** Compares two secrets in constant time, whatever their lengths. */
export function secretEquals(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
