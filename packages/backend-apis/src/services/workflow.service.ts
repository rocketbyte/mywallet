import { WorkflowNotFoundError } from '@temporalio/client';
import { getTemporalClient } from '../config/temporal-client';
import { NotFoundError } from '../http/errors';
import { Email } from '../../../temporal-workflows/src/models';
import {
  GMAIL_SUBSCRIPTION_WORKFLOW_PREFIX,
  WORKFLOW_IDS,
} from '../../../temporal-workflows/src/shared/constants';

/** How the ids of a tenant's workflows start; the tenant's id comes next. */
const OWNED_PREFIXES = [
  WORKFLOW_IDS.EMAIL_PROCESSING_PREFIX,
  `${WORKFLOW_IDS.EMAIL_PROCESSING_PREFIX}-`,
  GMAIL_SUBSCRIPTION_WORKFLOW_PREFIX,
  'daily-analysis-wf-',
  'monthly-note-wf-',
  'recurring-user-',
];

/** Lets a tenant see and cancel its own workflows. Any other id looks like a missing one. */
export class WorkflowService {
  async getStatus(userId: string, workflowId: string) {
    await assertOwned(userId, workflowId);
    try {
      const handle = (await getTemporalClient()).workflow.getHandle(workflowId);
      const description = await handle.describe();
      return {
        workflowId,
        runId: description.runId,
        status: description.status.name,
        startTime: description.startTime,
        closeTime: description.closeTime,
        result: description.status.name === 'COMPLETED' ? ((await handle.result()) as unknown) : null,
      };
    } catch (error) {
      throw missingOr(error);
    }
  }

  async cancel(userId: string, workflowId: string): Promise<void> {
    await assertOwned(userId, workflowId);
    try {
      await (await getTemporalClient()).workflow.getHandle(workflowId).cancel();
    } catch (error) {
      throw missingOr(error);
    }
  }
}

async function assertOwned(userId: string, workflowId: string): Promise<void> {
  const owned = OWNED_PREFIXES.some((prefix) => {
    const start = `${prefix}${userId}`;
    return workflowId === start || workflowId.startsWith(`${start}-`);
  });
  if (owned || (await isPipelineOfOwnEmail(userId, workflowId))) return;
  throw new NotFoundError('Workflow');
}

/** A pipeline id holds the email's id, and only the email says whose it is. */
async function isPipelineOfOwnEmail(userId: string, workflowId: string): Promise<boolean> {
  const prefix = `${WORKFLOW_IDS.PIPELINE_PREFIX}-`;
  if (!workflowId.startsWith(prefix)) return false;
  const rest = workflowId.slice(prefix.length);
  const emailIds = [rest, rest.replace(/-manual$/, '')];
  return (await Email.exists({ userId, emailId: { $in: emailIds } })) !== null;
}

function missingOr(error: unknown): unknown {
  return error instanceof WorkflowNotFoundError ? new NotFoundError('Workflow') : error;
}
