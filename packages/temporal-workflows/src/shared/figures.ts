/**
 * Reads the numbers in a text: to find an email's amounts, to check an extracted
 * amount against its email, and to check a generated text against its facts. Pure.
 */

export interface Figure {
  /** What the number can mean: `1,250` is 1250 or 1.25, depending on the country. */
  values: number[];
  kind: 'money' | 'percent' | 'duration' | 'code' | 'plain';
  /** How far the real figure can be: `43.9 mil` stands for 43,850 to 43,950. */
  tolerance: number;
  start: number;
  end: number;
}

const CURRENCY_BEFORE = /(?:\p{Sc}|\b(?:RD|US|USD|DOP|EUR|GBP|MXN|COP|CLP|ARS|PEN|BRL|R)\$?):?\s{0,2}[-−]?$/iu;
const CURRENCY_AFTER =
  /^\s?(?:\p{Sc}|(?:USD|DOP|EUR|GBP|MXN|COP|CLP|ARS|PEN|BRL|pesos?|d[oó]lar(?:es)?|dollars?|euros?)(?![\p{L}\d]))/iu;
/** Any other currency only by its code in capitals: `por` or `all` are words. */
const CODE_BEFORE = /\b([A-Z]{3}):?\s{0,2}[-−]?$/;
const CODE_AFTER = /^\s?([A-Z]{3})\b/;
const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency'));
const AMOUNT_WORD_BEFORE = /\b(?:monto|importe|valor|total|amount|sum)\b[^\d]{0,30}$/i;
const PERCENT_AFTER = /^\s?(?:%|percent\b|por\s?ciento\b)/i;
const DURATION_AFTER =
  /^\s?(?:seg(?:undo)?s?|seconds?|min(?:uto|ute)?s?|horas?|hours?|hrs?|d[ií]as?|days?|semanas?|weeks?|mes(?:es)?|months?|a[ñn]os?|years?)(?!\p{L})/iu;
const THOUSANDS_AFTER = /^\s?(?:k|mil|thousand)(?![\p{L}\d])/iu;
const MILLIONS_AFTER = /^\s?(?:mill[oó]n(?:es)?|millions?)(?!\p{L})(?:\s+de)?/iu;

/** `1,250.50` and `1.250,50` are both 1250.5. Empty when the digits form no number. */
function valuesOf(raw: string): number[] {
  const groups = raw.split(/[.,]/);
  if (groups.length === 1) return [Number(raw)];
  const separators = raw.replace(/\d/g, '');
  const decimal = separators[separators.length - 1];
  const areThousands = (parts: string[]) =>
    parts[0].length <= 3 && parts.slice(1).every((part) => part.length === 3);
  const whole = groups.slice(0, -1);
  const values: number[] = [];
  if (separators.indexOf(decimal) === separators.length - 1 && (whole.length === 1 || areThousands(whole))) {
    values.push(Number(`${whole.join('')}.${groups[groups.length - 1]}`));
  }
  if (new Set(separators).size === 1 && areThousands(groups)) values.push(Number(groups.join('')));
  return values;
}

