/**
 * Card numbers are never stored or logged (PCI DSS requirement 3), so a request
 * that carries one is rejected whole.
 */

/** Card numbers have 12 to 19 digits; no other field of a card is this long. */
const CARD_NUMBER_DIGITS = 12;

/**
 * A verification code or PIN written with its name, such as "CVV 123" or "PIN: 9876".
 * NIP and clave are the Spanish names.
 */
const LABELLED_CODE = /(?<!\p{L})(?:cvv2?|cvc2?|csc|pin|nip|clave)[^\p{L}\p{N}]*\p{Nd}{3,}/iu;

/** Long digit runs in a text, whatever separates the digits. */
function longDigitRuns(text: string): string[] {
  const compact = text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  return compact.match(new RegExp(`\\p{Nd}{${CARD_NUMBER_DIGITS},}`, 'gu')) ?? [];
}

/** No text of a card needs this many digits, so letters between them do not matter. */
function isSensitiveCardText(text: string): boolean {
  const normal = text.normalize('NFKC');
  return normal.replace(/\P{Nd}/gu, '').length >= CARD_NUMBER_DIGITS || LABELLED_CODE.test(normal);
}

/**
 * True when a card request holds a card number, or a labelled code or PIN, anywhere:
 * in a string, a number or a key. A loop, not recursion, so deeply nested JSON cannot exhaust the stack.
 */
export function containsSensitiveCardData(body: unknown): boolean {
  const pending: unknown[] = [body];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string' && isSensitiveCardText(value)) return true;
    if (typeof value === 'number' && Math.abs(value) >= 10 ** (CARD_NUMBER_DIGITS - 1)) return true;
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) pending.push(key, child);
    }
  }
  return false;
}

/**
 * True when a free text holds what looks like a real card number: the length and
 * first digit of a card network, and a valid check digit. For fields where other
 * long numbers, such as bank accounts, are normal.
 */
export function looksLikeCardNumber(text: string): boolean {
  return [...longDigitRuns(text), ...adjacentGroups(text)].some(
    (run) => /^[2-6]\d{12,18}$/.test(run) && passesLuhn(run),
  );
}

/**
 * Every stretch of neighbouring digit groups, so a number is still found when an
 * expiry or a code follows it. Groups of one or two digits are left out: a card
 * number is not written that way, and dates and times would match by chance.
 */
function adjacentGroups(text: string): string[] {
  const chains = text.normalize('NFKC').match(/\p{Nd}+(?:[^\p{L}\p{N}]+\p{Nd}+)*/gu) ?? [];
  const stretches: string[] = [];
  for (const chain of chains) {
    const groups = chain.match(/\p{Nd}+/gu)!;
    for (let start = 0; start < groups.length; start++) {
      let joined = '';
      for (let i = start; i < groups.length && groups[i].length >= 3; i++) {
        joined += groups[i];
        if (joined.length > 19) break;
        stretches.push(joined);
      }
    }
  }
  return stretches;
}

function passesLuhn(digits: string): boolean {
  const sum = [...digits].reverse().reduce((total, digit, i) => {
    const value = Number(digit) * (i % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}
