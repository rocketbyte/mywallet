/**
 * Writes the answer from the result of a tool, in English or Spanish. It costs no tokens,
 * and no figure is copied by a model. It works nothing out: every figure is in the result.
 */
import type { z } from 'zod';
import type { Day } from '../../../../temporal-workflows/src/shared/calendar';
import type { budgetOutput, cardsOutput, insightsOutput } from '../tools/account.tools';
import type { analyzeOutput } from '../tools/analyze-transactions.tool';
import type { findOutput } from '../tools/find-transactions.tool';
import type { Language } from './language';
import { capital, dayText, filtersText, groupName, money, periodPhrase, plain } from './phrases';

export interface AnswerContext {
  language: Language;
  today: Day;
  currency: string;
  /** Which part of the insights was asked for. */
  about?: string;
}

type Found = z.output<typeof findOutput>;
type Analysis = z.output<typeof analyzeOutput>;
type Group = NonNullable<Analysis['groups']>[number];
type Insights = z.output<typeof insightsOutput>;
type Budget = z.output<typeof budgetOutput>;
type Cards = z.output<typeof cardsOutput>;

/** What the insights can be asked about. The first one is the default. */
export const ABOUT = ['summary', 'savings', 'forecast', 'daily_limit', 'payments', 'unusual'] as const;

const MAX_LINES = 31;
const DIMENSIONS = ['day', 'week', 'month', 'weekday', 'category', 'merchant', 'source', 'paidWith'] as const;

/** Undefined for a tool whose results only the model can word. */
export function writeAnswer(tool: string, result: unknown, context: AnswerContext): string | undefined {
  switch (tool) {
    case 'find_transactions':
      return found(result as Found, context);
    case 'analyze_transactions':
      return analysis(result as Analysis, context);
    case 'get_insights':
      return insights(result as Insights, context);
    case 'get_budget':
      return budget(result as Budget, context);
    case 'get_credit_cards':
      return cards(result as Cards, context);
    default:
      return undefined;
  }
}

const sentences = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');
const lines = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join('\n');
const percent = (value: number) => `${Math.abs(value)}%`;

const NOUNS: Record<Language, Record<string, [one: string, many: string]>> = {
  en: { expense: ['expense', 'expenses'], income: ['income transaction', 'income transactions'], card_payment: ['card payment', 'card payments'], any: ['transaction', 'transactions'] },
  es: { expense: ['gasto', 'gastos'], income: ['ingreso', 'ingresos'], card_payment: ['pago de tarjeta', 'pagos de tarjeta'], any: ['transacción', 'transacciones'] },
};
function counted(count: number, type: string, language: Language): string {
  const [one, many] = NOUNS[language][type] ?? NOUNS[language].any;
  return `${count} ${count === 1 ? one : many}`;
}

/** What is true of both transaction tools: the days, the filters and what is left aside. */
function about({ basis, cardPaymentCount, notComparedCount }: Found | Analysis, { language, today }: AnswerContext) {
  const isEn = language === 'en';
  const when = periodPhrase(basis.period, today, language);
  const which = filtersText(basis.filters, basis.currency, language);
  const nouns = NOUNS[language][basis.type] ?? NOUNS[language].any;
  const cardPayments = cardPaymentCount && counted(cardPaymentCount, 'card_payment', language);
  return {
    isEn,
    when,
    which,
    amount: (value: number) => money(value, basis.currency),
    count: (value: number) => counted(value, basis.type, language),
    nothing: isEn ? `There are no ${nouns[1]} ${when}${which}.` : `No hay ${nouns[1]} ${when}${which}.`,
    cardPayments: cardPayments ? (isEn ? `Apart from that, ${cardPayments}.` : `Aparte, ${cardPayments}.`) : undefined,
    notCompared:
      notComparedCount && (isEn ? `${notComparedCount} in other currencies were not compared.` : `Sin comparar, por estar en otras monedas: ${notComparedCount}.`),
  } as const;
}

