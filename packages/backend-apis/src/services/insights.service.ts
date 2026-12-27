import { Alert, Transaction } from '../../../temporal-workflows/src/models';
import {
  addDays,
  dayInMonth,
  dayOf,
  daysBetween,
  daysRange,
  monthDays,
  monthOf,
  type Day,
} from '../../../temporal-workflows/src/shared/calendar';
import {
  RECURRING_HISTORY_DAYS,
  cardUsePct,
  changePct,
  comparisonDays,
  isUnusual,
  percentOf,
  recurringCharge,
  savingsRate,
  type RecurringCharge,
} from '../../../temporal-workflows/src/shared/insights';
import { countable, round2 } from '../../../temporal-workflows/src/shared/money';
import { today, walletSettings, type WalletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import { ValidationError } from '../http/errors';
import type { BudgetDTO } from '../types/budget.types';
import { MAX_PERIOD_DAYS, type InsightsFilters, type InsightsSummaryDTO, type UpcomingPaymentDTO } from '../types/insights.types';
import type { SpendingPaceDTO } from '../types/transaction.types';
import { BudgetService } from './budget.service';
import { CreditCardService, type CardsOverview } from './credit-card.service';
import { fixedCharges, periodFigures, type DailyExpense, type FixedCharge } from './period-figures';
import { SpendingService, pastMonths, usualHistory } from './spending.service';
import { toTransactionDTO } from './transaction.service';

const TOP_MERCHANTS = 5;
const RECENT = 4;
const MAX_UPCOMING = 10;
const UPCOMING_DAYS = 30;

interface Period {
  first: Day;
  last: Day;
  isCurrentMonth: boolean;
}

/** Everything the home and analysis screens show about a period, without a model. */
export class InsightsService {
  private budgets = new BudgetService();
  private cards = new CreditCardService();
  private spending = new SpendingService();

  async getSummary(
    userId: string,
    filters: InsightsFilters,
    { budgetHidden = false } = {},
  ): Promise<InsightsSummaryDTO> {
    const wallet = await walletSettings(userId);
    const now = today(wallet);
    const period = resolvePeriod(filters, now);
    const { first, last, isCurrentMonth } = period;
    const { year, month } = monthOf(last);
    // The budget and the balance count the whole month, a later day included.
    const range = daysRange(first, isCurrentMonth ? monthDays(year, month).last : last, wallet.timezone);
    const before = comparisonDays(first, last);
    const thisMonth = monthOf(now);

    const [figures, previous, merchants, daily, recent, recurring, charges, cards, budget, history, unreadAlerts, needsReview] =
      await Promise.all([
        periodFigures(wallet, range),
        periodFigures(wallet, daysRange(before.first, before.last, wallet.timezone)),
        topMerchants(wallet, range),
        dailyTotals(wallet, range),
        Transaction.find({ userId, transactionDate: range }).sort({ transactionDate: -1, _id: -1 }).limit(RECENT).lean(),
        recurringCharges(wallet, now),
        fixedCharges(wallet, thisMonth.year, thisMonth.month),
        this.cards.getOverview(wallet, year, month),
        isCurrentMonth ? this.budgets.getCurrent(userId) : null,
        isCurrentMonth ? usualHistory(wallet, now) : [],
        Alert.countDocuments({ userId, read: false }),
        Transaction.countDocuments({ userId, needsReview: true }),
      ]);
    const pace = isCurrentMonth && !budgetHidden ? await this.spending.paceOf(wallet, budget, history) : null;
    const previousByCategory = new Map(previous.byCategory.map((c) => [c.category, c.spent]));
    const unusual = unusualCategories(history, now, figures);

    return {
      period: { startDate: first, endDate: last, timezone: wallet.timezone, isCurrentMonth },
      currency: wallet.currency,
      cashFlow: {
        income: figures.income,
        expenses: figures.expenses,
        net: round2(figures.income - figures.expenses),
        savingsRate: savingsRate(figures.income, figures.expenses),
        fixed: figures.fixed,
        variable: figures.variable,
        count: figures.count,
      },
      otherCurrencies: figures.otherCurrencies,
      comparison: {
        startDate: before.first,
        endDate: before.last,
        income: previous.income,
        expenses: previous.expenses,
        expensesChangePct: changePct(figures.expenses, previous.expenses),
      },
      categories: figures.byCategory.map(({ category, spent }) => {
        const usual = previousByCategory.get(category) ?? 0;
        return {
          category,
          spent: round2(spent),
          sharePct: percentOf(spent, figures.expenses) ?? 0,
          previous: round2(usual),
          changePct: changePct(spent, usual),
          isUnusual: unusual.has(category),
        };
      }),
      topMerchants: merchants,
      daily: fillDays(daily, first, last),
      budget: budget && budgetFigures(budget, budgetHidden),
      forecast: pace && forecastFigures(pace),
      recurring: {
        monthlyTotal: round2(recurring.reduce((sum, r) => sum + r.amount, 0)),
        items: recurring,
      },
      upcoming: upcomingPayments(charges, cards, now),
      cards: cardFigures(cards, now),
      recent: recent.map(toTransactionDTO),
      unreadAlerts,
      needsReview,
    };
  }
}

/** The month to date without dates. A period that includes today ends today. */
function resolvePeriod({ startDate, endDate }: InsightsFilters, now: Day): Period {
  const first = startDate ?? dayInMonth(endDate ?? now, 0, 1);
  const requested = endDate ?? (first > now ? first : now);
  const last = first <= now && requested > now ? now : requested;
  // Checked here because a missing day is only known now.
  if (daysBetween(first, endDate ?? last) >= MAX_PERIOD_DAYS) {
    const message = `must be within ${MAX_PERIOD_DAYS} days of startDate`;
    throw new ValidationError(`endDate: ${message}`, [{ field: 'endDate', message }]);
  }
  return { first, last, isCurrentMonth: first === dayInMonth(now, 0, 1) && last === now };
}

async function topMerchants(wallet: WalletSettings, transactionDate: object) {
  const rows = await Transaction.aggregate<{ _id: string; spent: number; count: number }>([
    { $match: { ...countable(wallet), transactionType: 'debit', transactionDate } },
    { $group: { _id: '$merchant', spent: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $sort: { spent: -1, _id: 1 } },
    { $limit: TOP_MERCHANTS },
  ]);
  return rows.map(({ _id, spent, count }) => ({ merchant: _id, spent: round2(spent), count }));
}

type DailyTotals = InsightsSummaryDTO['daily'];

async function dailyTotals(wallet: WalletSettings, transactionDate: object): Promise<DailyTotals> {
  const sumOf = (type: string) => ({ $sum: { $cond: [{ $eq: ['$transactionType', type] }, '$amount', 0] } });
  const rows = await Transaction.aggregate<{ _id: Day; income: number; expenses: number }>([
    { $match: { ...countable(wallet), transactionDate } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$transactionDate', timezone: wallet.timezone } },
        income: sumOf('credit'),
        expenses: sumOf('debit'),
      },
    },
  ]);
  return rows.map(({ _id, income, expenses }) => ({ date: _id, income: round2(income), expenses: round2(expenses) }));
}

/** Every day of the period in order, and any later day that already has a transaction. */
function fillDays(rows: DailyTotals, first: Day, last: Day): DailyTotals {
  const byDay = new Map(rows.map((row) => [row.date, row]));
  for (let day = first; day <= last; day = addDays(day, 1)) {
    if (!byDay.has(day)) byDay.set(day, { date: day, income: 0, expenses: 0 });
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The merchants that charge about the same every month. */
async function recurringCharges(wallet: WalletSettings, now: Day): Promise<RecurringCharge[]> {
  const rows = await Transaction.aggregate<{ _id: string; charges: { at: Date; amount: number }[] }>([
    {
      $match: {
        ...countable(wallet),
        transactionType: 'debit',
        transactionDate: daysRange(addDays(now, -RECURRING_HISTORY_DAYS), now, wallet.timezone),
      },
    },
    { $group: { _id: '$merchant', charges: { $push: { at: '$transactionDate', amount: '$amount' } } } },
    // More than one a month is not a monthly charge, so a busy merchant is left out early.
    { $match: { 'charges.2': { $exists: true }, 'charges.6': { $exists: false } } },
  ]);
  return rows
    .map(({ _id, charges }) =>
      recurringCharge(
        _id,
        charges.map((c) => ({ day: dayOf(c.at, wallet.timezone), amount: c.amount })),
        now,
      ),
    )
    .filter((charge) => charge !== null)
    .sort((a, b) => a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.merchant.localeCompare(b.merchant));
}

function unusualCategories(
  history: DailyExpense[],
  now: Day,
  { byCategory, expenses }: { byCategory: { category: string; spent: number }[]; expenses: number },
): Set<string> {
  const months = pastMonths(history, now).map(({ rows }) => rows.filter((r) => r.day.slice(8) <= now.slice(8)));
  const spentIn = (category: string) =>
    months.map((rows) => rows.reduce((sum, r) => sum + (r.category === category ? r.spent : 0), 0));
  return new Set(
    byCategory.filter((c) => isUnusual(c.spent, spentIn(c.category), expenses)).map((c) => c.category),
  );
}

function budgetFigures(budget: BudgetDTO, hidden: boolean): InsightsSummaryDTO['budget'] {
  const spent = budget.totalSpent;
  // Even a percentage would reveal the total, because the spending is shown.
  if (hidden) return { total: null, spent, percentUsed: null, balance: null, balanceBasis: null, budgetHidden: true };
  return {
    total: budget.totalBudget,
    spent,
    percentUsed: percentOf(spent, budget.totalBudget ?? 0),
    balance: budget.balance,
    balanceBasis: budget.balanceBasis,
  };
}

function forecastFigures(pace: SpendingPaceDTO): InsightsSummaryDTO['forecast'] {
  return {
    projectedExpenses: pace.projectedExpenses,
    safeToSpendPerDay: pace.safeToSpendPerDay,
    reservedForFixed: pace.reservedForFixed,
    daysLeft: pace.daysInMonth - pace.daysElapsed + 1,
    status: pace.status,
  };
}

/** Fixed expenses still expected this month, and card payments due soon. */
function upcomingPayments(charges: FixedCharge[], { cards }: CardsOverview, now: Day): UpcomingPaymentDTO[] {
  const fixed = charges
    .filter((c) => !c.isPosted)
    .map(({ merchant, amount, lastDay }): UpcomingPaymentDTO => {
      const dueDate = dayInMonth(now, 0, Number(lastDay.slice(8)));
      return { kind: 'fixed', label: merchant, amount, dueDate: dueDate < now ? null : dueDate, cardId: null };
    });
  const limit = addDays(now, UPCOMING_DAYS);
  const cardPayments = cards
    .map(({ id, name, status: { statement } }): UpcomingPaymentDTO => ({
      kind: 'card',
      label: name,
      amount: statement.remaining.total,
      dueDate: statement.dueDate,
      cardId: id,
    }))
    .filter((p) => p.amount > 0 && p.dueDate! >= now && p.dueDate! <= limit);
  const order = ({ dueDate }: UpcomingPaymentDTO) => dueDate ?? '9999-12-31';
  return [...cardPayments, ...fixed]
    .sort((a, b) => order(a).localeCompare(order(b)) || b.amount - a.amount)
    .slice(0, MAX_UPCOMING);
}

function cardFigures({ cards, monthCosts }: CardsOverview, now: Day): InsightsSummaryDTO['cards'] {
  const sum = (of: (card: CardsOverview['cards'][number]) => number) =>
    round2(cards.reduce((total, card) => total + of(card), 0));
  const owed = sum(({ status }) => Math.max(0, status.balance.total));
  const limit = sum(({ creditLimit }) => creditLimit);
  const isDueThisMonth = (day: Day) => day.slice(0, 7) === now.slice(0, 7);
  return {
    owed,
    limit,
    usePct: cardUsePct(owed, limit),
    dueThisMonth: sum(({ status: { statement } }) =>
      isDueThisMonth(statement.dueDate) ? statement.remaining.total : 0,
    ),
    monthCosts,
  };
}
