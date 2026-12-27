/**
 * Makes the database's indexes match the models: creates the missing ones and drops
 * the others. The app creates new indexes as it starts but never drops an old one, and
 * an old text index blocks the new one. Safe to repeat.
 *
 * Usage:
 *   npx tsx scripts/sync-indexes.ts [--dry-run]
 */
import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import '../packages/temporal-workflows/src/models';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://admin:admin123@localhost:27017/mywallet?authSource=admin';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  // Without autoIndex, or the app's own index builds would race with this script's.
  await mongoose.connect(MONGODB_URI, { autoIndex: false });

  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    const { toDrop, toCreate } = await model.diffIndexes();
    if (!toDrop.length && !toCreate.length) continue;
    console.log(`${dryRun ? '[dry-run] ' : ''}${model.modelName}`);
    for (const name of toDrop) console.log(`  drop   ${name}`);
    for (const key of toCreate as object[]) console.log(`  create ${JSON.stringify(key)}`);
    if (!dryRun) await model.syncIndexes();
  }

  console.log(dryRun ? 'Nothing was changed.' : 'Indexes match the models.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to sync the indexes:', err);
  process.exit(1);
});
