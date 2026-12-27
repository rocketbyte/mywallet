import { z } from 'zod';
import { CARD_NETWORKS } from '../../../temporal-workflows/src/models/credit-card.model';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import type { CardStatus } from '../services/credit-card.calculator';

const MAX_AMOUNT = 1e10;

const text = z.string().trim().min(1).max(60);
const money = z.number().min(0).max(MAX_AMOUNT).transform(round2);
const percent = z.number().min(0).max(1000);
const dayOfMonth = z.number().int().min(1).max(31);

const calendarDay = z.string().refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'must be a date formatted YYYY-MM-DD');

const fee = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rate'), value: percent }).strict(),
  z.object({ type: z.literal('fixed'), value: money }).strict(),
]);

const statement = z
  .object({
    closingDate: calendarDay,
    principal: money,
    interestAndFees: money,
    overduePrincipal: money.default(0),
  })
  .strict()
  .refine((s) => s.overduePrincipal <= s.principal, {
    path: ['overduePrincipal'],
    message: 'cannot be more than principal',
  });

const loan = z
  .object({
    name: text.optional(),
    amount: money.refine((amount) => amount > 0, 'must be greater than 0'),
    annualRate: percent,
    payments: z.number().int().min(1).max(360),
    paymentsBilled: z.number().int().min(0),
  })
  .strict()
  .refine((l) => l.paymentsBilled <= l.payments, {
    path: ['paymentsBilled'],
    message: 'cannot be more than payments',
  });

/**
 * Strict on purpose: an unknown field, such as a verification code or a PIN
 * under any name, rejects the request instead of being dropped silently.
 */
export const CreateCreditCardSchema = z
  .object({
    name: text,
    network: z.enum(CARD_NETWORKS),
    lastFour: z.string().regex(/^\d{4}$/, 'must be exactly four digits'),
    issuer: text.nullable().optional(),
    cardholderName: text.nullable().optional(),
    expiry: z
      .string()
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'must be formatted YYYY-MM')
      .nullable()
      .optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'must be formatted #RRGGBB')
      .nullable()
      .optional(),
    creditLimit: money.refine((amount) => amount > 0, 'must be greater than 0'),
    annualInterestRate: percent,
    statementDay: dayOfMonth,
    paymentDueDay: dayOfMonth,
    minimumPaymentShare: z.number().gt(0).max(1).default(1 / 12),
    lateFee: fee.nullable().optional(),
    overLimitFee: fee.nullable().optional(),
    statement,
    loans: z.array(loan).max(20).default([]),
  })
  .strict();

export const UpdateCreditCardSchema = CreateCreditCardSchema.partial();

export const PaymentAmountSchema = z.coerce.number().min(0.01).max(MAX_AMOUNT).transform(round2);

export type CreateCreditCardInput = z.output<typeof CreateCreditCardSchema>;
export type UpdateCreditCardInput = z.output<typeof UpdateCreditCardSchema>;

/** The card as entered, plus `status`: what it owes today. */
export interface CreditCardDTO extends CreateCreditCardInput {
  id: string;
  status: CardStatus;
  createdAt: Date;
  updatedAt: Date;
}
