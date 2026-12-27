/**
 * The JSON of a lookup, within `max` characters: the longest list loses whole rows from
 * its end until it fits, and says how many were left out.
 */
export function fitResult(result: unknown, max: number): string {
  const json = JSON.stringify(result);
  if (json.length <= max || !result || typeof result !== 'object') return json;

  const fields = { ...(result as Record<string, unknown>) };
  let leftOut = Number(fields.leftOut) || 0;
  for (;;) {
    const lists = Object.entries(fields).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
    const [name, rows] = lists.sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0] ?? [];
    if (!name || !rows?.length) return JSON.stringify({ truncated: true });
    fields[name] = rows.slice(0, -1);
    leftOut += 1;
    const fitted = JSON.stringify({ ...fields, truncated: true, leftOut });
    if (fitted.length <= max) return fitted;
  }
}
