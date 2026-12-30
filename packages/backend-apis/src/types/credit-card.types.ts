import { z } from 'zod';
import { CARD_NETWORKS, type CreditCardInterface } from '../../../temporal-workflows/src/models/credit-card.model';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import { MAX_AMOUNT, calendarDay } from '../http/schemas';
import type { CardStatus } from '../services/credit-card.calculator';
import type { CardProjection, PaymentChoice, ProjectedTotals } from '../services/credit-card.projection';

const text = z.string().trim().min(1).max(60);
const money = z.number().min(0).max(MAX_AMOUNT).transform(round2);
const signedMoney = z.number().min(-MAX_AMOUNT).max(MAX_AMOUNT).transform(round2);
const percent = z.number().min(0).max(1000);
const dayOfMonth = z.number().int().min(1).max(31);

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

/** What the bank shows today: the debt, or what is left to spend. */
const balance = z
  .object({
    /** Negative when the user has money in their favour. */
    owed: signedMoney.optional(),
    /** Negative when the card is over its limit. */
    available: signedMoney.optional(),
    /** The part that is interest and fees, when the statement is not sent. */
    interestAndFees: money.optional(),
  })
  .strict()
  .refine((b) => (b.owed === undefined) !== (b.available === undefined), 'needs either owed or available');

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
const cardFields = z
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
    minimumPaymentShare: z.number().gt(0).max(1),
    lateFee: fee.nullable().optional(),
    overLimitFee: fee.nullable().optional(),
    statement: statement.optional(),
    balance: balance.optional(),
    loans: z.array(loan).max(20),
  })
  .strict();

export const CreateCreditCardSchema = cardFields.extend({
  minimumPaymentShare: cardFields.shape.minimumPaymentShare.default(1 / 12),
  loans: cardFields.shape.loans.default([]),
}).refine((card) => card.statement || card.balance, {
  path: ['balance'],
  message: 'send the balance of today, the latest statement or both',
});

/** Built without the defaults: a field left out of an update must not reset the stored one. */
export const UpdateCreditCardSchema = cardFields.partial();

export const PaymentPreviewQuery = z.object({
  amount: z.coerce.number({ message: 'must be a number greater than 0' }).min(0.01).max(MAX_AMOUNT).transform(round2),
});

export const ProjectionQuery = z.object({ months: z.coerce.number().int().min(1).max(12).default(12) });

export type CreateCreditCardInput = z.output<typeof CreateCreditCardSchema>;
export type UpdateCreditCardInput = z.output<typeof UpdateCreditCardSchema>;

/** The card as entered, plus `status`: what it owes today. */
export interface CreditCardDTO extends Omit<CreateCreditCardInput, 'statement' | 'balance'> {
  id: string;
  statement: CreditCardInterface['statement'];
  balance: Pick<NonNullable<CreditCardInterface['balance']>, 'asOf' | 'owed' | 'isStatementKnown'> | null;
  status: CardStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Read-only: the next months of the cards that owe something, without new purchases. */
export interface CreditCardsProjectionDTO {
  asOf: string;
  currency: string;
  months: number;
  cards: (CardProjection & {
    cardId: string;
    name: string;
    statement: { remaining: number; minimum: number; dueDate: string; isOverdue: boolean };
  })[];
  total: Record<PaymentChoice, ProjectedTotals>;
}
