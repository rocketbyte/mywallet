import { isValidObjectId } from 'mongoose';
import { CreditCard, Transaction } from '../../../temporal-workflows/src/models';
import type { CreditCardInterface } from '../../../temporal-workflows/src/models/credit-card.model';
import { linkStoredTransactions } from '../../../temporal-workflows/src/shared/card-link';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import { localDay } from '../utils/date.utils';
import type {
  CreateCreditCardInput,
  CreditCardDTO,
  UpdateCreditCardInput,
} from '../types/credit-card.types';
import {
  addDays,
  cardStatus,
  costsInMonth,
  dayInMonth,
  previewPayment,
  type CardActivity,
  type CardInput,
  type PaymentPreview,
} from './credit-card.calculator';

/** Keeps the list, and the budget that reads every card, bounded. */
const MAX_CARDS = 50;

/** An older statement is not "the latest one", and rolling it forward is guesswork. */
const MAX_STATEMENT_AGE_DAYS = 366;

/** The input is well formed but does not fit the card. Maps to HTTP 400. */
export class InvalidCreditCardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCreditCardError';
  }
}

export class CreditCardService {
  async list(userId: string): Promise<CreditCardDTO[]> {
    const cards = await CreditCard.find({ userId }).sort({ createdAt: 1 }).lean<CreditCardInterface[]>();
    return this.toDTOs(userId, cards);
  }

  async getById(userId: string, id: string): Promise<CreditCardDTO | null> {
    const card = await this.find(userId, id);
    return card && (await this.toDTOs(userId, [card]))[0];
  }

  async create(userId: string, input: CreateCreditCardInput): Promise<CreditCardDTO> {
    assertRecentStatement(input.statement);
    assertStatementDay(input.statement, input.statementDay);
    if ((await CreditCard.countDocuments({ userId })) >= MAX_CARDS) {
      throw new InvalidCreditCardError(`A wallet can have at most ${MAX_CARDS} cards`);
    }

    const card = (await CreditCard.create({ ...input, userId })).toObject();
    await linkStoredTransactions(userId, { id: String(card._id), lastFour: card.lastFour });
    return (await this.toDTOs(userId, [card]))[0];
  }

  async update(
    userId: string,
    id: string,
    input: UpdateCreditCardInput,
  ): Promise<CreditCardDTO | null> {
    const existing = await this.find(userId, id);
    if (!existing) return null;

    if (input.statement) assertRecentStatement(input.statement);
    assertStatementDay(
      input.statement ?? existing.statement,
      input.statementDay ?? existing.statementDay,
    );

    const updates = { ...input };
    if (input.statement && !input.loans) {
      updates.loans = advanceLoans(
        existing.loans,
        monthsBetween(existing.statement.closingDate, input.statement.closingDate),
      );
    }

    const card = await CreditCard.findOneAndUpdate(
      { _id: id, userId },
      { $set: updates },
      { new: true, runValidators: true },
    ).lean<CreditCardInterface>();
    if (!card) return null;
    if (card.lastFour !== existing.lastFour) {
      await linkStoredTransactions(userId, { id, lastFour: card.lastFour });
    }
    return (await this.toDTOs(userId, [card]))[0];
  }

  /** Unlinks the card's transactions but keeps their role: old payments stay payments. */
  async delete(userId: string, id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const card = await CreditCard.findOneAndDelete({ _id: id, userId }).lean();
    if (!card) return false;
    await Transaction.updateMany({ userId, creditCardId: id }, { $unset: { creditCardId: 1 } });
    return true;
  }

  async previewPayment(userId: string, id: string, amount: number): Promise<PaymentPreview | null> {
    const card = await this.find(userId, id);
    if (!card) return null;
    const [input] = await this.toCalculatorInputs(userId, [card]);
    return previewPayment(input, amount, localDay(new Date()));
  }

  /** The certain card costs of a calendar month (`month` 1-12), over all the tenant's cards. */
  async getMonthCosts(userId: string, year: number, month: number): Promise<number> {
    const cards = await CreditCard.find({ userId }).lean<CreditCardInterface[]>();
    const today = localDay(new Date());
    const inputs = await this.toCalculatorInputs(userId, cards);
    return round2(inputs.reduce((sum, card) => sum + costsInMonth(card, year, month, today), 0));
  }

