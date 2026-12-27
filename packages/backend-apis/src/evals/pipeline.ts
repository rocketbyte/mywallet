/** Runs the evaluation emails through the pipeline's model steps and scores the results. */
import { container as root } from 'tsyringe';
import { Context } from '@temporalio/activity';
import type { AIGatewayInterface } from '../../../temporal-workflows/src/application/interfaces/gateways/ai-gateway.interface';
import { createPipelineActivities } from '../../../temporal-workflows/src/infrastructure/temporal/activities/pipeline.activities';
import { MongoDBEmailRepository } from '../../../temporal-workflows/src/infrastructure/persistence/mongodb/repositories/email.repository';
import { DEFAULT_PIPELINE_STEPS } from '../../../temporal-workflows/src/shared/default-pipeline-steps';
import type { EmailCase } from './emails';

export interface EmailResult {
  id: string;
  problems: string[];
}

const RECEIVED = new Date('2026-06-14T23:00:00.000Z');

export async function runEmails(gateway: AIGatewayInterface, userId: string, emails: EmailCase[]): Promise<EmailResult[]> {
  // The activities report their progress to Temporal, which is not running here.
  Object.assign(Context, { current: () => ({ heartbeat: () => {} }) });
  const container = root.createChildContainer();
  container.register('AIGatewayInterface', { useValue: gateway });
  container.register('EmailRepositoryInterface', { useValue: new MongoDBEmailRepository() });
  container.register('TransactionRepositoryInterface', { useValue: {} });
  container.register('PipelineStepRepositoryInterface', {
    useValue: { getActiveStep: (key: string) => Promise.resolve(DEFAULT_PIPELINE_STEPS.find(({ stepKey }) => stepKey === key)) },
  });
  const activities = createPipelineActivities(container);

  const results: EmailResult[] = [];
  for (const { id, subject, body, expected } of emails) {
    const email = { userId, emailId: id, subject, body, from: 'Bank <alerts@bank.example>', date: RECEIVED };
    const problems: string[] = [];
    try {
      const classificationResult = await activities.classifyEmail(email);
      if (classificationResult.isTransaction !== (expected !== null)) {
        problems.push(expected ? 'missed a transaction' : 'saw a transaction that is not there');
      } else if (expected) {
        const data: Record<string, unknown> = { ...(await activities.extractTransactionData({ ...email, classificationResult })) };
        for (const [field, value] of Object.entries(expected)) {
          if (data[field] !== value) problems.push(`${field} is ${JSON.stringify(data[field])} instead of ${value}`);
        }
        if (data.needsReview && !expected.needsReview) problems.push('marked for review');
      }
    } catch (error) {
      problems.push(`error: ${(error as Error).message}`);
    }
    results.push({ id, problems });
  }
  return results;
}
