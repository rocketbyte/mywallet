/**
 * Analysis schedules follow the tenant's timezone (openspec tenancy, "Days and months
 * follow the tenant").
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/analysis-schedule.test.ts
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ScheduleNotFoundError, type Client } from '@temporalio/client';

import { ensureAnalysisSchedules } from '../analysis-schedule.service';
import { Tenant } from '../../../../temporal-workflows/src/models';

let mongod: MongoMemoryServer;
before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

/** Keeps schedules in memory, as Temporal would. */
function fakeTemporal() {
  const schedules = new Map<string, any>();
  const writes: string[] = [];
  const client = {
    schedule: {
      create: async ({ scheduleId, ...schedule }: any) => {
        writes.push(`create ${scheduleId}`);
        schedules.set(scheduleId, schedule);
      },
      getHandle: (scheduleId: string) => ({
        describe: async () => {
          const found = schedules.get(scheduleId);
          if (!found) throw new ScheduleNotFoundError('not found', scheduleId);
          return found;
        },
        update: async (change: (previous: any) => any) => {
          writes.push(`update ${scheduleId}`);
          schedules.set(scheduleId, change(schedules.get(scheduleId)));
        },
      }),
    },
  };
  return { schedules, writes, client: client as unknown as Client };
}

test('both schedules are created in the tenant’s timezone, left alone, then moved with it', async () => {
  const userId = String(new mongoose.Types.ObjectId());
  await Tenant.create({ primaryUserId: userId, timezone: 'America/Santo_Domingo' });
  const { schedules, writes, client } = fakeTemporal();
  const timezones = () => [...schedules.values()].map((s) => s.spec.timezone);

  await ensureAnalysisSchedules(userId, client);
  assert.deepEqual([...schedules.keys()], [`daily-analysis-${userId}`, `monthly-note-${userId}`]);
  assert.deepEqual(timezones(), ['America/Santo_Domingo', 'America/Santo_Domingo']);

  await ensureAnalysisSchedules(userId, client);
  assert.equal(writes.length, 2, 'a correct schedule is not written again');

  schedules.get(`daily-analysis-${userId}`).state = { paused: true };
  await Tenant.updateOne({ primaryUserId: userId }, { timezone: 'Europe/Madrid' });
  await ensureAnalysisSchedules(userId, client);
  assert.deepEqual(timezones(), ['Europe/Madrid', 'Europe/Madrid']);
  assert.equal(schedules.get(`daily-analysis-${userId}`).state.paused, true, 'a pause survives');
});

test('a schedule from an old build that carries a date loses it', async () => {
  const userId = String(new mongoose.Types.ObjectId());
  const { schedules, client } = fakeTemporal();
  await ensureAnalysisSchedules(userId, client);
  const daily = schedules.get(`daily-analysis-${userId}`);
  daily.action.args = [{ userId, analysisDate: '2026-01-01' }];

  await ensureAnalysisSchedules(userId, client);
  assert.deepEqual(schedules.get(`daily-analysis-${userId}`).action.args, [{ userId }]);
});
