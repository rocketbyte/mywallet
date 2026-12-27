/**
 * Scores the configured model on the evaluation questions and emails:
 *
 *   npm run eval:ai
 *
 * It calls the real gateway (LITELLM_BASE_URL, LITELLM_API_KEY, OPENAI_MODEL and
 * CHAT_MODEL) and costs its tokens. The data is invented and lives in a temporary
 * database. It fails when fewer than 9 of 10 answers are right.
 */
import 'reflect-metadata';
import { mock } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { config } from '../config/environment';
import { ChatService } from '../services/chat/chat.service';
import { OpenAIGateway } from '../../../temporal-workflows/src/infrastructure/external/ai/openai/openai.gateway';
import { AiUsage } from '../../../temporal-workflows/src/models';
import { runAssistant } from './assistant';
import { EMAILS } from './emails';
import { runEmails } from './pipeline';
import { QUESTIONS } from './questions';
import { EVAL_NOW, seedEvalWallet } from './wallet';

const PASSING = 0.9;

async function main(): Promise<boolean> {
  const { baseURL, apiKey, model, chatModel } = config.litellm;
  if (!baseURL || !apiKey) throw new Error('Set LITELLM_BASE_URL and LITELLM_API_KEY');
  const mongod = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongod.getUri());
    const userId = await seedEvalWallet();
    mock.timers.enable({ apis: ['Date'], now: EVAL_NOW });

    let counted = 0;
    const takeTokens = async () => {
      const rows = await AiUsage.find({ feature: 'chat' }).lean();
      const total = rows.reduce((sum, { tokensIn }) => sum + tokensIn, 0);
      const used = total - counted;
      counted = total;
      return used;
    };
    const chat = new ChatService();
    const answers = await runAssistant({ ask: (request) => chat.stream(request), userId, questions: QUESTIONS, takeTokens });
    const isAssistantGood = report(`Assistant, ${chatModel}: ${counted} input tokens`, answers);
    const gateway = new OpenAIGateway({ apiKey, model, endpoint: baseURL });
    const isPipelineGood = report(`Emails, ${model}`, await runEmails(gateway, userId, EMAILS));
    return isAssistantGood && isPipelineGood;
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

function report(title: string, results: { id: string; problems: string[] }[]): boolean {
  const right = results.filter(({ problems }) => problems.length === 0).length;
  console.log(`\n${title}\n${right} of ${results.length} right`);
  for (const { id, problems } of results) if (problems.length > 0) console.log(`  ${id}: ${problems.join('; ')}`);
  return right >= results.length * PASSING;
}

main().then(
  (isGood) => process.exit(isGood ? 0 : 1),
  (error: Error) => {
    console.error(error.message);
    process.exit(1);
  },
);
