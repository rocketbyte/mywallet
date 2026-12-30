import { Router } from 'express';
import { route } from '../http/route';
import { IdParams } from '../http/schemas';
import {
  CreateTransactionSchema,
  TransactionListQuery,
  UpdateTransactionSchema,
} from '../types/transaction.types';
import { TransactionController } from '../controllers/transaction.controller';

const router = Router();
const controller = new TransactionController();

/**
 * @openapi
 * /transactions:
 *   get:
 *     summary: List transactions
 *     tags: [Transactions]
 *     parameters:
 *       - $ref: '#/components/parameters/UserId'
 *       - $ref: '#/components/parameters/LimitQuery'
 *       - $ref: '#/components/parameters/OffsetQuery'
 *       - in: query
 *         name: category
 *         description: One or several, repeated or separated by commas.
 *         schema: { type: string, example: "food,groceries" }
 *       - in: query
 *         name: type
 *         description: Without it, card payments are listed too.
 *         schema: { type: string, enum: [income, expense, card_payment] }
 *       - in: query
 *         name: minAmount
 *         schema: { type: number, minimum: 0 }
 *       - in: query
 *         name: maxAmount
 *         schema: { type: number, minimum: 0 }
 *       - in: query
 *         name: creditCardId
 *         schema: { type: string }
 *       - in: query
 *         name: paidWith
 *         description: |
 *           `card` for what was bought with a registered card, also one deleted since, and
 *           `other` for the rest. A payment to a card is in neither.
 *         schema: { type: string, enum: [card, other] }
 *       - in: query
 *         name: currency
 *         schema: { type: string, example: DOP }
 *       - in: query
 *         name: source
 *         schema: { type: string, enum: [email, sms, manual, chat, recurring] }
 *       - in: query
 *         name: needsReview
 *         description: Whether the extraction was uncertain and nobody has confirmed it.
 *         schema: { type: boolean }
 *       - in: query
 *         name: sort
 *         schema: { type: string, enum: [date, -date, amount, -amount], default: -date }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: startDate
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: endDate
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: isFixedExpense
 *         description: Restrict to rows whose fixed-expense flag equals this value.
 *         schema: { type: boolean }
 *       - in: query
 *         name: isRecurrent
 *         description: Restrict to rows whose recurrent flag equals this value.
 *         schema: { type: boolean }
 *     responses:
 *       200:
 *         description: |
 *           One page of `transactions`, its `pagination`, and `totals` over every match:
 *           `[{ currency, income, expenses, net, count }]`. A card payment is counted but
 *           adds to no amount.
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/',
  { access: 'user', query: TransactionListQuery },
  controller.getTransactions.bind(controller),
);

/**
 * @openapi
 * /transactions:
 *   post:
 *     summary: Create a transaction
 *     description: |
 *       Manually record a transaction (e.g. cash spending, or any entry not
 *       ingested from email). `category` must be one of the keys from
 *       `GET /transactions/categories`; `transactionType` ('credit' = income,
 *       'debit' = expense) sets the direction. `source` defaults to 'manual'
 *       when omitted. An unknown `category`, an invalid `transactionType`, or an
 *       unrecognized `source` is rejected with 400.
 *     tags: [Transactions]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [merchant, amount, category, transactionDate]
 *             properties:
 *               merchant: { type: string }
 *               amount: { type: number, description: Non-negative; direction comes from transactionType. }
 *               category: { type: string, example: food }
 *               transactionDate: { type: string, format: date-time }
 *               transactionType: { type: string, enum: [debit, credit] }
 *               currency: { type: string, example: USD, description: Defaults to the tenant's currency. }
 *               source: { type: string, enum: [email, sms, manual, chat], default: manual }
 *               account: { type: string }
 *               note: { type: string }
 *               creditCardId: { type: string, nullable: true, description: "One of the wallet's cards; any other id is a 400. Null removes the link and the payment mark." }
 *               cardRole: { type: string, nullable: true, enum: [purchase, payment], default: purchase, description: A payment settles the card's debt and counts as neither income nor expense. Needs a card. }
 *               isIncome: { type: boolean, deprecated: true, description: Legacy; prefer transactionType. }
 *     responses:
 *       201:
 *         description: Created transaction.
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'post',
  '/',
  { access: 'owner', body: CreateTransactionSchema },
  controller.createTransaction.bind(controller),
);

/**
 * @openapi
 * /transactions/{id}:
 *   get:
 *     summary: Get transaction by ID
 *     tags: [Transactions]
 *     parameters:
 *       - $ref: '#/components/parameters/UserId'
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Transaction record.
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/:id',
  { access: 'user', params: IdParams },
  controller.getTransactionById.bind(controller),
);

/**
 * @openapi
 * /transactions/{id}:
 *   patch:
 *     summary: Update a transaction
 *     description: |
 *       Partial update. `transactionType` ('credit' = income, 'debit' = expense)
 *       is honored directly; `category` must be one of the keys from
 *       `GET /transactions/categories`. An invalid `transactionType` or unknown
 *       `category` is rejected with 400. AI-only fields are read-only.
 *     tags: [Transactions]
 *     parameters:
 *       - $ref: '#/components/parameters/UserId'
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               merchant: { type: string }
 *               amount: { type: number }
 *               currency: { type: string }
 *               category: { type: string, example: subscriptions }
 *               subcategory: { type: string }
 *               transactionType: { type: string, enum: [debit, credit] }
 *               note: { type: string }
 *               transactionDate: { type: string, format: date-time }
 *               isFixedExpense: { type: boolean, description: Marks the transaction as a recurring fixed expense; the value is propagated to every transaction sharing the same category/amount/merchant. }
 *               needsReview: { type: boolean, enum: [false], description: Confirms an uncertain extraction as it is. Any other change confirms it too. }
 *               isRecurrent: { type: boolean, description: Marks the transaction recurrent; it is re-created each month by the recurring-transactions job. Set on the target row only. }
 *               creditCardId: { type: string, nullable: true, description: "One of the wallet's cards; any other id is a 400. Null removes the link and the payment mark." }
 *               cardRole: { type: string, nullable: true, enum: [purchase, payment], default: purchase, description: A payment settles the card's debt and counts as neither income nor expense. Needs a card. }
 *     responses:
 *       200:
 *         description: Updated transaction.
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'patch',
  '/:id',
  { access: 'owner', params: IdParams, body: UpdateTransactionSchema },
  controller.updateTransaction.bind(controller),
);

/**
 * @openapi
 * /transactions/{id}:
 *   delete:
 *     summary: Delete a transaction
 *     tags: [Transactions]
 *     parameters:
 *       - $ref: '#/components/parameters/UserId'
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Deleted.
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'delete',
  '/:id',
  { access: 'owner', params: IdParams },
  controller.deleteTransaction.bind(controller),
);

export default router;
