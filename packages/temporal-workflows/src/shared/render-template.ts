/**
 * Fills the `{{var}}` marks of a prompt. An unknown mark becomes empty, so a prompt
 * edited at runtime may use a variable an older worker does not supply.
 */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? '');
}
