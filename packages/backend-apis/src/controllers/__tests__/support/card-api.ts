/** The real app with a fake signed-in user and an empty database per test. "Today" is 15 June 2026. */
import { after, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import mongoose from 'mongoose';

import { startTestApi, type TestApi } from '../../../__tests__/support/test-api';
import {
  Budget,
  CreditCard,
  Tenant,
  TenantMembership,
  Transaction,
} from '../../../../../temporal-workflows/src/models';

export const ALICE = String(new mongoose.Types.ObjectId());
export const BOB = String(new mongoose.Types.ObjectId());

export let api: TestApi;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 15, 12) });
  api = await startTestApi();
});

after(async () => {
  await api.stop();
  mock.timers.reset();
});

beforeEach(async () => {
  await Promise.all(
    [Budget, CreditCard, Tenant, TenantMembership, Transaction].map((m) =>
      (m as mongoose.Model<any>).deleteMany({}),
    ),
  );
});

export function call(
  method: string,
  path: string,
  body?: unknown,
  { user = ALICE, wallet }: { user?: string; wallet?: string } = {},
): Promise<{ status: number; body: any }> {
  return api.call(method, path, body, { user, wallet });
}

/** Closed on 10 June with nothing owed; due 30 June. */
export const CARD = {
  name: 'Everyday',
  network: 'visa',
  lastFour: '4242',
  creditLimit: 10_000,
  annualInterestRate: 60,
  statementDay: 10,
  paymentDueDay: 30,
  statement: { closingDate: '2026-06-10', principal: 0, interestAndFees: 0 },
};

export async function createCard(over: object = {}, user = ALICE): Promise<any> {
  const res = await call('POST', '/credit-cards', { ...CARD, ...over }, { user });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.creditCard;
}

export const TX = {
  merchant: 'Shop',
  amount: 100,
  category: 'shopping',
  transactionDate: new Date(2026, 5, 12, 12).toISOString(),
};

export async function createTx(over: object = {}): Promise<any> {
  const res = await call('POST', '/transactions', { ...TX, ...over });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.transaction;
}
