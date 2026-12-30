import { Router } from 'express';
import { route } from '../http/route';
import { IdParams } from '../http/schemas';
import {
  CreateCreditCardSchema,
  PaymentPreviewQuery,
  ProjectionQuery,
  UpdateCreditCardSchema,
} from '../types/credit-card.types';
import { CreditCardController, rejectSensitiveCardData } from '../controllers/credit-card.controller';

const router = Router();
const controller = new CreditCardController();

/**
 * @openapi
 * components:
 *   schemas:
 *     CardFee:
 *       type: object
 *       nullable: true
 *       description: "`rate` is a percent a year on the days it applies; `fixed` is an amount per cycle. Null or absent means no fee."
 *       properties:
 *         type:  { type: string, enum: [rate, fixed] }
 *         value: { type: number, example: 60 }
 *     CreditCardInput:
 *       type: object
 *       additionalProperties: false
 *       description: >
 *         Never send a full card number, verification code or PIN: unknown fields
 *         and long digit runs reject the request. Amounts are in the wallet's currency.
 *       required: [name, network, lastFour, creditLimit, annualInterestRate, statementDay, paymentDueDay]
 *       properties:
 *         name:               { type: string, maxLength: 60, example: Everyday card }
 *         network:            { type: string, enum: [visa, mastercard, amex, discover, diners, jcb, unionpay, other] }
 *         lastFour:           { type: string, example: '4242' }
 *         issuer:             { type: string, nullable: true, maxLength: 60 }
 *         cardholderName:     { type: string, nullable: true, maxLength: 60 }
 *         expiry:             { type: string, nullable: true, example: '2029-08' }
 *         color:              { type: string, nullable: true, example: '#6B46C1' }
 *         creditLimit:        { type: number, example: 100000 }
 *         annualInterestRate: { type: number, example: 60, description: Percent a year. }
 *         statementDay:       { type: integer, minimum: 1, maximum: 31, description: "The month's last day is used when the day does not exist." }
 *         paymentDueDay:      { type: integer, minimum: 1, maximum: 31 }
 *         minimumPaymentShare: { type: number, example: 0.0833, description: "Share of the current principal in the minimum payment. Defaults to 1/12." }
 *         lateFee:            { $ref: '#/components/schemas/CardFee' }
 *         overLimitFee:       { $ref: '#/components/schemas/CardFee' }
 *         statement:
 *           type: object
 *           description: The latest statement from the bank. Sending a newer one replaces the starting point. A new card needs this, `balance` or both.
 *           required: [closingDate, principal, interestAndFees]
 *           properties:
 *             closingDate:      { type: string, format: date, description: Must fall on the statement day and not be in the future. }
 *             principal:        { type: number, example: 50000, description: "Balance without interest and fees." }
 *             interestAndFees:  { type: number, example: 3000 }
 *             overduePrincipal: { type: number, default: 0, description: Principal left unpaid from earlier minimum payments. }
 *         balance:
 *           type: object
 *           description: >
 *             What the bank shows today, as exactly one of `owed` or `available`. The debt
 *             starts from it and nothing is recorded as spending. With the statement in
 *             force also known, later purchases are told apart; without it, everything but
 *             the recorded purchases counts as due.
 *           properties:
 *             owed:            { type: number, example: 27500, description: Negative when the user has money in their favour. }
 *             available:       { type: number, example: 22500, description: Negative when the card is over its limit. }
 *             interestAndFees: { type: number, example: 1000, description: The part that is interest and fees. Ignored when the statement is known. }
 *         loans:
 *           type: array
 *           maxItems: 20
 *           description: >
 *             Loans and instalment plans. When a newer statement is sent without
 *             `loans`, `paymentsBilled` advances by itself and finished plans are
 *             removed. If the plan came from a purchase recorded as a transaction,
 *             remove that transaction's card link so the debt is not counted twice.
 *           items:
 *             type: object
 *             required: [amount, annualRate, payments, paymentsBilled]
 *             properties:
 *               name:           { type: string }
 *               amount:         { type: number, example: 12000 }
 *               annualRate:     { type: number, example: 0 }
 *               payments:       { type: integer, maximum: 360, example: 12 }
 *               paymentsBilled: { type: integer, example: 3, description: Instalments billed up to the entered statement. }
 *     CardCharges:
 *       type: object
 *       properties:
 *         interest:     { type: number }
 *         lateFee:      { type: number }
 *         overLimitFee: { type: number }
 *         loanInterest: { type: number }
 *         total:        { type: number }
 *     CreditCard:
 *       allOf:
 *         - $ref: '#/components/schemas/CreditCardInput'
 *         - type: object
 *           properties:
 *             id: { type: string }
 *             balance:
 *               type: object
 *               nullable: true
 *               description: The last balance entered; null when the card starts from its statement.
 *               properties:
 *                 asOf:             { type: string, format: date-time }
 *                 owed:             { type: number }
 *                 isStatementKnown: { type: boolean, description: False when what is due is an estimate. }
 *             status:
 *               type: object
 *               description: What the card owes today, computed from the entered statement or balance, the terms and the linked transactions.
 *               properties:
 *                 statement:
 *                   type: object
 *                   description: The statement in force. A statement is in force from the day after it closes.
 *                   properties:
 *                     closingDate:      { type: string, format: date }
 *                     dueDate:          { type: string, format: date }
 *                     nextClosingDate:  { type: string, format: date }
 *                     isEstimated:      { type: boolean, description: True when it was rolled forward instead of entered. }
 *                     principal:        { type: number }
 *                     interestAndFees:  { type: number }
 *                     overduePrincipal: { type: number }
 *                     fullAmount:       { type: number, description: Paying this by the due date avoids interest. }
 *                     minimumPayment:   { type: number }
 *                     paid:             { type: number, description: Payments and refunds since the statement closed. }
 *                     remaining:
 *                       type: object
 *                       properties:
 *                         total:           { type: number }
 *                         interestAndFees: { type: number }
 *                         principal:       { type: number }
 *                     remainingMinimum: { type: number }
 *                     isOverdue:        { type: boolean, description: "A minimum payment, this statement's or an earlier one's, was missed and is still owed." }
 *                 balance:
 *                   type: object
 *                   description: Everything owed today, later purchases included. Negative means a credit.
 *                   properties:
 *                     total:           { type: number }
 *                     interestAndFees: { type: number }
 *                     principal:       { type: number }
 *                 availableCredit: { type: number }
 *                 overLimit:
 *                   type: object
 *                   properties:
 *                     excess:         { type: number }
 *                     paymentToLimit: { type: number, description: Payment that brings the card back to its limit. }
 *                     daysOver:       { type: integer }
 *                     feeToDate:      { type: number }
 *                 expectedCharges:
 *                   allOf:
 *                     - $ref: '#/components/schemas/CardCharges'
 *                   description: What the next statement will charge if nothing more is paid.
 *                 loans:
 *                   type: array
 *                   description: Same order as the card's loans.
 *                   items:
 *                     type: object
 *                     properties:
 *                       paymentsBilled: { type: integer }
 *                       outstanding:    { type: number }
 *                       nextInstalment:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           principal: { type: number }
 *                           interest:  { type: number }
 */