  private async find(userId: string, id: string): Promise<CreditCardInterface | null> {
    if (!isValidObjectId(id)) return null;
    return CreditCard.findOne({ _id: id, userId }).lean<CreditCardInterface>();
  }

  private async toDTOs(userId: string, cards: CreditCardInterface[]): Promise<CreditCardDTO[]> {
    const today = localDay(new Date());
    const inputs = await this.toCalculatorInputs(userId, cards);
    return cards.map((card, i) => ({
      id: String(card._id),
      name: card.name,
      network: card.network,
      lastFour: card.lastFour,
      issuer: card.issuer,
      cardholderName: card.cardholderName,
      expiry: card.expiry,
      color: card.color,
      creditLimit: card.creditLimit,
      annualInterestRate: card.annualInterestRate,
      statementDay: card.statementDay,
      paymentDueDay: card.paymentDueDay,
      minimumPaymentShare: card.minimumPaymentShare,
      lateFee: card.lateFee,
      overLimitFee: card.overLimitFee,
      statement: card.statement,
      loans: card.loans,
      status: cardStatus(inputs[i], today),
      createdAt: card.createdAt,
      updatedAt: card.updatedAt,
    }));
  }

  /** Joins each card with its linked transactions since its statement, in one query. */
  private async toCalculatorInputs(
    userId: string,
    cards: CreditCardInterface[],
  ): Promise<CardInput[]> {
    if (cards.length === 0) return [];
    const oldest = cards.map((c) => c.statement.closingDate).sort()[0];
    const rows = await Transaction.find({
      userId,
      creditCardId: { $in: cards.map((c) => String(c._id)) },
      transactionDate: { $gte: new Date(`${addDays(oldest, 1)}T00:00:00`) },
    })
      .select('creditCardId cardRole transactionType amount transactionDate')
      .lean();

    const activity = new Map<string, CardActivity[]>();
    for (const row of rows) {
      const isPurchase = row.cardRole !== 'payment' && row.transactionType === 'debit';
      const list = activity.get(row.creditCardId!) ?? [];
      list.push({
        date: localDay(new Date(row.transactionDate)),
        amount: Math.abs(row.amount),
        kind: isPurchase ? 'purchase' : 'credit',
      });
      activity.set(row.creditCardId!, list);
    }

    return cards.map((card) => ({
      terms: card,
      statement: {
        closingDate: card.statement.closingDate,
        principal: card.statement.principal,
        charges: card.statement.interestAndFees,
        overduePrincipal: card.statement.overduePrincipal,
      },
      loans: card.loans,
      activity: activity.get(String(card._id)) ?? [],
    }));
  }
}

function assertRecentStatement({ closingDate }: { closingDate: string }): void {
  const today = localDay(new Date());
  if (closingDate > today) {
    throw new InvalidCreditCardError('statement.closingDate cannot be in the future');
  }
  if (closingDate < addDays(today, -MAX_STATEMENT_AGE_DAYS)) {
    throw new InvalidCreditCardError('statement.closingDate is over a year old; enter the latest statement');
  }
}

/** Every later date derives from the statement day, so the entered statement must fall on it. */
function assertStatementDay({ closingDate }: { closingDate: string }, statementDay: number): void {
  const expected = dayInMonth(closingDate, 0, statementDay);
  if (closingDate !== expected) {
    throw new InvalidCreditCardError(
      `statement.closingDate must fall on the statement day (${expected}); to change the day, send the matching statement too`,
    );
  }
}

function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

/**
 * Moves the plans along with a newly entered statement, so an instalment is not
 * billed twice. A plan whose last instalment came before it is finished and dropped.
 */
function advanceLoans(
  loans: CreditCardInterface['loans'],
  months: number,
): CreditCardInterface['loans'] {
  return loans
    .map((loan) => ({ ...loan, paymentsBilled: Math.max(0, loan.paymentsBilled + months) }))
    .filter((loan) => loan.paymentsBilled <= loan.payments);
}
