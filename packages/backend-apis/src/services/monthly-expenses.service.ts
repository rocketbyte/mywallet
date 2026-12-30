import {
  dayInMonth,
  daysRange,
  monthDays,
  monthOf,
  type Day,
} from '../../../temporal-workflows/src/shared/calendar';
import { round2, totalsByMonth, type MonthTotals } from '../../../temporal-workflows/src/shared/money';
import { today, walletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import { ValidationError } from '../http/errors';
import type { CardInterestDTO, MonthlyExpensesDTO } from '../types/insights.types';
import type { MonthCost } from './credit-card.calculator';
import { CreditCardService } from './credit-card.service';
import { fixedCharges, type FixedCharge } from './period-figures';

/** The month asked for and the ones before it. */
const TREND_MONTHS = 6;

const NOTHING: MonthTotals = {
  income: 0,
  expenses: 0,
  withoutCards: { total: 0, count: 0 },
  onCards: { total: 0, count: 0, bankCharges: 0 },
  cardPayments: { total: 0, count: 0 },
  count: 0,
};

interface CardCosts {
  id: string;
  name: string;
  /** One for each month of the trend. */
  costs: MonthCost[];
}

/** What a month cost, with and without cards, and what the cards added to it. */
export class MonthlyExpensesService {
  private cards = new CreditCardService();

  async get(userId: string, requested?: string): Promise<MonthlyExpensesDTO> {
    const wallet = await walletSettings(userId);
    const thisMonth = today(wallet).slice(0, 7);
    const month = requested ?? thisMonth;
    if (month > thisMonth) {
      const message = 'must not be after the current month';
      throw new ValidationError(`month: ${message}`, [{ field: 'month', message }]);
    }
    const isCurrentMonth = month === thisMonth;
    const first: Day = `${month}-01`;
    const months = Array.from({ length: TREND_MONTHS }, (_, i) => dayInMonth(first, i + 1 - TREND_MONTHS, 1).slice(0, 7));
    const { year, month: number } = monthOf(first);
    const range = daysRange(`${months[0]}-01`, monthDays(year, number).last, wallet.timezone);

    const [totals, charges, cards] = await Promise.all([
      totalsByMonth(wallet, range, month),
      fixedCharges(wallet, year, number),
      this.cards.getCostsByMonth(wallet, months),
    ]);
    const own = (key: string) => totals.get(key)?.get(wallet.currency) ?? NOTHING;
    const { expenses, withoutCards, onCards, cardPayments } = own(month);
    const chargedIn = months.map((_, i) => chargedBy(cards.map((card) => card.costs[i])));
    const cardInterest = interestOf(cards);

    return {
      month,
      currency: wallet.currency,
      timezone: wallet.timezone,
      isCurrentMonth,
      expenses,
      withoutCards,
      onCards,
      cardInterest,
      withInterest: round2(expenses + (cardInterest.charged ?? 0) + cardInterest.ifUnpaid),
      cardPayments,
      everyMonth: everyMonth(charges, first, isCurrentMonth),
      trend: months.map((key, i) => ({
        month: key,
        withoutCards: own(key).withoutCards.total,
        onCards: own(key).onCards.total,
        charged: chargedIn[i],
      })),
      otherCurrencies: [...(totals.get(month) ?? [])]
        .filter(([currency, { count }]) => currency !== wallet.currency && count > 0)
        .map(([currency, { income, expenses, count }]) => ({ currency, income, expenses, count }))
        .sort((a, b) => a.currency.localeCompare(b.currency)),
    };
  }
}

/** Null when no card knows its cost; 0 without cards. */
function chargedBy(costs: MonthCost[]): number | null {
  const known = costs.map((cost) => cost.charged).filter((charged) => charged !== null);
  return known.length === 0 && costs.length > 0 ? null : round2(known.reduce((sum, charged) => sum + charged, 0));
}

/** Of the month asked for, the last of the trend. */
function interestOf(cards: CardCosts[]): MonthlyExpensesDTO['cardInterest'] {
  const costs = cards.map((card) => ({ card, cost: card.costs[TREND_MONTHS - 1] }));
  const charged = chargedBy(costs.map(({ cost }) => cost));
  const items = costs.flatMap(({ card: { id, name }, cost: { closingDate, dueDate, ...cost } }): CardInterestDTO[] => [
    { cardId: id, name, kind: 'charged', amount: cost.charged ?? 0, closingDate, dueDate: null },
    { cardId: id, name, kind: 'ifUnpaid', amount: cost.ifUnpaid, closingDate, dueDate },
  ]);
  return {
    charged,
    ifUnpaid: round2(costs.reduce((sum, { cost }) => sum + cost.ifUnpaid, 0)),
    isPartial: charged !== null && costs.some(({ cost }) => cost.charged === null),
    items: items.filter(({ amount }) => amount > 0),
  };
}

/** The fixed expenses. In a month that ended, only those that were paid. */
function everyMonth(charges: FixedCharge[], first: Day, isCurrentMonth: boolean): MonthlyExpensesDTO['everyMonth'] {
  const items = charges
    .filter(({ isPosted }) => isPosted || isCurrentMonth)
    .map(({ merchant, category, amount, lastDay, isPosted }) => ({
      merchant,
      category,
      amount: round2(amount),
      // The 31st is the last day in a shorter month.
      day: Number(dayInMonth(first, 0, Number(lastDay.slice(8))).slice(8)),
      isPosted,
    }))
    .sort((a, b) => a.day - b.day || b.amount - a.amount || a.merchant.localeCompare(b.merchant));
  const sum = (posted: boolean) =>
    round2(items.reduce((total, { isPosted, amount }) => total + (isPosted === posted ? amount : 0), 0));
  const [posted, toCome] = [sum(true), sum(false)];
  return { total: round2(posted + toCome), posted, toCome, items };
}
