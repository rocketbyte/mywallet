import { z } from 'zod';
import {
  DIMENSIONS,
  MAX_GROUPS,
  type Dimension,
  type Grouping,
  type Measure,
  type Measures,
  type TransactionFilter,
  type TransactionGroup,
  type TransactionQueries,
  type Wallet,
} from '../../queries/transaction-queries';
import { ToolInputError, defineTool, type Tool } from './define-tool';
import { basisOf, basisSchema, filterFields, orNothing, periodText, todayIn } from './filters';
import { lengthIn, previousPeriod, yearBefore, type Period } from './periods';

const DEFAULT_GROUPS = 20;
const MAX_SHOWN = 50;
const MEASURES = ['sum', 'count', 'average', 'min', 'max'] as const;
const ORDERS = ['highest', 'lowest', 'increase', 'decrease'] as const;
type Order = (typeof ORDERS)[number];
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const measures = {
  sum: z.number().nullish(),
  count: z.number().optional(),
  average: z.number().nullish(),
  min: z.number().nullish(),
  max: z.number().nullish(),
};
const groupKeys = Object.fromEntries(DIMENSIONS.map((name) => [name, z.string().optional()])) as Record<Dimension, z.ZodOptional<z.ZodString>>;
const compared = { before: z.number().nullish(), change: z.number().nullish(), changePct: z.number().nullish() };
const averagePerUnit = { averagePerDay: z.number().optional(), averagePerWeek: z.number().optional(), averagePerMonth: z.number().optional() };

export const analyzeOutput = z.strictObject({
  basis: basisSchema,
  noData: z.literal(true).optional(),
  /** The first one asked for: groups are ordered and periods compared by it. */
  measure: z.enum(MEASURES).optional(),
  order: z.enum(ORDERS).optional(),
  total: z.strictObject({ ...measures, ...averagePerUnit, ...compared }).optional(),
  comparedWith: z.string().optional(),
  groups: z
    .array(z.strictObject({ ...groupKeys, ...measures, ...averagePerUnit, ...compared, sharePct: z.number().optional() }))
    .optional(),
  leftOut: z.number().optional(),
  cardPaymentCount: z.number().optional(),
  notComparedCount: z.number().optional(),
  otherCurrencies: z.array(z.strictObject({ currency: z.string(), ...measures })).optional(),
});

export const analyzeTransactions = (queries: TransactionQueries): Tool =>
  defineTool({
    name: 'analyze_transactions',
    description: 'Totals, counts, averages, rankings, trends and comparisons. Of expenses unless type is given',
    input: z.strictObject({
      ...filterFields,
      measures: z.array(z.enum(MEASURES)).min(1).optional(),
      groupBy: z.array(z.enum(DIMENSIONS)).max(2).optional(),
      averagePer: z.enum(['day', 'week', 'month']).optional(),
      compareTo: z.enum(['previous_period', 'previous_year']).describe('For "more than last month?": the same days before').optional(),
      /** Of the first measure. Without it, dates go in their order and the rest from the highest. */
      order: z.enum(ORDERS).optional(),
      minCount: z.number().int().min(1).optional(),
      minTotal: z.number().min(0).optional(),
      limit: z.number().int().min(1).optional(),
    }),
    output: analyzeOutput,
    async run({ wallet }, input) {
      const { measures: asked, groupBy = [], averagePer, compareTo, order: askedOrder, minCount, minTotal, limit = DEFAULT_GROUPS, ...given } = input;
      // A count can take both. An amount cannot, so it is of expenses unless the type is given.
      const isCount = asked?.every((measure) => measure === 'count') && minTotal === undefined;
      const filter: TransactionFilter = { ...given, type: given.type ?? (isCount ? undefined : 'expense') };
      const shownMeasures: readonly Measure[] = asked ?? ['sum', 'count'];
      const main = shownMeasures[0];
      // With its average, so that nobody divides.
      const totalMeasures = isCount ? shownMeasures : [...new Set<Measure>([...shownMeasures, 'sum', 'count', 'average'])];

      const isByDate = groupBy.some((dimension) => dimension === 'day' || dimension === 'week' || dimension === 'month');
      const order = askedOrder ?? (isByDate || groupBy.includes('weekday') ? undefined : 'highest');
      const isByChange = order === 'increase' || order === 'decrease';
      if (isByChange && !compareTo) throw new ToolInputError(`order ${order} needs compareTo`);
      if (compareTo && isByDate) throw new ToolInputError('compareTo cannot be used with groupBy day, week or month');

      const period = averagePer || compareTo ? await periodOf(queries, wallet, filter) : undefined;
      const earlier = period && compareTo && (compareTo === 'previous_year' ? yearBefore(period) : previousPeriod(period));
      if (earlier) Object.assign(filter, period);

      const keepsAll: Grouping = { groupBy, sort: 'group', limit: MAX_GROUPS };
      const sort = !order ? 'group' : order === 'lowest' ? main : (`-${main}` as const);
      const grouping: Grouping = earlier ? keepsAll : { groupBy, sort, limit: Math.min(limit, MAX_SHOWN), minCount, minTotal };
      const [now, before] = await Promise.all([
        queries.summarize(wallet, filter, grouping),
        earlier && queries.summarize(wallet, { ...filter, ...earlier }, keepsAll),
      ]);

      const basis = basisOf(wallet, filter);
      const aside = {
        cardPaymentCount: orNothing(now.cardPayments),
        notComparedCount: orNothing(now.notCompared),
        otherCurrencies: orNothing(now.otherCurrencies.map(({ currency, ...rest }) => ({ currency, ...pick(rest, shownMeasures) }))),
      };
      if (now.total.count === 0 && !before?.total.count) return { basis, noData: true as const, ...aside };

      const perUnit = (figures: Measures) => {
        if (!averagePer || !period) return {};
        const value = main === 'count' ? figures.count : (figures.sum ?? 0);
        return { [`averagePer${averagePer[0].toUpperCase()}${averagePer.slice(1)}`]: cents(value / lengthIn(averagePer, period)) };
      };
      const total = {
        ...pick(now.total, totalMeasures),
        ...perUnit(now.total),
        ...(before && comparison(now.total, before.total, main)),
      };

      const groups = (before ? joined(now.groups, before.groups) : now.groups.map((group) => ({ now: group, before: undefined })))
        .filter(({ now: group }) => !before || (group.count >= (minCount ?? 0) && (minTotal === undefined || (group.sum ?? 0) >= minTotal)))
        .map(({ now: group, before: old }) => ({
          ...group.keys,
          ...(group.keys.weekday && { weekday: WEEKDAYS[Number(group.keys.weekday) - 1] }),
          ...pick(group, shownMeasures),
          // Of one month, an average for each month would be the same figure divided again.
          ...(!isByDate && !groupBy.includes('weekday') && perUnit(group)),
          ...share(group, now.total),
          ...(before && comparison(group, old ?? NOTHING, main)),
        }));
      if (before && order) groups.sort(inOrder(order, main));
      const shown = groups.slice(0, Math.min(limit, MAX_SHOWN));
      const groupCount = before ? groups.length : now.groupCount;
      return {
        basis,
        measure: main,
        order: groupBy.length > 0 ? order : undefined,
        total,
        ...(earlier && { comparedWith: periodText(earlier.startDate, earlier.endDate) }),
        groups: groupBy.length > 0 ? shown : undefined,
        leftOut: orNothing(groupCount - shown.length),
        ...aside,
      };
    },
  });

