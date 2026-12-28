/**
 * What a model's answer about an email must look like, and the checks of that answer
 * against the email. Pure.
 */
import { z } from 'zod';
import { isTransactionCategoryKey } from './categories';
import { cleanEmailText, emailForModel } from './email-text';
import { hasAmount, isUsDollarSign, mentionsAmount } from './figures';

/** Below this, a result is kept but the user must look at it. */
export const MIN_CONFIDENCE = 0.7;

/** Characters of the body each step reads. */
export const EMAIL_LIMITS = { classify: 1_500, extract: 4_000 } as const;

const optionalText = z.string().trim().nullish().transform((value) => value || undefined).catch(undefined);
/** A model that does not say how sure it is, is not sure. */
const confidence = z.coerce.number().min(0).max(1).catch(0);

export const ClassificationSchema = z.object({
  isTransaction: z.boolean(),
  confidence,
  transactionType: z
    .enum(['credit', 'debit', 'transfer', 'payment', 'refund', 'other'])
    .nullish()
    .transform((value) => value ?? undefined)
    .catch(undefined),
  reasoning: optionalText,
});

export const ExtractionSchema = z.object({
  amount: z.coerce.number().refine((value) => Number.isFinite(value) && value !== 0).transform(Math.abs),
  merchant: optionalText,
  currency: z.string().trim().regex(/^[a-z]{3}$/i).toUpperCase().optional().catch(undefined),
  transactionDate: optionalText,
  transactionType: z.enum(['debit', 'credit']).optional().catch(undefined),
  bankName: optionalText,
  accountLast4: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => /\d{4}$/.exec(String(value ?? ''))?.[0])
    .catch(undefined),
  referenceNumber: optionalText,
  category: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .refine(isTransactionCategoryKey)
    .catch('other'),
  description: optionalText,
  confidence,
});

export interface EmailText {
  subject: string;
  body: string;
}

/** The part of an email a model may read. */
export function readableEmail({ subject, body }: EmailText): EmailText {
  return { subject: emailForModel(subject), body: emailForModel(body) };
}

const textOf = ({ subject, body }: EmailText) => `${subject}\n${body}`;

/** Without an amount an email cannot be a transaction, and no model has to say so. */
export function mayBeTransaction(readable: EmailText): boolean {
  return hasAmount(textOf(readable));
}

/** An amount the email only names inside an order to the model. It must not be stored. */
export function isInjectedAmount(amount: number, email: EmailText, readable: EmailText): boolean {
  const original = `${cleanEmailText(email.subject)}\n${cleanEmailText(email.body)}`;
  return mentionsAmount(original, amount) && !mentionsAmount(textOf(readable), amount);
}

export function isAmountInEmail(amount: number, readable: EmailText): boolean {
  return mentionsAmount(textOf(readable), amount);
}

export function isCardInEmail(last4: string, readable: EmailText): boolean {
  return new RegExp(`${last4}(?!\\d)`).test(textOf(readable));
}

/** The model's currency, unless it took a US dollar sign for the wallet's own currency. */
export function transactionCurrency(extracted: string | undefined, amount: number, readable: EmailText, own: string): string {
  if (extracted && extracted !== own) return extracted;
  return isUsDollarSign(textOf(readable), amount, own) ? 'USD' : own;
}
