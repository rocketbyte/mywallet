import type { Request, Response } from 'express';
import type { z } from 'zod';
import { getDataOwnerId } from '../auth';
import { logIfInternal, toApiError } from '../middleware/error-handler';
import { ChatService } from '../services/chat/chat.service';
import {
  SSE_HEARTBEAT_MS,
  SSE_RETRY_MS,
  type ChatRequestSchema,
  type ChatStreamEvent,
} from '../types/chat.types';

/**
 * Streams chat replies as Server-Sent Events. Each event is a JSON
 * payload of `ChatStreamEvent`; the client parses incrementally to drive
 * the streaming UI (typing indicator, live deltas, tool callouts).
 */
export class ChatController {
  constructor(private readonly service = new ChatService()) {}

  async stream(req: Request, res: Response, { body }: { body: z.output<typeof ChatRequestSchema> }) {
    const userId = getDataOwnerId(req);
    const { message, history } = body;
    // While the status can still be sent.
    await this.service.assertWithinDailyLimit(userId);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`retry: ${SSE_RETRY_MS}\n\n`);

    const send = (event: ChatStreamEvent) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    // Keep proxies (nginx, ELB) from severing the connection while the
    // model is still thinking. Comment frames (`:` prefix) are ignored by
    // the EventSource spec, so the client never sees them.
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, SSE_HEARTBEAT_MS);

    // Forward client disconnects to the upstream LLM stream so we stop
    // burning tokens when the user navigates away.
    const controller = new AbortController();
    let clientGone = false;
    res.on('close', () => {
      clientGone = !res.writableFinished;
      if (clientGone) controller.abort();
    });

    try {
      for await (const event of this.service.stream({ userId, message, history, signal: controller.signal })) {
        if (clientGone) break;
        send(event);
        if (event.type === 'done' || event.type === 'error') break;
      }
    } catch (error) {
      if (!clientGone) {
        // The status is already sent, so the failure goes in the stream, as safe as any other.
        logIfInternal(error, req.requestId);
        const { code, message } = toApiError(error);
        send({ type: 'error', error: code, message, requestId: req.requestId });
      }
    } finally {
      clearInterval(heartbeat);
      if (!clientGone) res.end();
    }
  }
}
