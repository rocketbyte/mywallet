import type { Request, Response } from 'express';
import type { z } from 'zod';
import { getTemporalClient } from '../config/temporal-client';
import { emailProcessingWorkflow } from '../../../temporal-workflows/src/workflows';
import { TASK_QUEUES, WORKFLOW_IDS } from '../../../temporal-workflows/src/shared/constants';
import { getDataOwnerId } from '../auth';
import { WorkflowService } from '../services/workflow.service';
import type { StartEmailProcessingSchema } from '../types/workflow.types';

export class WorkflowController {
  private service = new WorkflowService();

  async startEmailProcessing(
    req: Request,
    res: Response,
    { body }: { body: z.output<typeof StartEmailProcessingSchema> },
  ) {
    const userId = getDataOwnerId(req);
    const client = await getTemporalClient();

    const ts = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const workflowId = `${WORKFLOW_IDS.EMAIL_PROCESSING_PREFIX}-${userId}-${ts}`;

    const handle = await client.workflow.start(emailProcessingWorkflow, {
      taskQueue: TASK_QUEUES.EMAIL_PROCESSING,
      workflowId,
      args: [{ userId, workflowId, workflowRunId: '', ...body }],
    });

    res.status(202).json({
      userId,
      workflowId: handle.workflowId,
      runId: handle.firstExecutionRunId,
      status: 'started',
      message: 'Email processing workflow started successfully',
    });
  }

  async getWorkflowStatus(req: Request, res: Response, { params }: { params: { workflowId: string } }) {
    res.json(await this.service.getStatus(getDataOwnerId(req), params.workflowId));
  }

  async cancelWorkflow(req: Request, res: Response, { params }: { params: { workflowId: string } }) {
    await this.service.cancel(getDataOwnerId(req), params.workflowId);
    res.json({ workflowId: params.workflowId, status: 'cancelled' });
  }
}