function kindOf(raw: string, before: string, after: string): Figure['kind'] {
  if (PERCENT_AFTER.test(after)) return 'percent';
  // Part of a date, a time, a card number or a code.
  if (/\d[/:-]$/.test(before) || /^[/:-]\d/.test(after) || /[*•#x]$/i.test(before)) return 'code';
  const code = CODE_BEFORE.exec(before)?.[1] ?? CODE_AFTER.exec(after)?.[1];
  if (CURRENCY_BEFORE.test(before) || CURRENCY_AFTER.test(after) || (code && CURRENCY_CODES.has(code))) return 'money';
  if (DURATION_AFTER.test(after)) return 'duration';
  if (/[A-Za-z]$/.test(before) || /^[A-Za-z]/.test(after)) return 'code';
  if (/^\d+[.,]\d{2}$/.test(raw) || /^\d{1,3}([.,]\d{3})+([.,]\d{2})?$/.test(raw)) return 'money';
  return AMOUNT_WORD_BEFORE.test(before) ? 'money' : 'plain';
}

/** `43 900` with a space that does not break the line is one number. With a plain space it can be two. */
const NUMBER = /\d{1,3}(?:[\u00a0\u2007\u2009\u202f]\d{3})+(?!\d)(?:[.,]\d{1,2}(?!\d))?|\d(?:[\d.,]*\d)?/g;

export function figuresIn(text: string): Figure[] {
  const figures: Figure[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const raw = match[0].replace(/\s/g, '');
    const start = match.index;
    let end = start + match[0].length;
    let values = valuesOf(raw);
    if (values.length === 0) continue;
    // `2 mil` and `1.5k` are 2,000 and 1,500.
    const rest = text.slice(end, end + 32);
    const thousands = THOUSANDS_AFTER.exec(rest);
    const multiplier = thousands ?? MILLIONS_AFTER.exec(rest);
    const times = thousands ? 1_000 : multiplier ? 1_000_000 : 1;
    values = values.map((value) => value * times);
    if (multiplier) end += multiplier[0].length;
    const decimals = /[.,](\d{1,2})$/.exec(raw)?.[1].length ?? 0;
    const tolerance = times > 1 ? (times / 10 ** decimals) * 0.5 : decimals > 0 ? 0.005 : 1;
    const kind = kindOf(raw, text.slice(Math.max(0, start - 48), start), text.slice(end, end + 16));
    figures.push({ values, kind, tolerance, start, end });
  }
  return figures;
}

const TRANSACTION_WORD =
  /\b(?:compra|consumo|pago|cargo|retiro|transferencia|transacci[oó]n|dep[oó]sito|purchase|payment|charged?|debited|credited|withdr[ae]w(?:al)?|transfer(?:red)?|deposit(?:ed)?|spent|paid|transaction)\b/i;

/**
 * Whether the text can report an amount. In doubt it says yes: a bank that writes
 * "Compra aprobada por 1500" would otherwise lose the purchase.
 */
export function hasAmount(text: string): boolean {
  const isTransaction = TRANSACTION_WORD.test(text);
  return figuresIn(text).some(({ kind, values, start }) => {
    if (kind !== 'plain') return kind === 'money';
    const before = text.slice(Math.max(0, start - 6), start);
    return isTransaction && (/\b(?:por|for)\s+$/i.test(before) || (/\b(?:de|of)\s+$/i.test(before) && values.every(isBareAmount)));
  });
}

const isSame = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Whether the text shows the amount, in any notation. */
export function mentionsAmount(text: string, amount: number): boolean {
  return figuresIn(text).some(({ values }) => values.some((value) => isSame(value, amount)));
}

/** The amounts a person can have paid or received: not "30 days" nor "20%". */
export function payableFigures(text: string): Figure[] {
  return figuresIn(text).filter(({ kind }) => kind !== 'duration' && kind !== 'percent');
}

/** Currencies people call "dollars", so the word alone does not say which. */
const DOLLARS = new Set(['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'JMD', 'TTD', 'BSD', 'BBD', 'BZD']);

/** The currency written beside the amount; undefined when it can be the wallet's own. */
export function currencyOf(text: string, amount: number, own: string): string | undefined {
  const figure = payableFigures(text).find(({ values }) => values.some((value) => isSame(value, amount)));
  if (!figure) return undefined;
  const before = text.slice(Math.max(0, figure.start - 12), figure.start);
  const after = text.slice(figure.end, figure.end + 24);
  if (/\bUS\$\s?$/i.test(before)) return 'USD';
  if (/\bRD\$?\s?$/i.test(before) || /^\s?pesos? dominicanos?/i.test(after)) return 'DOP';
  if (/€\s?$/.test(before) || /^\s?(?:€|euros?(?!\p{L}))/iu.test(after)) return 'EUR';
  if (/£\s?$/.test(before) || /^\s?£/.test(after)) return 'GBP';
  const code = /\b([a-z]{3})\$?\s?$/i.exec(before)?.[1] ?? /^\s?([a-z]{3})\b/i.exec(after)?.[1];
  if (code && (code === code.toUpperCase() || /^(?:usd|dop|eur|gbp|mxn)$/i.test(code)) && CURRENCY_CODES.has(code.toUpperCase())) {
    return code.toUpperCase();
  }
  if (/^\s?(?:d[oó]lar(?:es)?|dollars?)(?!\p{L})/iu.test(after)) return DOLLARS.has(own) ? undefined : 'USD';
  return undefined;
}

const SPANISH_OR_PESOS =
  /\bRD\s?\$|\b(?:DOP|MXN|COP|CLP|ARS|pesos?|compra|consumo|tarjeta|monto|pago|cuenta|transferencia|transacci[oó]n|retiro|dep[oó]sito|usted|tu)(?!\p{L})/iu;

/** Whether the amount has a `$` alone that means US dollars: in English, with no sign of pesos. */
export function isUsDollarSign(text: string, amount: number, own: string): boolean {
  if (DOLLARS.has(own) || SPANISH_OR_PESOS.test(text)) return false;
  return payableFigures(text).some(
    ({ values, start }) =>
      values.some((value) => isSame(value, amount)) && /(?<!\p{L})\$\s?$/u.test(text.slice(Math.max(0, start - 4), start)),
  );
}

/** A number of days, a count or a year is not an amount, unless the text says so. */
const isBareAmount = (value: number) => value > 31 && !(Number.isInteger(value) && value >= 1900 && value < 2100);

type SuppliedFigure = Pick<Figure, 'kind'> & { value: number };

const PERCENT_KEY = /pct|percent|rate/i;
const COUNT_KEY = /days|count$|^(?:year|month|day|limit|leftOut|position)$|version$/i;

/** Every figure of the facts, with what it is: a day of a date is not an amount. */
function suppliedFigures(facts: unknown, key = ''): SuppliedFigure[] {
  if (typeof facts === 'number') {
    const isLimitOfCard = key === 'limit' && facts > 200;
    const kind = PERCENT_KEY.test(key) ? 'percent' : COUNT_KEY.test(key) && !isLimitOfCard ? 'plain' : 'money';
    return [{ kind, value: Math.abs(facts) }];
  }
  if (typeof facts === 'string') return figuresIn(facts).flatMap(({ kind, values }) => values.map((value) => ({ kind, value })));
  if (!facts || typeof facts !== 'object') return [];
  if (Array.isArray(facts)) return facts.flatMap((fact) => suppliedFigures(fact, key));
  return Object.entries(facts).flatMap(([name, fact]) => suppliedFigures(fact, name));
}

/**
 * The amounts and percentages of a generated text that match no supplied figure of the
 * same kind, exact or rounded as the text writes it. `facts` is what the model received.
 */
export function unsuppliedFigures(text: string, facts: unknown): string[] {
  const supplied = suppliedFigures(facts);
  const isSupplied = ({ kind, values, tolerance }: Figure) =>
    supplied.some(
      (fact) =>
        (kind === 'plain' || kind === 'code' || fact.kind === kind) &&
        values.some((value) => isSame(value, fact.value) || Math.abs(value - fact.value) < tolerance),
    );
  return figuresIn(text)
    .filter(({ kind, values }) => kind === 'money' || kind === 'percent' || (kind !== 'duration' && values.every(isBareAmount)))
    .filter((figure) => !isSupplied(figure))
    .map(({ start, end }) => text.slice(start, end));
}

const MONTHS = ['jan|ene', 'feb', 'mar', 'apr|abr', 'may', 'jun', 'jul', 'aug|ago', 'sep|set', 'oct', 'nov', 'dec|dic'];
const MONTH_NAME =
  '(jan(?:uary)?|ene(?:ro)?|feb(?:ruary|rero)?|mar(?:ch|zo)?|apr(?:il)?|abr(?:il)?|mayo?|june?|junio|july?|julio|aug(?:ust)?|ago(?:sto)?|sept?(?:ember|iembre)?|set(?:iembre)?|oct(?:ober|ubre)?|nov(?:ember|iembre)?|dec(?:ember)?|dic(?:iembre)?)\\.?';
const MONTH_FIRST = new RegExp(`\\b${MONTH_NAME}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.,]\\d|\\d)(?:,?\\s+(\\d{4})\\b)?`, 'gi');
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?${MONTH_NAME}(?!\\p{L})(?:,?\\s+(?:del?\\s+)?(\\d{4})\\b)?`, 'giu');

/** The calendar dates of a text as `YYYY-MM-DD`, or `MM-DD` when it gives no year. */
function datesIn(text: string): string[] {
  const dates = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}(?!\d)/g)].map(([date]) => date);
  const add = (day: string, name: string, year?: string) => {
    const month = MONTHS.findIndex((names) => names.split('|').includes(name.slice(0, 3).toLowerCase())) + 1;
    dates.push(`${year ? `${year}-` : ''}${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`);
  };
  for (const [, name, day, year] of text.matchAll(MONTH_FIRST)) add(day, name, year);
  for (const [, day, name, year] of text.matchAll(DAY_FIRST)) add(day, name, year);
  return dates;
}

/** The dates of a generated text that are not in the facts. */
export function unsuppliedDates(text: string, facts: unknown): string[] {
  const written = datesIn(text);
  if (written.length === 0) return [];
  const supplied = datesIn(JSON.stringify(facts));
  return written.filter((date) => !supplied.some((fact) => fact === date || (date.length === 5 && fact.endsWith(date))));
}
