import { Router } from 'express';
import { route } from '../http/route';
import { InsightsQuery, MonthQuery } from '../types/insights.types';
import { InsightsController } from '../controllers/insights.controller';

const router = Router();
const controller = new InsightsController();

/**
 * @openapi
 * /insights/summary:
 *   get:
 *     summary: Everything about a period, computed from the stored transactions
 *     description: |
 *       Without dates it covers the current month to date; a period that includes today
 *       ends today. Days are in the tenant's timezone and amounts in its currency; other
 *       currencies are listed apart in `otherCurrencies`, never converted. Card payments
 *       count as neither income nor expense. A ratio that cannot be computed is null.
 *
 *       `comparison` covers the same days of the month before, or the same number of days
 *       just before the period. `budget` and `forecast` are null outside the current month.
 *       For a member of a wallet that hides its budget, `forecast` is null and `budget`
 *       has only `spent` and `budgetHidden: true`.
 *     tags: [Insights]
 *     parameters:
 *       - in: query
 *         name: startDate
 *         schema: { type: string, format: date }
 *         description: First day, included.
 *       - in: query
 *         name: endDate
 *         schema: { type: string, format: date }
 *         description: Last day, included. At most 366 days after the first.
 *     responses:
 *       200:
 *         description: The summary.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 period: { type: object, example: { startDate: '2026-12-01', endDate: '2026-12-27', timezone: America/Santo_Domingo, isCurrentMonth: true } }
 *                 currency: { type: string, example: DOP }
 *                 cashFlow: { type: object, example: { income: 40000, expenses: 30000, net: 10000, savingsRate: 25, fixed: 12000, variable: 18000, count: 42 } }
 *                 otherCurrencies: { type: array, items: { type: object, example: { currency: USD, income: 0, expenses: 100, count: 1 } } }
 *                 comparison: { type: object, example: { startDate: '2026-11-01', endDate: '2026-11-27', income: 40000, expenses: 25000, expensesChangePct: 20 } }
 *                 categories: { type: array, items: { type: object, example: { category: food, spent: 6000, sharePct: 20, previous: 5000, changePct: 20, isUnusual: false } } }
 *                 topMerchants: { type: array, items: { type: object, example: { merchant: Bravo, spent: 4000, count: 5 } } }
 *                 daily: { type: array, items: { type: object, example: { date: '2026-12-01', income: 0, expenses: 350 } } }
 *                 budget: { type: object, nullable: true, example: { total: 35000, spent: 30000, percentUsed: 85.7, balance: 10000, balanceBasis: income } }
 *                 forecast: { type: object, nullable: true, example: { projectedExpenses: 34500, safeToSpendPerDay: 1200, reservedForFixed: 4000, daysLeft: 5, status: near } }
 *                 recurring: { type: object, example: { monthlyTotal: 15, items: [{ merchant: Netflix, amount: 15, nextExpectedDate: '2027-01-05' }] } }
 *                 upcoming: { type: array, items: { type: object, example: { kind: card, label: Visa, amount: 8000, dueDate: '2027-01-03', cardId: 665f1c2e8b3e4a0012345678 } } }
 *                 cards: { type: object, example: { owed: 12000, limit: 100000, usePct: 12, dueThisMonth: 0, monthCosts: 0 } }
 *                 recent: { type: array, items: { $ref: '#/components/schemas/Transaction' } }
 *                 unreadAlerts: { type: integer, example: 2 }
 *                 needsReview: { type: integer, example: 0 }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
route(router, 'get', '/summary', { access: 'user', query: InsightsQuery }, controller.getSummary.bind(controller));

/**
 * @openapi
 * /insights/monthly-expenses:
 *   get:
 *     summary: What a month cost, with and without cards, and the interest of the cards
 *     description: |
 *       `expenses` is always `withoutCards.total + onCards.total` and equals the expenses of
 *       the summary. Payments to cards are in none of them; they are in `cardPayments`.
 *
 *       `cardInterest` has only what no transaction shows: `charged` is certain, and
 *       `ifUnpaid` is what the statements still to close this month would add if nothing
 *       more is paid. `charged` is null when it is not known, before the statement entered
 *       for every card; when that is so for some, `isPartial` is true.
 *     tags: [Insights]
 *     parameters:
 *       - in: query
 *         name: month
 *         schema: { type: string, example: 2026-12 }
 *         description: The current month in the tenant's timezone by default. A later one is a 400.
 *     responses:
 *       200:
 *         description: The month.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 month: { type: string, example: 2026-12 }
 *                 currency: { type: string, example: DOP }
 *                 timezone: { type: string, example: America/Santo_Domingo }
 *                 isCurrentMonth: { type: boolean }
 *                 expenses: { type: number, example: 96480.25 }
 *                 withoutCards: { type: object, example: { total: 65239.75, count: 42 } }
 *                 onCards: { type: object, example: { total: 31240.5, count: 23, bankCharges: 0 } }
 *                 cardInterest: { type: object, example: { charged: 420, ifUnpaid: 155, isPartial: false, items: [{ cardId: 665f1c2e8b3e4a0012345678, name: Visa, kind: ifUnpaid, amount: 155, closingDate: '2026-12-31', dueDate: '2026-12-30' }] } }
 *                 withInterest: { type: number, example: 97055.25 }
 *                 cardPayments: { type: object, example: { total: 15000, count: 1 } }
 *                 everyMonth: { type: object, example: { total: 42583, posted: 39733, toCome: 2850, items: [{ merchant: Edesur, category: bills, amount: 2850, day: 5, isPosted: false }] } }
 *                 trend: { type: array, items: { type: object, example: { month: 2026-07, withoutCards: 0, onCards: 0, charged: null } } }
 *                 otherCurrencies: { type: array, items: { type: object, example: { currency: USD, income: 0, expenses: 100, count: 1 } } }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
route(router, 'get', '/monthly-expenses', { access: 'user', query: MonthQuery }, controller.getMonthlyExpenses.bind(controller));

export default router;
