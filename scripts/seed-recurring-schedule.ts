/**
 * Creates or updates the one daily recurring-transactions schedule, as every deploy
 * does. Safe to repeat.
 *
 * Usage:
 *   npx tsx scripts/seed-recurring-schedule.ts
 */
import { closeTemporalClient } from '../packages/backend-apis/src/config/temporal-client';
import { ensureRecurringSchedule } from '../packages/backend-apis/src/services/recurring-schedule.service';

ensureRecurringSchedule()
  .then(closeTemporalClient)
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
