import type { gmail_v1 } from 'googleapis';
import type { GmailMessage } from '../../../../shared/types';
import { cleanEmailText } from '../../../../shared/email-text';

/** A Gmail API message as the system stores it, with its body cleaned. */
export function parseGmailMessage(message: gmail_v1.Schema$Message): GmailMessage {
  const header = (name: string) =>
    message.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';

  return {
    id: message.id!,
    threadId: message.threadId!,
    historyId: message.historyId!,
    internalDate: message.internalDate!,
    from: header('From'),
    to: header('To'),
    subject: header('Subject'),
    snippet: message.snippet ?? '',
    body: extractBody(message.payload),
    labels: message.labelIds ?? [],
  };
}

/** Prefers the plain text part; searches nested parts such as mixed > alternative > html. */
function extractBody(part: gmail_v1.Schema$MessagePart | undefined): string {
  if (!part) return '';
  if (!part.parts?.length) return isAttachment(part) ? '' : decode(part);

  for (const mimeType of ['text/plain', 'text/html']) {
    const child = part.parts.find((p) => p.mimeType === mimeType && !isAttachment(p));
    const text = child && decode(child);
    if (text) return text;
  }
  for (const child of part.parts) {
    const text = extractBody(child);
    if (text) return text;
  }
  return '';
}

function isAttachment(part: gmail_v1.Schema$MessagePart): boolean {
  return Boolean(part.filename) || Boolean(part.mimeType && !/^(text|multipart)\//.test(part.mimeType));
}

function decode(part: gmail_v1.Schema$MessagePart): string {
  if (!part.body?.data) return '';
  return cleanEmailText(Buffer.from(part.body.data, 'base64url').toString('utf-8'));
}
