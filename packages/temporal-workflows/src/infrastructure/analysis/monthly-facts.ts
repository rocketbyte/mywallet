/** The monthly note's facts, and the note code writes when the model's cannot be used. Pure. */
import { formatMoney } from '../../shared/alert-i18n';
import type { AnalysisLanguage } from '../../shared/analysis-i18n';
import { localizedCategoryLabel } from '../../shared/categories';
import { changePct, percentOf, savingsRate } from '../../shared/insights';
import { round2 } from '../../shared/money';
import type { MonthlyAnalysisContext } from '../../shared/types';

const NEAR_LIMIT_PERCENT = 80;
/** The usual share of income to save. The note may compare with it. */
const SAVINGS_GUIDELINE_PERCENT = 20;

/** The budget's state, decided here so the model does not have to work it out. */
function budgetVerdict(snapshot: MonthlyAnalysisContext['budgetSnapshot']) {
  if (!snapshot || snapshot.totalBudget <= 0) return null;
  const { totalBudget, totalSpent, percentUsed, daysRemainingInPeriod } = snapshot;
  const isOver = totalSpent > totalBudget;
  const status = isOver ? 'over_budget' : percentUsed >= NEAR_LIMIT_PERCENT ? 'near_limit' : 'under_budget';
  return {
    status,
    total: totalBudget,
    spent: totalSpent,
    remaining: isOver ? 0 : round2(totalBudget - totalSpent),
    exceededBy: isOver ? round2(totalSpent - totalBudget) : 0,
    percentUsed,
    daysRemaining: daysRemainingInPeriod,
  };
}

export function monthlyFacts(context: MonthlyAnalysisContext) {
  const { totals, previousTotals, categories = [] } = context;
  const budget = budgetVerdict(context.budgetSnapshot);
  return {
    month: `${context.year}-${String(context.month).padStart(2, '0')}`,
    currency: context.currency,
    hasData: context.dailyCount > 0 || totals.expenses > 0 || totals.income > 0 || budget !== null,
    totals,
    savingsRatePercent: savingsRate(totals.income, totals.expenses),
    savingsGuidelinePercent: SAVINGS_GUIDELINE_PERCENT,
    balance: context.balance,
    budget,
    previousMonthToSameDay: previousTotals && {
      ...previousTotals,
      expensesChangePercent: changePct(totals.expenses, previousTotals.expenses),
    },
    categories: categories.map(({ category, total, previousTotal }) => ({
      category,
      total,
      percent: percentOf(total, totals.expenses),
      previousTotal,
      changePercent: changePct(total, previousTotal),
    })),
    dailySummaries: context.dailySummaries,
    previousNote: context.priorMonthNote,
  };
}

export type MonthlyFacts = ReturnType<typeof monthlyFacts>;

export function monthlyNoteFromFigures(facts: MonthlyFacts, language: AnalysisLanguage): string {
  const es = language === 'es';
  const money = (amount: number) => formatMoney(amount, facts.currency);
  if (!facts.hasData) {
    return es
      ? 'Todavía no hay datos suficientes para un análisis de este mes.'
      : 'There is not enough data for a review of this month yet.';
  }
  const { income, expenses, net } = facts.totals;
  const lines = [
    es
      ? `Este mes recibiste ${money(income)} y gastaste ${money(expenses)}, con un neto de ${money(net)}.`
      : `This month you received ${money(income)} and spent ${money(expenses)}, a net of ${money(net)}.`,
  ];
  if (facts.budget) {
    const { spent, total, percentUsed } = facts.budget;
    lines.push(
      es
        ? `Llevas ${money(spent)} de tu presupuesto de ${money(total)} (${percentUsed}%).`
        : `You have used ${money(spent)} of your ${money(total)} budget (${percentUsed}%).`,
    );
  }
  const [top] = facts.categories;
  if (top) {
    const label = localizedCategoryLabel(top.category, language);
    lines.push(es ? `Tu mayor gasto es ${label}, con ${money(top.total)}.` : `Your largest category is ${label}, at ${money(top.total)}.`);
  }
  return lines.join(' ');
}