function found(result: Found, context: AnswerContext): string {
  const { isEn, when, which, amount, count, nothing, cardPayments, notCompared } = about(result, context);
  const { transactions = [], transactionCount, totals, sort = '-date', position, otherCurrencies } = result;
  const apart = notCompared || undefined;
  if (result.noData) return sentences(nothing, cardPayments, apart);

  const isMixed = !['expense', 'income', 'card_payment'].includes(result.basis.type);
  const row = (transaction: (typeof transactions)[number]) =>
    [
      `**${plain(transaction.merchant)}**`,
      money(transaction.amount, transaction.currency ?? result.basis.currency),
      [dayText(transaction.date, context.language, 'short'), transaction.time].filter(Boolean).join(', '),
      groupName('category', transaction.category, context.language),
      isMixed && transaction.type === 'income' && NOUNS[context.language].income[0],
      transaction.note && plain(transaction.note),
    ]
      .filter(Boolean)
      .join(' · ');

  const isByDate = sort.endsWith('date');
  const isOneDay = new Set(transactions.map(({ date }) => date)).size === 1;
  const order =
    result.orderIsExact === false && isByDate && (position !== undefined || isOneDay || transactions.length < transactionCount)
      ? isEn
        ? 'The order within a day is approximate: not every transaction has its time.'
        : 'El orden dentro de un día es aproximado: no todas las transacciones tienen su hora.'
      : undefined;

  if (position !== undefined) {
    if (transactions.length === 0) {
      const all = count(transactionCount);
      return sentences(isEn ? `There ${transactionCount === 1 ? 'is' : 'are'} only ${all} ${when}${which}.` : `Solo hay ${all} ${when}${which}.`, cardPayments);
    }
    const from = {
      date: ['from the earliest', 'desde la primera'],
      '-date': ['from the latest', 'desde la última'],
      amount: ['from the smallest', 'desde la menor'],
      '-amount': ['from the largest', 'desde la mayor'],
    }[sort][isEn ? 0 : 1];
    const place = isEn ? `Number ${position} of ${count(transactionCount)} ${when}${which}, ${from}:` : `Número ${position} de ${count(transactionCount)} ${when}${which}, ${from}:`;
    return lines(place, row(transactions[0]), sentences(order, cardPayments, apart));
  }

  if (transactions.length === 1 && transactionCount > 1) {
    const which1 = {
      date: ['The earliest', 'Lo primero'],
      '-date': ['The latest', 'Lo más reciente'],
      amount: ['The smallest', 'Lo menor'],
      '-amount': ['The largest', 'Lo mayor'],
    }[sort][isEn ? 0 : 1];
    return lines(`${which1} ${isEn ? 'of' : 'de'} ${count(transactionCount)} ${when}${which}:`, row(transactions[0]), sentences(order, apart));
  }

  const { income, expenses, cardPayments: paid } = totals ?? {};
  const sums = [
    expenses !== undefined && `${isEn ? 'spent' : 'gastado'} **${amount(expenses)}**`,
    income !== undefined && `${isEn ? 'received' : 'recibido'} **${amount(income)}**`,
    paid !== undefined && `${isEn ? 'paid' : 'pagado'} **${amount(paid)}**`,
  ].filter(Boolean);
  const others = otherCurrencies?.flatMap(({ currency, ...rest }) => Object.values(rest).filter((value) => value !== undefined).map((value) => money(value, currency)));
  const isPart = transactions.length < transactionCount;
  const shownOrder = {
    date: ['The earliest', 'Lo primero'],
    '-date': ['The latest', 'Lo más reciente'],
    amount: ['The smallest', 'Lo menor'],
    '-amount': ['The largest', 'Lo mayor'],
  }[sort][isEn ? 0 : 1];
  return lines(
    sentences(
      `${capital(when)}: ${count(transactionCount)}${which}${sums.length > 0 ? `; ${sums.join(', ')}` : ''}.`,
      others?.length ? (isEn ? `In other currencies: ${others.join(', ')}.` : `En otras monedas: ${others.join(', ')}.`) : undefined,
      cardPayments,
      apart,
      isPart && `${shownOrder}:`,
    ),
    ...transactions.map((transaction) => `- ${row(transaction)}`),
    order,
  );
}