/**
 * @openapi
 * /credit-cards:
 *   get:
 *     summary: List the wallet's credit cards with what each one owes today
 *     tags: [Credit cards]
 *     responses:
 *       200:
 *         description: Up to 50 cards, oldest first.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 creditCards:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/CreditCard' }
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(router, 'get', '/', { access: 'user' }, controller.listCards.bind(controller));

/**
 * @openapi
 * /credit-cards:
 *   post:
 *     summary: Register a credit card
 *     description: >
 *       Transactions already stored with the same last four digits are linked to
 *       the card, unless another card shares those digits. Read-only wallet
 *       members get 403.
 *     tags: [Credit cards]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CreditCardInput' }
 *     responses:
 *       201:
 *         description: The card.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 creditCard: { $ref: '#/components/schemas/CreditCard' }
 *       400:
 *         $ref: '#/components/responses/BadRequestError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'post',
  '/',
  { access: 'owner', body: CreateCreditCardSchema, before: [rejectSensitiveCardData] },
  controller.createCard.bind(controller),
);

/**
 * @openapi
 * /credit-cards/projection:
 *   get:
 *     summary: What the cards add in the next months, paying in full, the minimum or nothing
 *     description: |
 *       Read-only. Assumes no new purchases and the same terms; loans keep billing. A
 *       card that owes nothing and has no loans is left out. `owed` is what is owed after
 *       each statement, without instalments still to bill. `total` adds up all the cards.
 *     tags: [Credit cards]
 *     parameters:
 *       - in: query
 *         name: months
 *         schema: { type: integer, minimum: 1, maximum: 12, default: 12 }
 *     responses:
 *       200:
 *         description: The projection. `full`, `minimum` and `none` have the same fields.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 asOf: { type: string, format: date }
 *                 currency: { type: string, example: DOP }
 *                 months: { type: integer, example: 12 }
 *                 cards:
 *                   type: array
 *                   items:
 *                     type: object
 *                     example:
 *                       cardId: 665f1c2e8b3e4a0012345678
 *                       name: Visa Gold
 *                       statement: { remaining: 18420, minimum: 1920, dueDate: '2027-01-12', isOverdue: false }
 *                       none: { interest: 10800, fees: 0, loanInterest: 0, paid: 0, owedAtEnd: 29220, byMonth: [{ closingDate: '2027-01-20', interest: 900, fees: 0, loanInterest: 0, paid: 0, owed: 19320 }] }
 *                 total:
 *                   type: object
 *                   example: { none: { interest: 10800, fees: 0, loanInterest: 0, paid: 0, owedAtEnd: 29220 } }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/projection',
  { access: 'user', query: ProjectionQuery },
  controller.getProjection.bind(controller),
);

/**
 * @openapi
 * /credit-cards/{id}:
 *   get:
 *     summary: Get a credit card with what it owes today
 *     tags: [Credit cards]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     responses:
 *       200:
 *         description: The card.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 creditCard: { $ref: '#/components/schemas/CreditCard' }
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
  controller.getCard.bind(controller),
);

/**
 * @openapi
 * /credit-cards/{id}:
 *   patch:
 *     summary: Update a credit card or enter a newer statement
 *     description: >
 *       Send only the fields to change; `statement` and `loans` are replaced
 *       whole. Optional fields are cleared with null. Changing `statementDay`
 *       also needs a `statement` that closed on the new day.
 *     tags: [Credit cards]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CreditCardInput' }
 *     responses:
 *       200:
 *         description: The updated card.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 creditCard: { $ref: '#/components/schemas/CreditCard' }
 *       400:
 *         $ref: '#/components/responses/BadRequestError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'patch',
  '/:id',
  { access: 'owner', params: IdParams, body: UpdateCreditCardSchema, before: [rejectSensitiveCardData] },
  controller.updateCard.bind(controller),
);

/**
 * @openapi
 * /credit-cards/{id}:
 *   delete:
 *     summary: Delete a credit card
 *     description: Its transactions are kept without the link. Card payments stay out of income and expenses.
 *     tags: [Credit cards]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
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
  controller.deleteCard.bind(controller),
);

/**
 * @openapi
 * /credit-cards/{id}/payment-preview:
 *   get:
 *     summary: Preview what a payment made today would do
 *     description: Read-only. Interest and fees are paid before principal.
 *     tags: [Credit cards]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string } }
 *       - { in: query, name: amount, required: true, schema: { type: number, example: 12000 } }
 *     responses:
 *       200:
 *         description: The split of the payment.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 preview:
 *                   type: object
 *                   properties:
 *                     amount:             { type: number, example: 12000 }
 *                     toInterestAndFees:  { type: number, example: 9946.25 }
 *                     toPrincipal:        { type: number, example: 2053.75 }
 *                     excess:             { type: number, description: Money beyond the whole debt. }
 *                     remainingStatement: { type: number }
 *                     remainingBalance:   { type: number }
 *                     coversMinimum:      { type: boolean, description: Counts what was already paid. }
 *                     expectedCharges:    { $ref: '#/components/schemas/CardCharges' }
 *       400:
 *         $ref: '#/components/responses/BadRequestError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'get',
  '/:id/payment-preview',
  { access: 'user', params: IdParams, query: PaymentPreviewQuery },
  controller.previewPayment.bind(controller),
);

export default router;