const NOTHING: Measures = { count: 0, sum: null, average: null, min: null, max: null };

const cents = (value: number) => Math.round(value * 100) / 100;
const percent = (part: number, whole: number) => Math.round((part / whole) * 1_000) / 10;

/** The days the question is about: none to come, and from the first transaction when it gives no start. */
async function periodOf(queries: TransactionQueries, wallet: Wallet, filter: TransactionFilter): Promise<Period> {
  const today = todayIn(wallet);
  const endDate = filter.endDate && filter.endDate < today ? filter.endDate : today;
  let { startDate } = filter;
  if (!startDate) {
    const { rows } = await queries.find(wallet, filter, { sort: 'date', offset: 0, limit: 1 });
    startDate = rows[0]?.day ?? endDate;
  }
  if (startDate > endDate) throw new ToolInputError(`Today is ${today}: those days have not come yet`);
  return { startDate, endDate };
}

function pick(figures: Measures, names: readonly Measure[]): Partial<Measures> {
  return Object.fromEntries(names.map((name) => [name, figures[name]]));
}

/** No transactions is a total of 0, but it is not an average, a lowest or a highest of 0. */
function valueOf(figures: Measures, measure: Measure): number | null {
  return figures[measure] ?? (measure === 'sum' ? 0 : null);
}

function comparison(now: Measures, before: Measures, measure: Measure) {
  const [value, old] = [valueOf(now, measure), valueOf(before, measure)];
  const change = value === null || old === null ? null : cents(value - old);
  return { before: old, change, changePct: change === null || !old ? null : percent(change, old) };
}

function share(group: Measures, total: Measures): { sharePct?: number } {
  if (total.sum) return { sharePct: percent(group.sum ?? 0, total.sum) };
  return total.sum === null && total.count > 0 ? { sharePct: percent(group.count, total.count) } : {};
}

/** Every group of either period: what the user stopped paying for is part of the answer. */
function joined(now: TransactionGroup[], before: TransactionGroup[]) {
  const id = ({ keys }: TransactionGroup) => JSON.stringify(keys);
  const old = new Map(before.map((group) => [id(group), group]));
  const current = new Set(now.map(id));
  return [
    ...now.map((group) => ({ now: group, before: old.get(id(group)) })),
    ...before.filter((group) => !current.has(id(group))).map((group) => ({ now: { ...NOTHING, keys: group.keys }, before: group })),
  ];
}

/** Unknown figures go last in every order. Equal ones keep the order of their names. */
function inOrder(order: Order, main: Measure) {
  const isByChange = order === 'increase' || order === 'decrease';
  const isDescending = order === 'highest' || order === 'increase';
  const figure = (group: Partial<Measures> & { change?: number | null }) =>
    (isByChange ? group.change : group[main]) ?? (!isByChange && main === 'sum' ? 0 : null);
  return (a: Parameters<typeof figure>[0], b: Parameters<typeof figure>[0]) => {
    const [x, y] = [figure(a), figure(b)];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return isDescending ? y - x : x - y;
  };
}