function analysis(result: Analysis, context: AnswerContext): string {
  const { isEn, when, which, amount, count, nothing, cardPayments, notCompared } = about(result, context);
  const { basis, total, groups, measure = 'sum', order, comparedWith, leftOut, otherCurrencies } = result;
  const isCount = measure === 'count';
  const others = otherCurrencies?.flatMap(({ currency, [measure]: value }) => (typeof value === 'number' && !isCount ? [money(value, currency)] : []));
  const aside = sentences(
    others?.length ? (isEn ? `Of those, in other currencies and not added: ${others.join(', ')}.` : `De ellos, en otras monedas y sin sumar: ${others.join(', ')}.`) : undefined,
    isCount ? cardPayments : undefined,
    notCompared || undefined,
  );
  if (result.noData || !total) return sentences(nothing, aside);

  const figure = (value: number) => (isCount ? String(value) : amount(value));
  const start = capital(when);
  const howMany = total.count ?? 0;
  // Nothing bought is 0. Something bought in another currency is not.
  const value = total[measure] ?? (measure === 'sum' && howMany === 0 ? 0 : null);
  const verb = { expense: ['you spent', 'gastaste'], income: ['you received', 'recibiste'], card_payment: ['you paid to your cards', 'pagaste a tus tarjetas'] }[basis.type]?.[isEn ? 0 : 1];

  const lead = (): string => {
    if (isCount) return isEn ? `${start} you had **${count(howMany)}**${which}.` : `${start} tuviste **${count(howMany)}**${which}.`;
    if (value === null) return isEn ? `${start}: ${count(howMany)}${which}, none in ${basis.currency}.` : `${start}: ${count(howMany)}${which}, sin importes en ${basis.currency}.`;
    const figureText = `**${amount(value)}**`;
    if (measure === 'sum') return `${start} ${verb ?? (isEn ? 'the total is' : 'el total es')} ${figureText} ${isEn ? 'in' : 'en'} ${count(howMany)}${which}.`;
    const name = { average: ['the average', 'el promedio'], min: ['the lowest', 'lo mínimo'], max: ['the highest', 'lo máximo'] }[measure][isEn ? 0 : 1];
    return `${start}, ${name} ${isEn ? 'of' : 'de'} ${count(howMany)}${which} ${isEn ? 'is' : 'es'} ${figureText}.`;
  };
  const extra = (['average', 'min', 'max', 'sum'] as const).flatMap((name) => {
    const other = total[name];
    if (name === measure || typeof other !== 'number' || howMany < 2) return [];
    const label = { average: ['average', 'promedio'], min: ['lowest', 'mínimo'], max: ['highest', 'máximo'], sum: ['total', 'total'] }[name][isEn ? 0 : 1];
    return [`${label} ${amount(other)}`];
  });
  const rate = (
    [
      [total.averagePerDay, 'a day', 'al día'],
      [total.averagePerWeek, 'a week', 'a la semana'],
      [total.averagePerMonth, 'a month', 'al mes'],
    ] as const
  ).flatMap(([each, en, es]) => (each === undefined ? [] : [isEn ? `That is **${figure(each)} ${en}** on average.` : `Son **${figure(each)} ${es}** en promedio.`]));

  const summary = sentences(
    lead(),
    extra.length > 0 && `${capital(extra.join(', '))}.`,
    ...rate,
    comparedWith !== undefined && compared(total, periodPhrase(comparedWith, context.today, context.language), figure, context.language),
    aside,
  );
  if (!groups) return summary;

  const nameOf = (group: Group) =>
    capital(DIMENSIONS.flatMap((dimension) => (group[dimension] === undefined ? [] : [groupName(dimension, group[dimension], context.language)])).join(' · '));
  const line = (group: Group) => {
    const own = group[measure] ?? (measure === 'sum' && !group.count ? 0 : null);
    const change = group.change;
    return [
      own === null ? (isEn ? 'in another currency' : 'en otra moneda') : figure(own),
      !isCount && group.count !== undefined && count(group.count),
      own !== null && group.sharePct !== undefined && (isCount || measure === 'sum') && percent(group.sharePct),
      comparedWith !== undefined && typeof group.before === 'number' && `${isEn ? 'before' : 'antes'} ${figure(group.before)}`,
      typeof change === 'number' && change !== 0 && moreOrLess(change, figure, context.language),
      ...(['averagePerDay', 'averagePerWeek', 'averagePerMonth'] as const).flatMap((each, index) =>
        group[each] === undefined ? [] : [`${figure(group[each])} ${(isEn ? ['a day', 'a week', 'a month'] : ['al día', 'a la semana', 'al mes'])[index]}`],
      ),
      ...(['average', 'min', 'max', 'sum'] as const).flatMap((name) => {
        const other = group[name];
        const label = { average: ['average', 'promedio'], min: ['lowest', 'mínimo'], max: ['highest', 'máximo'], sum: ['total', 'total'] }[name][isEn ? 0 : 1];
        return name === measure || typeof other !== 'number' ? [] : [`${label} ${amount(other)}`];
      }),
    ]
      .filter(Boolean)
      .join(', ');
  };
  const shown = groups.slice(0, MAX_LINES);
  const rest = (leftOut ?? 0) + groups.length - shown.length;
  if (shown.length === 0) return lines(summary, isEn ? 'No group meets those conditions.' : 'Ningún grupo cumple esas condiciones.');
  if (shown.length === 1 && order && rest > 0) {
    const name = { highest: ['The highest', 'En primer lugar'], lowest: ['The lowest', 'En último lugar'], increase: ['The one that grew most', 'Lo que más subió'], decrease: ['The one that fell most', 'Lo que más bajó'] }[order][isEn ? 0 : 1];
    return lines(`${name}: **${nameOf(shown[0])}**, ${line(shown[0])}.`, summary);
  }
  // Dates go in their order, so the highest is not the first.
  const top = !order && shown.length > 1 && rest === 0 ? shown.reduce((best, group) => ((group[measure] ?? -1) > (best[measure] ?? -1) ? group : best)) : undefined;
  return lines(
    summary,
    ...shown.map((group) => `- **${nameOf(group)}**: ${line(group)}`),
    rest > 0 && (isEn ? `And ${rest} more.` : `Y ${rest} más.`),
    top && `${isEn ? 'The highest' : 'Lo más alto'}: ${nameOf(top)}.`,
  );
}

