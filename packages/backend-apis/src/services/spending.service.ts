import {
  addDays,
  dayInMonth,
  daysRange,
  monthDays,
  monthOf,
  startOfDay,
  type Day,
} from '../../../temporal-workflows/src/shared/calendar';
import {
  paceStatus,
  projectedExpenses,
  projectedVariable,
  reservedForFixed,
  safeToSpend,
  usualDailyRate,
} from '../../../temporal-workflows/src/shared/insights';
import { budgetBalance, round2 } from '../../../temporal-workflows/src/shared/money';
import { today, walletSettings, type WalletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import type { BudgetDTO } from '../types/budget.types';
import type {
  BalanceDTO,
  BalanceFilters,
  FixedExpensesSummaryDTO,
  SpendingPaceDTO,
} from '../types/transaction.types';
import { BudgetService } from './budget.service';
import { CreditCardService } from './credit-card.service';
import { dailyExpenses, fixedCharges, periodFigures, type DailyExpense, type FixedCharge } from './period-figures';

/** The months before the current one that say what is usual. */
const USUAL_MONTHS = 3;

export interface PaceInput {
  today: Day;
  income: number;
  expenses: number;
  /** The part of `expenses` that is not fixed. */
  variable: number;
  cardCosts: number;
  /** 0 when the tenant has no budget. */
  totalBudget: number;
  /** Every fixed expense of the month, posted or not. */
  fixedCommitment: number;
  usualRate: number | null;
}

/** The month so far against its budget, with where it is heading. */
export function computeSpendingPace(input: PaceInput): SpendingPaceDTO {
  const { income, expenses, variable, cardCosts, totalBudget, fixedCommitment, usualRate } = input;
  const { year, month } = monthOf(input.today);
  const daysInMonth = monthDays(year, month).count;
  const daysElapsed = Number(input.today.slice(8));
  const pace = { daysElapsed, daysInMonth, variable, usualRate };

  const fixedPosted = round2(expenses - variable);
  const reserved = reservedForFixed(fixedCommitment, fixedPosted);
  const variableBudget = round2(Math.max(0, totalBudget - fixedCommitment));
  const dailyAverage = variable / daysElapsed;
  const expectedDailyAverage = variableBudget / daysInMonth;
  const { balance } = budgetBalance(income, totalBudget, expenses + cardCosts);
  const safe =
    totalBudget > 0 || income > 0 ? safeToSpend(balance, reserved, daysInMonth - daysElapsed + 1) : null;

  return {
    dailyAverage: round2(dailyAverage),
    expectedDailyAverage: round2(expectedDailyAverage),
    projectedExpenses: projectedExpenses(pace, fixedCommitment, fixedPosted),
    variableBudget,
    variancePct:
      expectedDailyAverage > 0
        ? Math.round(((dailyAverage - expectedDailyAverage) / expectedDailyAverage) * 100)
        : null,
    safeToSpendRemaining: safe?.total ?? null,
    safeToSpendPerDay: safe?.perDay ?? null,
    reservedForFixed: reserved,
    status: paceStatus(projectedVariable(pace), totalBudget, variableBudget),
    daysElapsed,
    daysInMonth,
  };
}

/** The complete months before `day`'s that have expenses, newest first. */
export function pastMonths(history: DailyExpense[], day: Day): { rows: DailyExpense[]; days: number }[] {
  return Array.from({ length: USUAL_MONTHS }, (_, i) => {
    const { year, month } = monthOf(dayInMonth(day, -1 - i, 1));
    const { first, last, count } = monthDays(year, month);
    return { rows: history.filter((r) => r.day >= first && r.day <= last), days: count };
  }).filter((m) => m.rows.length > 0);
}

/** The daily expenses that `pastMonths` reads for `day`. */
export function usualHistory(wallet: WalletSettings, day: Day): Promise<DailyExpense[]> {
  return dailyExpenses(wallet, dayInMonth(day, -USUAL_MONTHS, 1), dayInMonth(day, -1, 31));
}

export class SpendingService {
  private budgets = new BudgetService();
  private cards = new CreditCardService();

  /** Income and expenses between two days, both included; everything without them. */
  async getBalance(userId: string, { startDate, endDate }: BalanceFilters): Promise<BalanceDTO> {
    const wallet = await walletSettings(userId);
    const figures = await periodFigures(wallet, dayFilter(startDate, endDate, wallet.timezone));
    return {
      currency: wallet.currency,
      credits: figures.income,
      debits: figures.expenses,
      balance: round2(figures.income - figures.expenses),
      count: figures.count,
      byCategory: figures.byCategory,
      variableExpenses: figures.variable,
      otherCurrencies: figures.otherCurrencies,
      startDate,
      endDate,
    };
  }

  async getFixedExpensesSummary(userId: string): Promise<FixedExpensesSummaryDTO> {
    const wallet = await walletSettings(userId);
    const { year, month } = monthOf(today(wallet));
    const charges = await fixedCharges(wallet, year, month);
    return { total: round2(charges.reduce((sum, c) => sum + c.amount, 0)) };
  }

  async getSpendingPace(userId: string): Promise<SpendingPaceDTO> {
    const wallet = await walletSettings(userId);
    return this.paceOf(wallet, await this.budgets.getCurrent(userId), await usualHistory(wallet, today(wallet)));
  }

  /** The current month's pace, from the budget and the history the caller has read. */
  async paceOf(wallet: WalletSettings, budget: BudgetDTO | null, history: DailyExpense[]): Promise<SpendingPaceDTO> {
    const day = today(wallet);
    const { year, month } = monthOf(day);
    const { first, last } = monthDays(year, month);
    const [figures, charges, cardCosts] = await Promise.all([
      periodFigures(wallet, daysRange(first, last, wallet.timezone)),
      fixedCharges(wallet, year, month),
      budget ? budget.cardCosts : this.cards.getMonthCosts(wallet.userId, year, month),
    ]);
    const usual = pastMonths(history, day).map(({ rows, days }) => ({
      variable: rows.reduce((sum, r) => sum + (r.isFixed ? 0 : r.spent), 0),
      days,
    }));
    const sum = (some: FixedCharge[]) => some.reduce((total, c) => total + c.amount, 0);
    return computeSpendingPace({
      today: day,
      income: figures.income,
      expenses: figures.expenses,
      variable: round2(figures.variable - sum(charges.filter((c) => c.isPosted && !c.isFixed))),
      cardCosts,
      totalBudget: budget?.totalBudget ?? 0,
      fixedCommitment: round2(sum(charges)),
      usualRate: usualDailyRate(usual),
    });
  }
}

/** The instants of the days between two optional limits, both included. */
export function dayFilter(first: Day | undefined, last: Day | undefined, timezone: string) {
  if (!first && !last) return undefined;
  return {
    ...(first && { $gte: startOfDay(first, timezone) }),
    ...(last && { $lt: startOfDay(addDays(last, 1), timezone) }),
  };
}
