import type { Request, Response } from 'express';
import type { z } from 'zod';
import { getTemporalClient } from '../config/temporal-client';
import { getDataOwnerId } from '../auth';
import { ForbiddenError, NotFoundError } from '../http/errors';
import { Email, WatchedSender } from '../../../temporal-workflows/src/models';
import { PipelineStep } from '../../../temporal-workflows/src/models/pipeline-step.model';
import { TASK_QUEUES, WORKFLOW_IDS } from '../../../temporal-workflows/src/shared/constants';
import { senderMatchesWatchlist } from '../../../temporal-workflows/src/shared/sender-match';
import type { PipelineStepSchema } from '../types/workflow.types';

export async function listPipelineSteps(_req: Request, res: Response) {
  res.json({ steps: await PipelineStep.find().sort({ order: 1 }).lean() });
}

export async function getPipelineStep(
  _req: Request,
  res: Response,
  { params }: { params: { stepKey: string } },
) {
  const step = await PipelineStep.findOne({ stepKey: params.stepKey }).lean();
  if (!step) throw new NotFoundError('Pipeline step');
  res.json({ step });
}

export async function upsertPipelineStep(
  _req: Request,
  res: Response,
  { params, body }: { params: { stepKey: string }; body: z.output<typeof PipelineStepSchema> },
) {
  const step = await PipelineStep.findOneAndUpdate(
    { stepKey: params.stepKey },
    { $set: { ...body, stepKey: params.stepKey }, $inc: { version: 1 } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  res.json({ step });
}

export async function runPipelineForEmail(
  req: Request,
  res: Response,
  { params: { emailId } }: { params: { emailId: string } },
) {
  const userId = getDataOwnerId(req);
  const email = await Email.findOne({ userId, emailId }).lean();
  if (!email) throw new NotFoundError('Email');

  // Sender-watchlist invariant: the AI must never receive email from an
  // unwatched sender, including via this manual trigger. To reprocess a
  // skipped email, add its sender to the watchlist first (POST /senders).
  const entries = await WatchedSender.find({ userId }).lean();
  if (!senderMatchesWatchlist(email.from, entries)) {
    throw new ForbiddenError(
      'The sender of this email is not in your watchlist. Add it with POST /senders before reprocessing',
      'SENDER_NOT_WATCHED',
    );
  }

  const client = await getTemporalClient();
  const workflowId = `${WORKFLOW_IDS.PIPELINE_PREFIX}-${emailId}-manual`;
  const handle = await client.workflow.start('transactionPipelineWorkflow', {
    taskQueue: TASK_QUEUES.PIPELINE,
    workflowId,
    args: [
      {
        userId,
        emailId,
        subject: email.subject,
        from: email.from,
        body: email.body,
        date: email.date,
        workflowId,
      },
    ],
  });

  res.status(202).json({
    workflowId: handle.workflowId,
    runId: handle.firstExecutionRunId,
    emailId,
    status: 'started',
  });
}