function moreOrLess(change: number, figure: (value: number) => string, language: Language): string {
  const word = language === 'en' ? (change > 0 ? 'more' : 'less') : change > 0 ? 'más' : 'menos';
  return `${figure(Math.abs(change))} ${word}`;
}

function compared(
  { before, change, changePct }: { before?: number | null; change?: number | null; changePct?: number | null },
  when: string,
  figure: (value: number) => string,
  language: Language,
): string {
  const isEn = language === 'en';
  if (typeof before !== 'number' || typeof change !== 'number') return isEn ? `There is nothing to compare with ${when}.` : `No hay con qué comparar ${when}.`;
  const was = `${capital(when)}: ${figure(before)}.`;
  if (change === 0) return `${was} ${isEn ? 'It is the same.' : 'Es lo mismo.'}`;
  const share = typeof changePct === 'number' ? ` (${percent(changePct)})` : '';
  return `${was} ${isEn ? 'Now it is' : 'Ahora es'} **${moreOrLess(change, figure, language)}**${share}.`;
}

function insights(result: Insights, { language, today, currency, about: topic }: AnswerContext): string {
  const isEn = language === 'en';
  const when = periodPhrase(result.period, today, language);
  const amount = (value: number) => money(value, currency);
  if (result.noData) return isEn ? `There are no transactions ${when}.` : `No hay transacciones ${when}.`;
  const { income = 0, expenses = 0, net = 0, savingsRatePct, before, categories = [], budget: limit, forecast, monthlyPayments = [], upcoming = [], otherCurrencies } = result;
  const onlyThisMonth = isEn ? 'I can only work that out for the current month, and with enough data.' : 'Solo puedo calcularlo para el mes actual y con datos suficientes.';

  const flow = `${capital(when)} ${isEn ? `you received ${amount(income)} and spent **${amount(expenses)}**` : `recibiste ${amount(income)} y gastaste **${amount(expenses)}**`}.`;
  const rate = savingsRatePct !== undefined && savingsRatePct > 0 ? (isEn ? `, ${percent(savingsRatePct)} of your income` : `, el ${percent(savingsRatePct)} de tus ingresos`) : '';
  const left =
    net >= 0
      ? `${isEn ? 'You have saved' : 'Has ahorrado'} **${amount(net)}**${rate}.`
      : isEn
        ? `You spent **${amount(-net)}** more than you received.`
        : `Gastaste **${amount(-net)}** más de lo que recibiste.`;

  switch (topic ?? 'summary') {
    case 'savings':
      return sentences(left, flow);
    case 'forecast': {
      const end = forecast?.spentByMonthEnd;
      if (typeof end !== 'number') return onlyThisMonth;
      return sentences(
        isEn ? `At this pace you will have spent about **${amount(end)}** by the end of the month.` : `A este ritmo habrás gastado unos **${amount(end)}** al final del mes.`,
        isEn ? `So far: ${amount(expenses)}.` : `Hasta ahora: ${amount(expenses)}.`,
      );
    }
    case 'daily_limit': {
      const each = forecast?.safeToSpendPerDay;
      if (typeof each !== 'number') return onlyThisMonth;
      if (each <= 0) return isEn ? 'There is nothing left to spend this month without going over.' : 'Este mes ya no queda nada por gastar sin pasarte.';
      return isEn ? `You can spend about **${amount(each)} a day** until the end of the month.` : `Puedes gastar unos **${amount(each)} al día** hasta el final del mes.`;
    }
    case 'payments': {
      const monthly = monthlyPayments.map((payment) => `- **${plain(payment.merchant)}**: ${amount(payment.amount)}`);
      const next = upcoming.map(
        (payment) => `- **${plain(payment.label)}**: ${amount(payment.amount)}, ${payment.dueDate ? dayText(payment.dueDate, language) : isEn ? 'its usual day has passed' : 'ya pasó su día habitual'}`,
      );
      if (monthly.length + next.length === 0) return isEn ? 'I found no monthly or upcoming payments.' : 'No encontré pagos mensuales ni próximos.';
      return lines(
        monthly.length > 0 && (isEn ? 'You pay every month:' : 'Pagas cada mes:'),
        ...monthly,
        next.length > 0 && (isEn ? 'Still to come this month:' : 'Pendiente este mes:'),
        ...next,
      );
    }
    case 'unusual': {
      const unusual = categories.filter(({ isUnusual }) => isUnusual);
      if (unusual.length === 0) return isEn ? `No category is unusual ${when}.` : `Ninguna categoría se sale de lo normal ${when}.`;
      return lines(
        isEn ? `Higher than usual ${when}:` : `Más alto de lo normal ${when}:`,
        ...unusual.map(({ category, spent, before: was }) => `- **${groupName('category', category, language)}**: ${amount(spent)}${typeof was === 'number' ? `, ${isEn ? 'before' : 'antes'} ${amount(was)}` : ''}`),
      );
    }
    default: {
      const change = before?.expensesChangePct;
      const word = change !== undefined && (isEn ? (change > 0 ? 'more' : 'less') : change > 0 ? 'más' : 'menos');
      return lines(
        sentences(
          flow,
          left,
          before &&
            `${capital(periodPhrase(before.period, today, language))} ${isEn ? 'you spent' : 'gastaste'} ${amount(before.expenses)}${
              change ? (isEn ? `: now ${percent(change)} ${word as string}` : `: ahora ${percent(change)} ${word as string}`) : ''
            }.`,
          typeof limit?.usedPct === 'number' &&
            (isEn ? `That is ${percent(limit.usedPct)} of your budget of ${amount(limit.limit)}.` : `Es el ${percent(limit.usedPct)} de tu presupuesto de ${amount(limit.limit)}.`),
          otherCurrencies &&
            `${isEn ? 'In other currencies, spent' : 'En otras monedas, gastado'}: ${otherCurrencies.map((other) => money(other.expenses, other.currency)).join(', ')}.`,
        ),
        categories.length > 0 && (isEn ? 'Where it went:' : 'En qué se fue:'),
        ...categories.slice(0, 5).map(({ category, spent }) => `- **${groupName('category', category, language)}**: ${amount(spent)}`),
      );
    }
  }
}

