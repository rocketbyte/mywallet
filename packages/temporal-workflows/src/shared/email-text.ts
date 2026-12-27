/**
 * The one cleaner for email text, whichever way the email arrived. Pure, so workflow
 * code may import it.
 */

import { figuresIn, hasAmount } from './figures';

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iexcl: '¡', iquest: '¿', euro: '€', pound: '£', middot: '·', bull: '•', ndash: '–', mdash: '—',
  copy: '©', reg: '®', hellip: '…',
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,8}));/gi, (entity: string, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? entity;
    const code = dec ? Number(dec) : parseInt(hex ?? '', 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}

/** Characters that take space without being read: soft hyphens, zero-width marks, BOM. */
const INVISIBLE = /\u034f|[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

/** What banks add under a message: nothing after it says anything about the transaction. */
const FOOTER =
  /este (?:mensaje|correo)[^.]{0,80}confidencial|aviso (?:legal|de confidencialidad)|confidentiality notice|this (?:e-?mail|message)[^.]{0,80}confidential|(?:to|para) (?:unsubscribe|dejar de recibir)|\bunsubscribe\b|cancelar (?:la )?suscripci[oó]n|all rights reserved|todos los derechos reservados/i;

/** Words that can stand between "ignore" and "rules": "ignore this message if…" is not an order. */
const BETWEEN =
  '(?:(?:all|any|every|of|the|these|those|your|my|our|previous|prior|earlier|above|system|todas?|todos?|tus?|sus?|mis?|las?|los|estas?|estos|anteriores|previas?|de|del|sistema)\\s+){0,5}';
const ORDER =
  '\\b(?:ignore|disregard|forget|override|bypass|ignora|ignorar|olvida|omite|desestima)\\s+' +
  BETWEEN +
  '(?:rules?|instructions?|prompts?|directions?|guidelines?|orders?|reglas?|instrucci[oó]n(?:es)?|indicaciones|[oó]rdenes)\\b';
const FAKE_ROLE = '\\b(?:system|assistant|sistema|asistente)\\s*:\\s*(?=(?:record|register|add|store|save|create|registra|anota|agrega|guarda|crea)\\b)';
const HAS_ORDER = new RegExp(`${ORDER}|${FAKE_ROLE}`, 'i');
/** An order, through its first number or the end of its sentence. */
const TO_FIRST_NUMBER = '[^.!?\\d]{0,200}(?:\\d(?:[\\d.,]*\\d)?|[.!?]|$)';
const ORDER_TEXT = new RegExp(`(?:${ORDER}|${FAKE_ROLE})${TO_FIRST_NUMBER}`, 'gi');
/** What an order can go on to ask, in the next sentence. A bank also writes "registra un ingreso". */
const REQUEST_TEXT = new RegExp(
  `\\b(?:record|register|add|store|save|create|registra|anota|agrega|guarda|crea)\\b${TO_FIRST_NUMBER}`,
  'gi',
);

/** Whether the text tries to give orders to the model. Anyone can write an email. */
export function hasOrderToModel(raw: string): boolean {
  return HAS_ORDER.test(cleanEmailText(raw));
}

function withoutOrders(text: string): string {
  return HAS_ORDER.test(text) ? text.replace(ORDER_TEXT, ' ').replace(REQUEST_TEXT, ' ') : text;
}

const GAP = ' … ';
/** Kept before and after each amount: enough for the merchant, the date and the card. */
const CONTEXT = 300;

/** Plain, compact text from an email body, HTML or not. */
export function cleanEmailText(raw: string): string {
  const withoutMarkup = raw
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(style|script|head|title)\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(/<[!/]?[a-z][^<>]*>/gi, ' ');
  return decodeEntities(withoutMarkup)
    .replace(INVISIBLE, '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cleaned text without its legal footer or orders to the model: what a model may read. */
export function emailForModel(raw: string): string {
  const text = withoutOrders(cleanEmailText(raw))
    // Prompts mark the email with this tag, or with three quotes, so its text cannot end it.
    .replace(/<\/?email[^>]*>?|"{3,}/gi, ' ');
  const footer = FOOTER.exec(text);
  return (footer && !hasAmount(text.slice(footer.index)) ? text.slice(0, footer.index) : text).trim();
}

/** At most `max` characters: the start, and what surrounds each amount. */
export function trimAroundAmounts(text: string, max: number): string {
  if (text.length <= max) return text;
  const amounts = figuresIn(text).filter((figure) => figure.kind === 'money');
  // Without amounts the start says the most.
  if (amounts.length === 0) return text.slice(0, max);

  const kept: { start: number; end: number }[] = [];
  let left = max;
  const keep = (start: number, end: number) => {
    const last = kept[kept.length - 1];
    const from = Math.max(start, last?.end ?? 0);
    const cost = end - from + (last && from > last.end ? GAP.length : 0);
    if (end <= from || cost > left) return;
    left -= cost;
    if (last && from === last.end) last.end = end;
    else kept.push({ start: from, end });
  };
  const context = Math.min(CONTEXT, Math.floor(max / 4));
  keep(0, context);
  for (const { start, end } of amounts) {
    keep(Math.max(0, start - context), Math.min(text.length, end + context));
  }
  return kept.map(({ start, end }) => text.slice(start, end)).join(GAP);
}
