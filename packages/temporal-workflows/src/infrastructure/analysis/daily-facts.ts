/** The daily report's facts, and the parts of it that code writes. Pure. */
import type { Anomaly } from '../../shared/anomalies';
import { formatMoney } from '../../shared/alert-i18n';
import type { AnalysisLanguage } from '../../shared/analysis-i18n';
import { localizedCategoryLabel } from '../../shared/categories';
import { monthDays, monthOf } from '../../shared/calendar';
import { percentOf } from '../../shared/insights';
import { round2 } from '../../shared/money';
import type { DailyAnalysisAIResult, DailyAnalysisContext } from '../../shared/types';

type Suggestion = DailyAnalysisAIResult['suggestions'][number];

/** Transactions the model reads; a busier day is represented by its largest ones. */
const MAX_TRANSACTIONS = 40;

/** Everything the model may talk about, with every figure already worked out. */
export function dailyFacts(context: DailyAnalysisContext) {
  const { analysisDate, currency, totals, balance, budgetSnapshot, priorSummaries } = context;
  const byCategory = new Map<string, number>();
  for (const { transactionType, category, amount } of context.transactions) {
    if (transactionType === 'debit') byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
  }
  const largest = [...context.transactions].sort((a, b) => b.amount - a.amount).slice(0, MAX_TRANSACTIONS);
  const { year, month } = monthOf(analysisDate);
  return {
    date: analysisDate,
    currency,
    totals,
    balance,
    budget: budgetSnapshot && {
      ...budgetSnapshot,
      remaining: round2(budgetSnapshot.totalBudget - budgetSnapshot.totalSpent),
      percentOfMonthElapsed: percentOf(Number(analysisDate.slice(8)), monthDays(year, month).count),
    },
    categories: [...byCategory]
      .sort((a, b) => b[1] - a[1])
      .map(([category, total]) => ({ category, total: round2(total), percent: percentOf(total, totals.expenses) })),
    transactions: largest.map(({ merchant, amount, transactionType, category }) => ({
      merchant,
      amount,
      type: transactionType,
      category,
    })),
    transactionsLeftOut: context.transactions.length - largest.length,
    anomalies: context.anomalies ?? [],
    recentSummaries: priorSummaries,
  };
}

export type DailyFacts = ReturnType<typeof dailyFacts>;

/** What the user should look at, said whether or not the model mentions it. */
export function anomalySuggestions(anomalies: Anomaly[], currency: string, language: AnalysisLanguage): Suggestion[] {
  const es = language === 'es';
  const suggestions: Suggestion[] = [];
  for (const { kind, merchant, amount, usual } of anomalies) {
    const money = formatMoney(amount, currency);
    const id = `${kind.replace(/_/g, '-')}-${suggestions.length + 1}`;
    if (kind === 'possible_duplicate') {
      suggestions.push({
        id,
        title: es ? 'Posible cobro duplicado' : 'Possible duplicate charge',
        body: es
          ? `${merchant} cobró ${money} dos veces en pocos minutos. Revisa si es un error.`
          : `${merchant} charged ${money} twice within minutes. Check whether it is a mistake.`,
        urgency: 'urgent',
      });
    } else if (kind === 'large_amount') {
      const typical = formatMoney(usual ?? 0, currency);
      suggestions.push({
        id,
        title: es ? 'Cobro más alto de lo usual' : 'Larger charge than usual',
        body: es
          ? `${merchant} cobró ${money}; lo usual es ${typical}.`
          : `${merchant} charged ${money}; it is usually ${typical}.`,
        urgency: 'warn',
      });
    }
  }
  const isNew = anomalies.filter(({ kind }) => kind === 'new_merchant').map(({ merchant }) => merchant);
  if (isNew.length > 0) {
    const names = isNew.slice(0, 5).join(', ');
    suggestions.push({
      id: 'new-merchants',
      title: es ? 'Comercios nuevos' : 'New merchants',
      body: es ? `Primer cobro de: ${names}. ¿Los reconoces?` : `First charge from: ${names}. Do you recognize them?`,
      urgency: 'info',
    });
  }
  return suggestions;
}

/** The report when the model's text could not be used. */
export function dailyTextFromFigures(facts: DailyFacts, language: AnalysisLanguage) {
  const es = language === 'es';
  const money = (amount: number) => formatMoney(amount, facts.currency);
  const [top] = facts.categories;
  const { income, expenses } = facts.totals;
  const summary = es
    ? `Gastaste ${money(expenses)} y recibiste ${money(income)}.`
    : `You spent ${money(expenses)} and received ${money(income)}.`;
  const lines = [summary];
  if (top) {
    const label = localizedCategoryLabel(top.category, language);
    lines.push(es ? `Mayor gasto: ${label}, ${money(top.total)}.` : `Largest category: ${label}, ${money(top.total)}.`);
  }
  if (facts.budget) {
    const { totalSpent, totalBudget, percentUsed, daysRemainingInPeriod: days } = facts.budget;
    lines.push(
      es
        ? `Presupuesto del mes: ${money(totalSpent)} de ${money(totalBudget)} (${percentUsed}%), con ${days} días por delante.`
        : `This month's budget: ${money(totalSpent)} of ${money(totalBudget)} (${percentUsed}%), with ${days} days to go.`,
    );
  }
  return { summary, fullSummary: lines.join('\n\n') };
}