function budget({ monthlyLimit, spentThisMonth, remaining, balanceBasis, cardCosts }: Budget, { language, currency }: AnswerContext): string {
  const isEn = language === 'en';
  const amount = (value: number) => money(value, currency);
  const spent = `**${amount(spentThisMonth ?? 0)}**`;
  if (typeof monthlyLimit !== 'number') return isEn ? `You have no budget for this month. You have spent ${spent}.` : `No tienes presupuesto para este mes. Llevas gastado ${spent}.`;
  const fromIncome = balanceBasis === 'income' ? (isEn ? ', counting what you received this month' : ', contando lo que recibiste este mes') : '';
  return sentences(
    isEn ? `You have spent ${spent} of your budget of ${amount(monthlyLimit)} this month.` : `Llevas gastado ${spent} de tu presupuesto de ${amount(monthlyLimit)} este mes.`,
    !!cardCosts && (isEn ? `Your cards add ${amount(cardCosts)} of interest and charges.` : `Tus tarjetas suman ${amount(cardCosts)} de intereses y cargos.`),
    typeof remaining === 'number' &&
      (remaining >= 0
        ? `${isEn ? 'You have left' : 'Te quedan'} **${amount(remaining)}**${fromIncome}.`
        : `${isEn ? 'You are over by' : 'Te has pasado por'} **${amount(-remaining)}**${fromIncome}.`),
  );
}

