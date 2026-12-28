import { Schema, model, Document } from 'mongoose';

export const CARD_NETWORKS = [
  'visa', 'mastercard', 'amex', 'discover', 'diners', 'jcb', 'unionpay', 'other',
] as const;
export type CardNetwork = (typeof CARD_NETWORKS)[number];

interface CardFeeInterface {
  type: 'rate' | 'fixed';
  value: number;
}

/**
 * A card the tenant registered. Holds only non-sensitive details: never add the
 * full number, verification code or PIN (PCI DSS requirement 3). Balances are
 * computed on read from `statement` or `balance`, the terms and the linked transactions.
 */
export interface CreditCardInterface extends Document {
  userId: string;
  name: string;
  network: CardNetwork;
  lastFour: string;
  issuer?: string | null;
  cardholderName?: string | null;
  /** `YYYY-MM`. */
  expiry?: string | null;
  color?: string | null;

  creditLimit: number;
  /** Percent a year, e.g. 60. */
  annualInterestRate: number;
  statementDay: number;
  paymentDueDay: number;
  /** Share of the current principal in the minimum payment, e.g. 1/12. */
  minimumPaymentShare: number;
  lateFee?: CardFeeInterface | null;
  overLimitFee?: CardFeeInterface | null;

  /** The latest statement the user entered; the starting point of every figure. */
  statement: {
    /** Calendar day, `YYYY-MM-DD`. */
    closingDate: string;
    principal: number;
    interestAndFees: number;
    overduePrincipal: number;
  };
  /** What the bank showed at a moment. When present, the debt starts from it. */
  balance?: {
    asOf: Date;
    /** Interest and fees included. Negative: money in the user's favour. */
    owed: number;
    interestAndFees: number;
    /** False when only the balance was entered, and not the statement in force. */
    isStatementKnown: boolean;
  } | null;
  loans: {
    name?: string;
    amount: number;
    annualRate: number;
    payments: number;
    /** Instalments billed up to and including `statement`. */
    paymentsBilled: number;
  }[];

  createdAt: Date;
  updatedAt: Date;
}

const CardFeeSchema = new Schema<CardFeeInterface>({
  type: { type: String, enum: ['rate', 'fixed'], required: true },
  value: { type: Number, required: true, min: 0 },
}, { _id: false });

const CreditCardSchema = new Schema<CreditCardInterface>({
  userId: { type: String, required: true },
  name: { type: String, required: true },
  network: { type: String, enum: CARD_NETWORKS, required: true },
  lastFour: { type: String, required: true, match: /^\d{4}$/ },
  issuer: { type: String },
  cardholderName: { type: String },
  expiry: { type: String },
  color: { type: String },

  creditLimit: { type: Number, required: true },
  annualInterestRate: { type: Number, required: true },
  statementDay: { type: Number, required: true, min: 1, max: 31 },
  paymentDueDay: { type: Number, required: true, min: 1, max: 31 },
  minimumPaymentShare: { type: Number, required: true },
  lateFee: { type: CardFeeSchema },
  overLimitFee: { type: CardFeeSchema },

  statement: {
    closingDate: { type: String, required: true },
    principal: { type: Number, required: true },
    interestAndFees: { type: Number, required: true },
    overduePrincipal: { type: Number, default: 0 },
  },
  balance: {
    type: new Schema({
      asOf: { type: Date, required: true },
      owed: { type: Number, required: true },
      interestAndFees: { type: Number, required: true },
      isStatementKnown: { type: Boolean, required: true },
    }, { _id: false }),
  },
  loans: [{
    _id: false,
    name: { type: String },
    amount: { type: Number, required: true },
    annualRate: { type: Number, required: true },
    payments: { type: Number, required: true },
    paymentsBilled: { type: Number, required: true },
  }],
}, {
  timestamps: true,
  collection: 'credit_cards',
});

// Every read is per tenant; ingestion also looks a card up by its last digits.
CreditCardSchema.index({ userId: 1, lastFour: 1 });

export const CreditCard = model<CreditCardInterface>('CreditCard', CreditCardSchema);
