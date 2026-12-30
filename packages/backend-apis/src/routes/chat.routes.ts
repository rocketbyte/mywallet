import { Router } from 'express';
import { route } from '../http/route';
import { ChatRequestSchema } from '../types/chat.types';
import { ChatController } from '../controllers/chat.controller';
import { CHAT_LIMIT, limitPerMinute } from '../middleware/rate-limit';

const router = Router();
const controller = new ChatController();

/**
 * @openapi
 * /chat:
 *   post:
 *     summary: Stream a chat reply from Kualtico
 *     description: |
 *       Sends a user message to the Kualtico chat agent and streams the
 *       reply as Server-Sent Events. The agent looks up the user's data with
 *       read-only tools. It never writes: when the user reports an expense or
 *       income it sends a draft, and the client saves it with
 *       `POST /transactions` once the user confirms.
 *
 *       **Event types** (one JSON payload per `data:` frame):
 *       - `delta` — text chunk to append to the streaming bubble.
 *       - `tool_call` — model invoked a tool; UI may show "looking up…".
 *       - `tool_result` — server executed the tool and returned data.
 *       - `proposal` — a `transaction` draft that `POST /transactions` accepts as it is.
 *       - `done` — model finished; close the stream.
 *       - `error` — fatal failure; close the stream.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [message]
 *             properties:
 *               message:
 *                 type: string
 *                 description: The user's latest turn.
 *               history:
 *                 type: array
 *                 description: Recent conversation turns (the server keeps the last 12, up to 1,500 tokens).
 *                 items:
 *                   type: object
 *                   properties:
 *                     role: { type: string, enum: [user, assistant] }
 *                     content: { type: string }
 *     responses:
 *       200:
 *         description: SSE stream of `ChatStreamEvent` JSON payloads.
 *         content:
 *           text/event-stream:
 *             schema: { type: string }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       429:
 *         description: |
 *           `AI_DAILY_LIMIT` — the tenant used its tokens of the day; `resetsAt` says
 *           when it can continue. `TooManyRequests` — too many messages in a minute.
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
route(
  router,
  'post',
  '/',
  { access: 'owner', before: [limitPerMinute(CHAT_LIMIT)], body: ChatRequestSchema },
  controller.stream.bind(controller),
);

export default router;