function cards({ cards: list }: Cards, { language, currency }: AnswerContext): string {
  const isEn = language === 'en';
  const amount = (value: number) => money(value, currency);
  if (!list?.length) return isEn ? 'You have no credit cards here.' : 'No tienes tarjetas de crédito aquí.';
  return list
    .map(({ name, owed, limit, available, dueDate, payToAvoidInterest, minimumPayment, isOverdue }) => {
      const by = dueDate ? ` ${isEn ? 'by' : 'a más tardar el'} ${dayText(dueDate, language)}` : '';
      return sentences(
        isEn
          ? `**${plain(name)}**: you owe **${amount(owed)}** of a limit of ${amount(limit)}, and have ${amount(available)} available.`
          : `**${plain(name)}**: debes **${amount(owed)}** de un límite de ${amount(limit)}, y te quedan ${amount(available)} disponibles.`,
        payToAvoidInterest > 0
          ? isEn
            ? `Pay ${amount(payToAvoidInterest)}${by} to avoid interest; the minimum is ${amount(minimumPayment)}.`
            : `Paga ${amount(payToAvoidInterest)}${by} para no pagar intereses; el mínimo es ${amount(minimumPayment)}.`
          : isEn
            ? 'Nothing is due on its last statement.'
            : 'No hay nada pendiente de su último corte.',
        isOverdue && (isEn ? 'The payment is overdue.' : 'El pago está vencido.'),
      );
    })
    .join('\n');
}
