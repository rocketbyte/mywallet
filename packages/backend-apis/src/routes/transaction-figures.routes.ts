import { Router } from 'express';
import { route } from '../http/route';
import { DayRangeQuery } from '../types/transaction.types';
import { TransactionController } from '../controllers/transaction.controller';

const router = Router();
const controller = new TransactionController();

/**
 * @openapi
 * /transactions/balance:
 *   get:
 *     summary: Get totals (credits, debits, balance) for a date range
 *     description: |
 *       Returns the sum of credit transactions, sum of debit transactions,
 *       and the net balance (credits − debits) over the optional date
 *       range. With no dates supplied, aggregates across all transactions.
 *       Card payments (`cardRole: payment`) are left out.
 *     tags: [Transactions]
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema: { type: string, format: date }
 *         description: Inclusive lower bound (ISO YYYY-MM-DD).
 *       - in: query
 *         name: endDate
 *         schema: { type: string, format: date }
 *         description: Inclusive upper bound (ISO YYYY-MM-DD).
 *     responses:
 *       200:
 *         description: Balance summary.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 credits: { type: number, example: 4250.00 }
 *                 debits:  { type: number, example: 1875.42 }
 *                 balance: { type: number, example: 2374.58 }
 *                 count:   { type: integer, example: 37 }
 *                 byCategory:
 *                   type: array
 *                   description: Debit totals grouped by category (sorted desc); sums to `debits`.
 *                   items:
 *                     type: object
 *                     properties:
 *                       category: { type: string, example: food }
 *                       spent:    { type: number, example: 612.80 }
 *                 variableExpenses: { type: number, example: 600.00, description: Sum of in-range debit transactions NOT flagged isFixedExpense (variable/discretionary spend); 0 when none. }
 *                 startDate: { type: string, format: date, nullable: true }
 *                 endDate:   { type: string, format: date, nullable: true }
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/balance',
  { access: 'user', query: DayRangeQuery },
  controller.getBalance.bind(controller),
);

/**
 * @openapi
 * /transactions/categories:
 *   get:
 *     summary: List supported transaction categories
 *     description: |
 *       Returns the canonical, backend-owned category taxonomy. The `key`s are
 *       the stored contract values and the only category values the create and
 *       update endpoints accept; `label`s are display-ready names. The list is
 *       returned in a stable display order.
 *     tags: [Transactions]
 *     responses:
 *       200:
 *         description: Supported categories.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 categories:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       key:   { type: string, example: food }
 *                       label: { type: string, example: 'Food & Dining' }
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(router, 'get', '/categories', { access: 'user' }, controller.getCategories.bind(controller));

/**
 * @openapi
 * /transactions/fixed-expenses:
 *   get:
 *     summary: Recurring fixed-expense summary
 *     description: |
 *       Returns the user's currently-active recurring fixed-expense total as
 *       `{ total }`. The total is the sum over distinct fixed-expense signatures
 *       (category + amount + merchant) of `isFixedExpense` debit transactions
 *       across the previous and current calendar month, each counted once
 *       (an expense recurring in both months is not double-counted). This is a rolling view of committed costs, not tied to a
 *       date range.
 *     tags: [Transactions]
 *     responses:
 *       200:
 *         description: Fixed-expense summary.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 total: { type: number, example: 1260.00 }
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/fixed-expenses',
  { access: 'user' },
  controller.getFixedExpensesSummary.bind(controller),
);

/**
 * @openapi
 * /transactions/spending-pace:
 *   get:
 *     summary: Spending pace (projected spend + status) for the current month
 *     description: |
 *       Backend-computed spending pace: the variable (non-fixed) daily average,
 *       the projected month-end spend, the variable budget, and a status
 *       (`under` | `near` | `over` | `none`) that drives the dashboard's
 *       daily-average colour. Always measures the current calendar month;
 *       `startDate`/`endDate` are ignored.
 *     tags: [Transactions]
 *     responses:
 *       200:
 *         description: Spending pace.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 dailyAverage:         { type: number, example: 42.50 }
 *                 expectedDailyAverage: { type: number, example: 50.00 }
 *                 projectedExpenses:    { type: number, nullable: true, example: 1275.00, description: Every expense expected by the end of the month; null when it is too early to tell. }
 *                 variableBudget:       { type: number, example: 1500.00 }
 *                 variancePct:          { type: integer, nullable: true, example: 20, description: Signed % the daily average is over (+) / under (-) the expected; null when no budget. }
 *                 safeToSpendRemaining: { type: number, nullable: true, example: 31293.00, description: The budget's balance minus reservedForFixed; null without a budget or income. }
 *                 safeToSpendPerDay:    { type: number, nullable: true, example: 1304.00, description: safeToSpendRemaining ÷ days left (today included). }
 *                 reservedForFixed:     { type: number, example: 6760.00, description: Fixed costs still pending to pay this month; budget-independent; 0 when none. }
 *                 status:               { type: string, enum: [under, near, over, none] }
 *                 daysElapsed:          { type: integer, example: 7 }
 *                 daysInMonth:          { type: integer, example: 30 }
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/spending-pace',
  { access: 'user' },
  controller.getSpendingPace.bind(controller),
);

export default router;
