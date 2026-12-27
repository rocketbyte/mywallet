/**
 * Seed Pipeline Steps
 *
 * Stores the default prompts in MongoDB. A step that exists is kept, so prompts edited
 * by an admin survive, unless --force is given.
 *
 * Usage:
 *   npx tsx scripts/seed-pipeline-steps.ts
 */
import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { PipelineStep } from '../packages/temporal-workflows/src/models/pipeline-step.model';
import { DEFAULT_PIPELINE_STEPS } from '../packages/temporal-workflows/src/shared/default-pipeline-steps';

const MONGODB_URI =
  process.env.MONGODB_URI ||
  'mongodb://admin:admin123@localhost:27017/mywallet?authSource=admin';

/**
 * CLI flags:
 *   --force            overwrite existing steps (prompts + params) and bump version
 *   --only <stepKey>   restrict the run to a single step (repeatable / comma-separated)
 *
 * Without --force the original behaviour is preserved: existing steps are skipped.
 */
function parseArgs(argv: string[]): { force: boolean; only: Set<string> | null } {
  const force = argv.includes('--force');
  const only = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only' && argv[i + 1]) {
      argv[i + 1].split(',').forEach((k) => only.add(k.trim()));
    }
  }
  return { force, only: only.size ? only : null };
}

async function seed() {
  const { force, only } = parseArgs(process.argv.slice(2));

  console.log('Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  console.log(`Connected.${force ? ' (force mode)' : ''}${only ? ` only: ${[...only].join(', ')}` : ''}\n`);

  for (const step of DEFAULT_PIPELINE_STEPS) {
    if (only && !only.has(step.stepKey)) continue;

    const existing = await PipelineStep.findOne({ stepKey: step.stepKey });

    if (existing && !force) {
      console.log(`⏭  Step "${step.stepKey}" already exists (version ${existing.version}) — skipping.`);
      console.log('   Re-run with --force --only ' + step.stepKey + ' to overwrite, or PUT /api/pipeline/steps/:stepKey.\n');
      continue;
    }

    if (existing && force) {
      // Mirror the app's update path: $set the shipped fields, $inc version.
      const { stepKey, ...fields } = step;
      const updated = await PipelineStep.findOneAndUpdate(
        { stepKey },
        { $set: { ...fields, updatedBy: 'seed-script:--force' }, $inc: { version: 1 } },
        { returnDocument: 'after', runValidators: true }
      );
      console.log(`♻️  Updated step "${step.stepKey}" (${step.name}) → version ${updated?.version}\n`);
      continue;
    }

    await PipelineStep.create(step);
    console.log(`✅ Created step "${step.stepKey}" (${step.name})\n`);
  }

  console.log('Seed complete.');
  await mongoose.disconnect();
}

seed().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
