/**
 * Creates or corrects every tenant's two nightly analysis schedules: the daily
 * analysis at 04:00 and the monthly note at 04:10, in the tenant's timezone. The API
 * does the same for a tenant that opens its analyses; safe to repeat.
 *
 * Usage:
 *   npx tsx scripts/seed-daily-analysis-schedules.ts [--dry-run]
 */
import mongoose from 'mongoose';
import { closeTemporalClient } from '../packages/backend-apis/src/config/temporal-client';
import { ensureAnalysisSchedules } from '../packages/backend-apis/src/services/analysis-schedule.service';
import { Tenant } from '../packages/temporal-workflows/src/models/tenant.model';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://admin:admin123@localhost:27017/mywallet?authSource=admin';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await mongoose.connect(MONGODB_URI);

  let failed = 0;
  const tenants = await Tenant.find({}).select('primaryUserId').lean();
  for (const { primaryUserId } of tenants) {
    const userId = String(primaryUserId);
    if (dryRun) {
      console.log(`[dry-run] would create or correct the schedules of ${userId}`);
      continue;
    }
    try {
      await ensureAnalysisSchedules(userId);
    } catch (error) {
      failed += 1;
      console.error(`✗ ${userId}: ${(error as Error).message}`);
    }
  }

  console.log(`Done. tenants=${tenants.length} failed=${failed} dryRun=${dryRun}`);
  await closeTemporalClient();
  await mongoose.disconnect();
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
