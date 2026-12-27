/**
 * The evaluation emails with recorded answers: the parts of `npm run eval:ai` that need
 * no model, such as the cleaning, the rules and the checks.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/eval-emails.test.ts
 */
import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { EMAILS } from '../evals/emails';
import { runEmails } from '../evals/pipeline';
import { startRecordedModel, type RecordedModel } from '../evals/recorded-model';
import { OpenAIGateway } from '../../../temporal-workflows/src/infrastructure/external/ai/openai/openai.gateway';

let mongod: MongoMemoryServer;
let model: RecordedModel;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  model = await startRecordedModel(({ messages }) => {
    const [{ content: instructions }, { content }] = messages;
    const email = EMAILS.find(({ subject }) => content?.includes(`Subject: ${subject}\n`))!;
    const isClassify = instructions?.includes('isTransaction');
    return { text: JSON.stringify(isClassify ? email.recorded?.classify : email.recorded?.extract) };
  });
});
after(async () => {
  model.close();
  await mongoose.disconnect();
  await mongod.stop();
});

test('every email gives what it should, and those without an amount use no model', async () => {
  const gateway = new OpenAIGateway({ apiKey: 'fake', model: 'recorded', endpoint: model.url });
  const results = await runEmails(gateway, String(new mongoose.Types.ObjectId()), EMAILS);
  assert.deepEqual(results.filter(({ problems }) => problems.length > 0), []);
  assert.equal(results.length, 20);

  const withModel = EMAILS.filter(({ recorded }) => recorded);
  const withBothSteps = EMAILS.filter(({ expected }) => expected);
  assert.equal(EMAILS.length - withModel.length, 3);
  assert.equal(model.requests.length, withModel.length + withBothSteps.length);
});
