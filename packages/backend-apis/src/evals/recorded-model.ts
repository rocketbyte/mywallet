/**
 * An OpenAI-compatible server that answers from a list instead of a model, for tests and
 * token measurements. It counts what it is sent as characters ÷ 4.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ModelRequest {
  model: string;
  stream?: boolean;
  messages: { role: string; content: string | null; tool_calls?: unknown[] }[];
  tools?: { function: { name: string } }[];
  tool_choice?: string;
}

export type ModelReply =
  | { text: string; usage?: false }
  | { calls: { name: string; arguments: unknown }[] }
  | { status: number; message?: string };

export interface RecordedModel {
  url: string;
  requests: ModelRequest[];
  takeTokens(): number;
  close(): void;
}

export async function startRecordedModel(reply: (request: ModelRequest) => ModelReply): Promise<RecordedModel> {
  const requests: ModelRequest[] = [];
  let tokens = 0;
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const request = JSON.parse(body) as ModelRequest;
      requests.push(request);
      const answer = reply(request);
      if ('status' in answer) {
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: answer.message ?? 'refused' } }));
        return;
      }
      const tokensIn = Math.ceil(JSON.stringify([request.messages, request.tools ?? []]).length / 4);
      tokens += tokensIn;
      const usage = 'usage' in answer ? undefined : { prompt_tokens: tokensIn, completion_tokens: 20 };
      const isCall = 'calls' in answer;
      const message = isCall
        ? {
            role: 'assistant',
            content: null,
            tool_calls: answer.calls.map((call, index) => ({
              index,
              id: `call_${requests.length}_${index}`,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.arguments) },
            })),
          }
        : { role: 'assistant', content: answer.text };
      const finish_reason = isCall ? 'tool_calls' : 'stop';
      if (!request.stream) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'recorded', choices: [{ index: 0, message, finish_reason }], usage }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (chunk: object) => res.write(`data: ${JSON.stringify({ id: 'recorded', ...chunk })}\n\n`);
      if (isCall) send({ choices: [{ index: 0, delta: message, finish_reason: null }] });
      else {
        // In pieces, as a model writes.
        for (const text of answer.text.match(/[\s\S]{1,7}/g) ?? []) {
          send({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] });
        }
      }
      send({ choices: [{ index: 0, delta: {}, finish_reason }] });
      if (usage) send({ choices: [], usage });
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    takeTokens: () => {
      const used = tokens;
      tokens = 0;
      return used;
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
