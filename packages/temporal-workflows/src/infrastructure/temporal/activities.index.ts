import { DependencyContainer } from 'tsyringe';
import { createEmailActivities } from '../../activities/database/email.activities';
import { createGmailActivities } from '../../activities/gmail/gmail.activities';
import type { OpenMailbox } from '../external/email/gmail/mailbox';
import { createAnalysisActivities } from './activities/analysis.activities';
import { createMonthlyAnalysisActivities } from './activities/monthly-analysis.activities';
import { createPipelineActivities } from './activities/pipeline.activities';
import { createSyncActivities } from './activities/sync.activities';

/** Every activity a worker can run without a Temporal client of its own. */
export function createActivities(container: DependencyContainer) {
  return {
    ...createEmailActivities(),
    ...createGmailActivities(container.resolve<OpenMailbox>('OpenMailbox')),
    ...createSyncActivities(container),
    ...createPipelineActivities(container),
    ...createAnalysisActivities(container),
    ...createMonthlyAnalysisActivities(container),
  };
}
