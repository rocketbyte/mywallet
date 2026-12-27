import { Router } from 'express';
import { route } from '../http/route';
import { GmailUserParams, LinkGmailSchema, PubSubMessageSchema } from '../types/gmail.types';
import { GmailWebhookController } from '../controllers/gmail-webhook.controller';
import { gmailProvider } from '../providers';
import { requirePubSubOIDC } from '../middleware/pubsub-auth';
import { WEBHOOK_LIMIT, limitPerMinute } from '../middleware/rate-limit';

const router = Router();
const controller = new GmailWebhookController(gmailProvider);

/**
 * @openapi
 * /gmail/webhook:
 *   post:
 *     summary: Receive Gmail Pub/Sub notification
 *     description: |
 *       Called by Google Pub/Sub when a new change occurs in a watched Gmail account.
 *       Signals (or starts) the Temporal `gmailSubscriptionWorkflow` for the matching user.
 *     tags: [Gmail]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [message]
 *             properties:
 *               message:
 *                 type: object
 *                 properties:
 *                   data:
 *                     type: string
 *                     description: Base64-encoded JSON notification `{ emailAddress, historyId }`.
 *                   messageId:
 *                     type: string
 *                   publishTime:
 *                     type: string
 *               subscription:
 *                 type: string
 *     responses:
 *       200:
 *         description: Webhook received and processed (or ignored if account not found).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   enum: [processed, ignored]
 *                 workflowId:
 *                   type: string
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'post',
  '/webhook',
  {
    access: 'public',
    before: [limitPerMinute(WEBHOOK_LIMIT), requirePubSubOIDC],
    body: PubSubMessageSchema,
  },
  controller.handleWebhook.bind(controller),
);

/**
 * @openapi
 * /gmail/link:
 *   post:
 *     summary: Link a Gmail account
 *     description: |
 *       Starts the Temporal `gmailSubscriptionWorkflow` for the given user.
 *       Use this for manual linking when `userId` was not passed to `GET /auth/gmail`.
 *     tags: [Gmail]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId, email, refreshToken]
 *             properties:
 *               userId:
 *                 type: string
 *                 example: user_123
 *               email:
 *                 type: string
 *                 format: email
 *                 example: user@gmail.com
 *               refreshToken:
 *                 type: string
 *               pubSubTopicName:
 *                 type: string
 *                 description: Overrides the default PubSub topic from env.
 *     responses:
 *       201:
 *         description: Account linked and workflow started.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status: { type: string, example: linked }
 *                 userId: { type: string }
 *                 workflowId: { type: string }
 *                 message: { type: string }
 *       400:
 *         $ref: '#/components/responses/ServerError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'post',
  '/link',
  { access: 'admin', body: LinkGmailSchema },
  controller.linkAccount.bind(controller),
);

/**
 * @openapi
 * /gmail/unlink/me:
 *   delete:
 *     summary: Disconnect the authenticated user's own Gmail account
 *     description: |
 *       Self-service. Derives the user from the bearer token (never a path id or
 *       the shared-wallet data owner), sends `stopSync` to that user's Temporal
 *       workflow, and marks the account inactive so email reading stops.
 *     tags: [Gmail]
 *     responses:
 *       200:
 *         description: Account disconnected successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status: { type: string, example: unlinked }
 *                 message: { type: string }
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
// Registered before `/unlink/:userId` so the literal "me" is not captured by the
// admin-gated param route.
route(router, 'delete', '/unlink/me', { access: 'user' }, controller.unlinkMe.bind(controller));

/**
 * @openapi
 * /gmail/unlink/{userId}:
 *   delete:
 *     summary: Unlink a Gmail account
 *     description: Sends a `stopSync` signal to the Temporal workflow and marks the account inactive.
 *     tags: [Gmail]
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         example: user_123
 *     responses:
 *       200:
 *         description: Account unlinked successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status: { type: string, example: unlinked }
 *                 userId: { type: string }
 *                 message: { type: string }
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'delete',
  '/unlink/:userId',
  { access: 'admin', params: GmailUserParams },
  controller.unlinkAccount.bind(controller),
);

/**
 * @openapi
 * /gmail/status/{userId}:
 *   get:
 *     summary: Get Gmail sync status
 *     description: Returns the MongoDB account record merged with the live Temporal workflow status.
 *     tags: [Gmail]
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         example: user_123
 *     responses:
 *       200:
 *         description: Account status.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 userId: { type: string }
 *                 email: { type: string }
 *                 isActive: { type: boolean }
 *                 workflowId: { type: string }
 *                 workflowStatus: { type: string }
 *                 watchExpiration: { type: string, format: date-time, nullable: true }
 *                 lastSyncAt: { type: string, format: date-time, nullable: true }
 *                 totalEmailsSynced: { type: integer }
 *                 lastError: { type: string, nullable: true }
 *                 errorCount: { type: integer }
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
/**
 * @openapi
 * /gmail/status/me:
 *   get:
 *     summary: Get the authenticated user's Gmail sync status
 *     description: |
 *       Resolves the user from the bearer token. Always returns 200 with a
 *       discriminated payload: `{ linked: false }` when no account is
 *       linked yet (use this to render a "Link Gmail" CTA), or
 *       `{ linked: true, ...status }` when an account is linked.
 *     tags: [Gmail]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Linkage state of the authenticated user's Gmail account.
 *         content:
 *           application/json:
 *             schema:
 *               oneOf:
 *                 - type: object
 *                   required: [linked]
 *                   properties:
 *                     linked: { type: boolean, enum: [false] }
 *                 - type: object
 *                   required: [linked, userId, email]
 *                   properties:
 *                     linked: { type: boolean, enum: [true] }
 *                     userId: { type: string }
 *                     email: { type: string }
 *                     isActive: { type: boolean }
 *                     workflowId: { type: string }
 *                     workflowStatus: { type: string }
 *                     watchExpiration: { type: string, format: date-time, nullable: true }
 *                     lastSyncAt: { type: string, format: date-time, nullable: true }
 *                     totalEmailsSynced: { type: integer }
 *                     lastError: { type: string, nullable: true }
 *                     errorCount: { type: integer }
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(router, 'get', '/status/me', { access: 'user' }, controller.getMyStatus.bind(controller));

route(
  router,
  'get',
  '/status/:userId',
  { access: 'admin', params: GmailUserParams },
  controller.getStatus.bind(controller),
);

export default router;
