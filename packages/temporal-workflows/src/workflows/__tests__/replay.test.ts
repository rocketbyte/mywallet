/**
 * Replays recorded runs against the workflows of today. A failure here means that a run
 * in progress would stop after the next deploy: put the new behaviour behind `patched`.
 *
 * All but two were recorded with the workflows as they were before
 * `raise-production-quality`, with fake activities. `pipeline-doubtful` stores what an
 * older run ignored, and `gmail-continued` is a run handed
 * over to the next one, with its last events moved a week later.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/workflows/__tests__/replay.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';

import { bundleWorkflowCode, DefaultLogger, Runtime, Worker, type WorkflowBundleWithSourceMap } from '@temporalio/worker';

const HISTORIES = path.join(__dirname, 'histories');

let workflowBundle: WorkflowBundleWithSourceMap;

before(async () => {
  const logger = new DefaultLogger('ERROR');
  Runtime.install({ logger });
  workflowBundle = await bundleWorkflowCode({ workflowsPath: require.resolve('../index'), logger });
});

for (const file of readdirSync(HISTORIES)) {
  test(`replays ${path.basename(file, '.json')}`, async () => {
    const history: unknown = JSON.parse(readFileSync(path.join(HISTORIES, file), 'utf8'));
    await Worker.runReplayHistory({ workflowBundle }, history);
  });
}
