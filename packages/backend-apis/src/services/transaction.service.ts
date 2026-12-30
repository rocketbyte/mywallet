import { randomUUID } from 'crypto';
import { isValidObjectId, type UpdateQuery } from 'mongoose';
import { CreditCard, Transaction } from '../../../temporal-workflows/src/models';
import type { CardRole, Stored, TransactionInterface } from '../../../temporal-workflows/src/models';
import { normalizeMerchant } from '../../../temporal-workflows/src/shared/normalize-merchant';
import { SUPPORTED_TRANSACTION_CATEGORIES } from '../../../temporal-workflows/src/shared/categories';
import { findInheritedFixedExpense } from '../../../temporal-workflows/src/shared/fixed-expense';
import { evaluateBudgetAlert } from '../../../temporal-workflows/src/shared/budget-alert';
import { dayInMonth, dayOf, parseInstant, startOfDay } from '../../../temporal-workflows/src/shared/calendar';
import { NOT_CARD_PAYMENT, round2 } from '../../../temporal-workflows/src/shared/money';
import { walletSettings, type WalletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import { ValidationError } from '../http/errors';
import { escapeRegex } from '../../../temporal-workflows/src/shared/escape-regex';
import { dayFilter } from './spending.service';
import type {
  CreateTransactionInput,
  SupportedCategoryDTO,
  TransactionDTO,
  TransactionFilters,
  TransactionTotalsDTO,
  UpdateTransactionInput,
} from '../types/transaction.types';

/** A fixed expense is by definition an expense, so income cannot be marked as one. */
export class FixedExpenseOnIncomeError extends ValidationError {
  constructor() {
    super('isFixedExpense can only be set on expense (debit) transactions');
  }
}

/** The write links a card the tenant does not have. */
class InvalidCardLinkError extends ValidationError {}

interface CardLinkFields {
  creditCardId?: string;
  cardRole?: CardRole;
}

/**
 * The card fields a write leaves on a transaction that has `current`. Returns
 * null when the write does not touch them.
 */
async function resolveCardLink(
  userId: string,
  input: UpdateTransactionInput,
  current: CardLinkFields = {},
): Promise<CardLinkFields | null> {
  if (input.creditCardId === undefined && input.cardRole === undefined) return null;

  const creditCardId =
    input.creditCardId === undefined ? current.creditCardId : input.creditCardId;
  if (creditCardId != null) {
    if (creditCardId !== current.creditCardId) {
      const owned =
        isValidObjectId(creditCardId) && (await CreditCard.exists({ _id: creditCardId, userId }));
      if (!owned) throw new InvalidCardLinkError('creditCardId is not one of your cards');
    }
    const cardRole = input.cardRole === undefined ? current.cardRole : input.cardRole;
    return { creditCardId, cardRole: cardRole ?? 'purchase' };
  }

  // A payment whose card was deleted has a role but no card. It stays a payment
  // until the role itself is changed.
  const keepsRole =
    !current.creditCardId &&
    current.cardRole === 'payment' &&
    (input.cardRole === undefined || input.cardRole === 'payment');
  if (keepsRole) return null;
  if (input.cardRole === 'payment') {
    throw new InvalidCardLinkError('A card payment needs a creditCardId');
  }
  return {};
}

export function toTransactionDTO(tx: Stored<TransactionInterface>): TransactionDTO {
  return {
    id: String(tx._id),
    userId: tx.userId,
    transactionDate: new Date(tx.transactionDate).toISOString(),
    merchant: tx.merchant,
    amount: tx.transactionType === 'credit' ? Math.abs(tx.amount) : -Math.abs(tx.amount),
    currency: tx.currency,
    category: tx.category,
    source: tx.source ?? 'email',
    account: tx.accountNumber
      ? `${tx.bankName ?? ''} •${tx.accountNumber.slice(-4)}`.trim()
      : undefined,
    note: tx.note,
    isIncome: tx.transactionType === 'credit',
    isFixedExpense: tx.isFixedExpense ?? false,
    isRecurrent: tx.isRecurrent ?? false,
    creditCardId: tx.creditCardId,
    cardRole: tx.cardRole,
    aiConfidence: tx.confidence,
    needsReview: tx.needsReview ?? false,
    createdAt: tx.createdAt,
  };
}

/** `_id` breaks ties, so no page repeats or skips a row. */
const SORTS = {
  date: { transactionDate: 1, _id: 1 },
  '-date': { transactionDate: -1, _id: -1 },
  amount: { amount: 1, _id: 1 },
  '-amount': { amount: -1, _id: -1 },
} as const;

const TYPE_FILTERS = {
  income: { transactionType: 'credit', ...NOT_CARD_PAYMENT },
  expense: { transactionType: 'debit', ...NOT_CARD_PAYMENT },
  card_payment: { cardRole: 'payment' },
} as const;

/** A payment to a card is in neither, also when it is asked for by its type. */
const PAID_WITH = { card: { cardRole: 'purchase' }, other: { cardRole: null } } as const;

/** Rows stored before a flag existed have no field; `$ne` counts them as false. */
const flag = (value: boolean) => (value ? true : { $ne: true });

function listQuery(wallet: WalletSettings, filters: Partial<TransactionFilters>): Record<string, unknown> {
  const { category, type, minAmount, maxAmount, creditCardId, currency, source, search } = filters;
  const dates = dayFilter(filters.startDate, filters.endDate, wallet.timezone);
  const contains = search && { $regex: escapeRegex(search), $options: 'i' };
  return {
    userId: wallet.userId,
    ...(type && TYPE_FILTERS[type]),
    ...(category?.length && { category: category.length === 1 ? category[0] : { $in: category } }),
    ...(dates && { transactionDate: dates }),
    ...((minAmount !== undefined || maxAmount !== undefined) && {
      amount: {
        ...(minAmount !== undefined && { $gte: minAmount }),
        ...(maxAmount !== undefined && { $lte: maxAmount }),
      },
    }),
    ...(creditCardId && { creditCardId }),
    ...(filters.paidWith && { $and: [PAID_WITH[filters.paidWith]] }),
    ...(currency && { currency }),
    ...(source && { source }),
    ...(filters.isFixedExpense !== undefined && { isFixedExpense: flag(filters.isFixedExpense) }),
    ...(filters.isRecurrent !== undefined && { isRecurrent: flag(filters.isRecurrent) }),
    ...(filters.needsReview !== undefined && { needsReview: flag(filters.needsReview) }),
    ...(contains && { $or: [{ merchant: contains }, { note: contains }] }),
  };
}

/** Per currency, over every match. A card payment is counted but adds to no amount. */
async function listTotals(query: Record<string, unknown>): Promise<TransactionTotalsDTO[]> {
  const sumOf = (type: 'credit' | 'debit') => ({
    $sum: {
      $cond: [{ $and: [{ $eq: ['$transactionType', type] }, { $ne: ['$cardRole', 'payment'] }] }, '$amount', 0],
    },
  });
  const rows = await Transaction.aggregate<{ _id: string; income: number; expenses: number; count: number }>([
    { $match: query },
    { $group: { _id: '$currency', income: sumOf('credit'), expenses: sumOf('debit'), count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  return rows.map(({ _id, income, expenses, count }) => ({
    currency: _id,
    income: round2(income),
    expenses: round2(expenses),
    net: round2(income - expenses),
    count,
  }));
}

/** A date without an offset, or without a time, is in the tenant's timezone. */
function readDate(text: string, { timezone }: WalletSettings): Date {
  return parseInstant(text, timezone) ?? new Date(text);
}

export class TransactionService {
  async list(userId: string, filters: TransactionFilters) {
    const { limit, offset } = filters;
    const query = listQuery(await walletSettings(userId), filters);
    const [docs, totals] = await Promise.all([
      Transaction.find(query).sort(SORTS[filters.sort ?? '-date']).skip(offset).limit(limit).lean(),
      listTotals(query),
    ]);
    const total = totals.reduce((sum, t) => sum + t.count, 0);
    return {
      transactions: docs.map(toTransactionDTO),
      totals,
      pagination: { total, limit, offset, hasMore: offset + limit < total },
    };
  }

  async create(userId: string, input: CreateTransactionInput): Promise<TransactionDTO> {
    const wallet = await walletSettings(userId);
    const transactionDate = readDate(input.transactionDate, wallet);
    const currency = input.currency ?? wallet.currency;
    const merchant = normalizeMerchant(input.merchant);
    const amount = round2(Math.abs(input.amount));
    const category = input.category;
    const transactionType = resolveTransactionType(input) ?? 'debit';

    // A fixed expense is by definition an expense — reject marking income.
    if (input.isFixedExpense === true && transactionType === 'credit') {
      throw new FixedExpenseOnIncomeError();
    }

    // A new expense inherits the fixed-expense flag from a matching one in the
    // previous month, so recurring costs stay flagged without re-marking. An
    // explicit `isFixedExpense: true` from the caller always wins. Income never
    // qualifies, so the flag (and the inheritance lookup) is debit-only.
    const isFixedExpense =
      transactionType === 'debit' &&
      (input.isFixedExpense === true ||
        (await findInheritedFixedExpense({
          userId,
          category,
          amount,
          merchant,
          transactionDate,
          timezone: wallet.timezone,
        })));

    const cardLink = await resolveCardLink(userId, input);

    const doc = await Transaction.create({
      userId,
      // Synthetic id so the sparse-unique { userId, emailId } index gets a unique
      // value per manual row — a compound sparse index still indexes documents
      // that have `userId`, so omitting emailId would collide on { userId, null }.
      // Future imports can still dedup against real provider message ids.
      emailId: `manual-${randomUUID()}`,
      transactionDate,
      merchant,
      amount,
      currency,
      category,
      subcategory: input.subcategory ?? undefined,
      transactionType,
      source: input.source ?? 'manual',
      accountNumber: input.account ?? undefined,
      note: input.note ?? undefined,
      isFixedExpense,
      isRecurrent: input.isRecurrent ?? false,
      ...cardLink,
    });

    // Raise an over-budget alert if this manual debit pushed its category's
    // month-to-date spend to or past its limit — same rule and idempotency as
    // the email-ingestion store step. No-op for credits, unbudgeted categories,
    // or when the account opted out.
    await evaluateBudgetAlert({ userId, category, transactionType, transactionDate, currency });

    return toTransactionDTO(doc.toObject());
  }

  /** The canonical, supported category taxonomy ({ key, label }), display-ordered. */
  listCategories(): SupportedCategoryDTO[] {
    return SUPPORTED_TRANSACTION_CATEGORIES.map((c) => ({ key: c.key, label: c.label }));
  }

  async getById(userId: string, id: string): Promise<TransactionDTO | null> {
    const doc = await Transaction.findOne({ _id: id, userId }).lean();
    return doc ? toTransactionDTO(doc) : null;
  }

  async update(userId: string, id: string, input: UpdateTransactionInput): Promise<TransactionDTO | null> {
    const wallet = await walletSettings(userId);
    // Whoever edits or confirms a transaction has reviewed it.
    const updates: Record<string, unknown> = { needsReview: false };
    if (input.merchant !== undefined) updates.merchant = normalizeMerchant(input.merchant);
    if (input.category !== undefined) updates.category = input.category;
    if (input.subcategory !== undefined) updates.subcategory = input.subcategory;
    if (input.currency !== undefined) updates.currency = input.currency;
    if (input.note !== undefined) updates.note = input.note;
    if (input.source !== undefined) updates.source = input.source;
    if (input.isFixedExpense !== undefined) updates.isFixedExpense = input.isFixedExpense;
    if (input.isRecurrent !== undefined) updates.isRecurrent = input.isRecurrent;
    const transactionType = resolveTransactionType(input);
    if (transactionType !== undefined) updates.transactionType = transactionType;
    if (input.amount !== undefined) updates.amount = round2(Math.abs(input.amount));
    if (input.transactionDate) updates.transactionDate = readDate(input.transactionDate, wallet);

    // A fixed expense is by definition an expense: reject marking a row that is
    // (or stays) income. A request that flips the row to debit in the same call
    // is allowed. Checked against the resulting type before writing.
    if (input.isFixedExpense === true) {
      const existing = await Transaction.findOne({ _id: id, userId }).lean();
      if (!existing) return null;
      const resultingType = transactionType ?? existing.transactionType;
      if (resultingType === 'credit') throw new FixedExpenseOnIncomeError();
    }

    // Income is never a fixed expense, so flipping a row to income drops the mark.
    // Only this row: its siblings are still expenses.
    if (transactionType === 'credit') updates.isFixedExpense = false;

    const operation: UpdateQuery<TransactionInterface> = { $set: updates };
    if (input.creditCardId !== undefined || input.cardRole !== undefined) {
      const existing = await Transaction.findOne({ _id: id, userId }).lean();
      if (!existing) return null;
      const cardLink = await resolveCardLink(userId, input, existing);
      if (cardLink?.creditCardId) Object.assign(updates, cardLink);
      else if (cardLink) operation.$unset = { creditCardId: 1, cardRole: 1 };
    }

    const doc = await Transaction.findOneAndUpdate({ _id: id, userId }, operation, { returnDocument: 'after' }).lean();
    if (!doc) return null;

    // A fixed expense is recurring, so the flag applies to the whole group: every
    // transaction of this user sharing the (category, amount, merchant) signature
    // is marked/unmarked together. Idempotent and tenant-scoped by construction.
    // An income row is outside that group, so it must not unmark the expenses.
    if (input.isFixedExpense !== undefined && doc.transactionType !== 'credit') {
      await this.propagateFixedExpense(wallet, doc, input.isFixedExpense);
    }
    return toTransactionDTO(doc);
  }

  /**
   * Applies `value` to transactions owned by `userId` that share the target's
   * fixed-expense signature (same category, amount, and merchant) AND fall within
   * the 3-month trailing window anchored on the target's date — from the first of
   * the month two months before the target's month, through the target's date.
   * The target itself is already updated by the caller (so it is flagged even if
   * it sits outside the window). Pure data op — no external I/O, no Temporal.
   */
  private async propagateFixedExpense(
    { userId, timezone }: WalletSettings,
    target: { category: string; amount: number; merchant: string; transactionDate: Date },
    value: boolean,
  ): Promise<void> {
    const anchor = new Date(target.transactionDate);
    const windowStart = startOfDay(dayInMonth(dayOf(anchor, timezone), -2, 1), timezone);
    await Transaction.updateMany(
      {
        userId,
        // Income is never a fixed expense — only propagate to debit siblings.
        transactionType: 'debit',
        category: target.category,
        amount: target.amount,
        merchant: target.merchant,
        transactionDate: { $gte: windowStart, $lte: anchor },
      },
      { $set: { isFixedExpense: value } },
    );
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await Transaction.findOneAndDelete({ _id: id, userId });
    return result !== null;
  }
}

/**
 * Resolves the transaction direction from an input payload. `transactionType`
 * is authoritative; the legacy `isIncome` boolean is honored only as a fallback
 * for older clients. Returns `undefined` when neither field is present (so a
 * partial update leaves the stored value untouched).
 */
function resolveTransactionType(
  input: UpdateTransactionInput,
): 'debit' | 'credit' | undefined {
  if (input.transactionType !== undefined) return input.transactionType;
  if (input.isIncome !== undefined) return input.isIncome ? 'credit' : 'debit';
  return undefined;
}
