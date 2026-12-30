/**
 * Who may call each endpoint. Adding an endpoint without a line here fails the first
 * test, which names it. The requirement: openspec tenancy, "Access is declared for
 * every endpoint".
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/access.test.ts
 */
import { startTestApi, type CallOptions, type TestApi } from './support/test-api';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Router } from 'express';
import mongoose from 'mongoose';
import type { Access, AccessGuard } from '../http/route';
import {
  Alert,
  Budget,
  CreditCard,
  Email,
  GmailAccount,
  PipelineStep,
  Tenant,
  TenantMembership,
  Transaction,
  TransactionAnalysis,
  User,
  WatchedSender,
} from '../../../temporal-workflows/src/models';

interface Rule {
  access: Access;
  /** A valid body, so a refusal can only come from the access rule. */
  body?: unknown;
}

const TX = { merchant: 'Mine', amount: 1, category: 'food', transactionDate: '2026-06-01T12:00:00Z' };

const RULES: Record<string, Rule> = {
  'GET /health': { access: 'public' },
  'GET /health/deep': { access: 'public' },
  'POST /gmail/webhook': { access: 'public', body: { message: { data: 'bm90IGpzb24=' } } },
  'GET /auth/:provider/callback': { access: 'public' },

  'GET /me': { access: 'user' },
  'PATCH /me': { access: 'user', body: { theme: 'dark' } },
  'GET /me/wallets': { access: 'user' },
  'DELETE /gmail/unlink/me': { access: 'user' },
  'GET /gmail/status/me': { access: 'user' },
  'GET /tenants/me': { access: 'user' },
  'GET /tenants/me/members': { access: 'user' },
  'GET /transactions': { access: 'user' },
  'GET /transactions/balance': { access: 'user' },
  'GET /transactions/categories': { access: 'user' },
  'GET /transactions/fixed-expenses': { access: 'user' },
  'GET /transactions/spending-pace': { access: 'user' },
  'GET /transactions/:id': { access: 'user' },
  'GET /insights/summary': { access: 'user' },
  'GET /insights/monthly-expenses': { access: 'user' },
  'GET /budgets/current': { access: 'user' },
  'GET /credit-cards': { access: 'user' },
  'GET /credit-cards/projection': { access: 'user' },
  'GET /credit-cards/:id': { access: 'user' },
  'GET /credit-cards/:id/payment-preview': { access: 'user' },
  'GET /alerts': { access: 'user' },
  'GET /senders': { access: 'user' },
  'GET /emails': { access: 'user' },
  'GET /emails/search': { access: 'user' },
  'GET /emails/:id': { access: 'user' },
  'GET /analyses': { access: 'user' },
  'GET /analyses/latest': { access: 'user' },
  'GET /analyses/monthly': { access: 'user' },
  'GET /analyses/monthly/latest': { access: 'user' },
  'GET /analyses/:id': { access: 'user' },

  'PATCH /tenants/me': { access: 'owner', body: { name: 'Mine' } },
  'POST /tenants/me/members': { access: 'owner', body: { email: 'nobody@example.com' } },
  'DELETE /tenants/me/members/:userId': { access: 'owner' },
  'POST /transactions': { access: 'owner', body: TX },
  'PATCH /transactions/:id': { access: 'owner', body: { note: 'changed' } },
  'DELETE /transactions/:id': { access: 'owner' },
  'POST /budgets': { access: 'owner', body: { year: 2026, month: 1, limitAmount: 5 } },
  'PATCH /budgets/:id': { access: 'owner', body: { limitAmount: 7 } },
  'POST /credit-cards': { access: 'owner', body: {} },
  'PATCH /credit-cards/:id': { access: 'owner', body: { name: 'changed' } },
  'DELETE /credit-cards/:id': { access: 'owner' },
  'POST /alerts': { access: 'owner', body: { kind: 'tip', title: 't', body: 'b' } },
  'PATCH /alerts/:id/read': { access: 'owner' },
  'DELETE /alerts/:id': { access: 'owner' },
  'POST /senders': { access: 'owner', body: { value: 'bank.com' } },
  'DELETE /senders/:id': { access: 'owner' },
  // Invalid on purpose where a valid body would start a workflow or a model call.
  'POST /analyses/run': { access: 'owner', body: { analysisDate: 'invalid' } },
  'POST /analyses/monthly/run': { access: 'owner', body: { month: 13 } },
  'POST /workflows/email-processing': { access: 'owner', body: {} },
  'GET /workflows/:workflowId': { access: 'owner' },
  'POST /workflows/:workflowId/cancel': { access: 'owner' },
  'POST /chat': { access: 'owner', body: {} },
  'POST /auth/connect': { access: 'owner', body: {} },
  'POST /pipeline/run/:emailId': { access: 'owner' },

  'POST /gmail/link': { access: 'admin', body: {} },
  'DELETE /gmail/unlink/:userId': { access: 'admin' },
  'GET /gmail/status/:userId': { access: 'admin' },
  'GET /pipeline/steps': { access: 'admin' },
  'GET /pipeline/steps/:stepKey': { access: 'admin' },
  'PUT /pipeline/steps/:stepKey': { access: 'admin', body: { name: 'Classify' } },
};

const newId = () => String(new mongoose.Types.ObjectId());
/** Each owns a tenant. BOB owns the data that nobody else may reach. */
const [ALICE, BOB, MEMBER] = [newId(), newId(), newId()];

let api: TestApi;
let bobWallet: string;
/** Ids of what BOB owns, by the endpoint family that reads them. */
let bobs: Record<string, string>;

before(async () => {
  api = await startTestApi();
  for (const [i, id] of [ALICE, BOB, MEMBER].entries()) {
    const tenant = await Tenant.create({ primaryUserId: id });
    const identities = [{ provider: 'firebase', subject: `uid-${i}` }];
    await User.create({ _id: id, authUid: `uid-${i}`, identities, email: `u${i}@example.com`, tenantId: tenant._id });
    if (id === BOB) bobWallet = String(tenant._id);
  }
  await TenantMembership.create({ tenantId: bobWallet, userId: MEMBER, invitedBy: BOB });

  const card = {
    name: 'Card', network: 'visa', lastFour: '4242', creditLimit: 100, annualInterestRate: 60,
    statementDay: 10, paymentDueDay: 30, minimumPaymentShare: 0.1,
    statement: { closingDate: '2026-06-10', principal: 0, interestAndFees: 0, overduePrincipal: 0 },
  };
  const email = {
    emailId: 'msg-1', threadId: 't', from: 'a@bank.com', to: 'b', subject: 's', date: new Date(),
    body: 'b', snippet: 's', fetchedBy: 'test',
  };
  const own = { userId: BOB };
  bobs = {
    transactions: String((await Transaction.create({ ...own, ...TX, emailId: 'msg-1', transactionType: 'debit' }))._id),
    budgets: String((await Budget.create({ ...own, year: 2026, month: 6, totalBudget: 5 }))._id),
    'credit-cards': String((await new CreditCard({ ...own, ...card }).save())._id),
    alerts: String((await Alert.create({ ...own, kind: 'tip', title: 't', body: 'b' }))._id),
    senders: String((await WatchedSender.create({ ...own, value: 'bank.com', kind: 'domain', source: 'manual' }))._id),
    analyses: String(
      (await TransactionAnalysis.collection.insertOne({ ...own, analysisDate: new Date(), generatedAt: new Date() })).insertedId,
    ),
  };
  await Email.init(); // The search needs its text index.
  await Email.create({ ...own, ...email });
  await PipelineStep.collection.insertOne({ stepKey: 'classify_email', name: 'Classify', order: 1 });
});

after(() => api.stop());

/** Every endpoint the app registered, with the access its guard enforces. */
function registeredRoutes(): Map<string, Access | undefined> {
  const found = new Map<string, Access | undefined>();
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        const guard = layer.route.stack.map((l: any) => l.handle as AccessGuard).find((h: AccessGuard) => h.access);
        for (const method of Object.keys(layer.route.methods)) {
          const path = `${prefix}${layer.route.path}`.replace(/\/$/, '');
          found.set(`${method.toUpperCase()} ${path}`, guard?.access);
        }
      } else if (Array.isArray(layer.handle?.stack)) {
        walk((layer.handle as Router).stack, prefix + mountPath(layer.regexp));
      }
    }
  };
  walk((api.app as any)._router.stack, '');
  return found;
}

/** The path a router was mounted on, from the pattern Express made of it. */
const mountPath = (regexp: RegExp & { fast_slash?: boolean }) =>
  regexp.fast_slash ? '' : regexp.source.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/');

/** The path with BOB's ids in it, or ids that match nothing. */
function pathOf(route: string): string {
  const [, path] = route.split(' ');
  const family = path.split('/')[1];
  return path
    .replace(':provider', 'gmail')
    .replace(':stepKey', 'classify_email')
    .replace(':workflowId', `daily-analysis-wf-${BOB}-2026-06-01`)
    .replace(':emailId', 'msg-1')
    .replace(':userId', MEMBER)
    .replace(':id', family === 'emails' ? 'msg-1' : bobs[family]);
}

/** Queries some endpoints cannot be called without. */
const QUERY: Record<string, string> = {
  'GET /emails/search': '?q=x',
  'GET /analyses/monthly': '?year=2026&month=6',
  'GET /credit-cards/:id/payment-preview': '?amount=1',
};

function call(route: string, options?: CallOptions) {
  const [method] = route.split(' ');
  return api.call(method, pathOf(route) + (QUERY[route] ?? ''), RULES[route].body, options);
}

const routesWith = (...access: Access[]) =>
  Object.keys(RULES).filter((route) => access.includes(RULES[route].access));

test('every registered endpoint has a rule here, and the app enforces that rule', () => {
  const registered = new Map(
    [...registeredRoutes()].filter(([r]) => r.includes(' /api')).map(([r, a]) => [r.replace(' /api', ' '), a]),
  );
  assert.deepEqual([...registered.keys()].filter((r) => !RULES[r]), [], 'endpoints without a rule');
  assert.deepEqual(Object.keys(RULES).filter((r) => !registered.has(r)), [], 'rules without an endpoint');
  for (const [route, access] of registered) assert.equal(access, RULES[route].access, route);
});

test('signed out: only public endpoints answer', async () => {
  for (const route of routesWith('user', 'owner', 'admin')) {
    const { status, body } = await call(route);
    assert.equal(status, 401, route);
    assert.equal(body.error, 'Unauthorized', route);
  }
  for (const route of routesWith('public')) {
    assert.notEqual((await call(route)).status, 401, route);
  }
});

test("another tenant's resource looks like one that does not exist, and nothing changes", async () => {
  const snapshot = async () =>
    JSON.stringify(
      await Promise.all(
        [Transaction, Budget, CreditCard, Alert, WatchedSender, Email, TenantMembership].map((m) =>
          (m as mongoose.Model<any>).find(m === TenantMembership ? {} : { userId: BOB }).lean(),
        ),
      ),
    );
  const earlier = await snapshot();
  for (const route of routesWith('user', 'owner').filter((r) => /:/.test(r))) {
    const { status, body } = await call(route, { user: ALICE });
    assert.equal(status, 404, `${route} ${JSON.stringify(body)}`);
  }
  assert.equal(await snapshot(), earlier);
});

test('a member reads the shared wallet and changes nothing in it', async () => {
  for (const route of routesWith('owner')) {
    const { status, body } = await call(route, { user: MEMBER, wallet: bobWallet });
    assert.equal(status, 403, route);
    assert.equal(body.error, 'READ_ONLY_MEMBER', route);
  }
  for (const route of routesWith('user')) {
    const { status } = await call(route, { user: MEMBER, wallet: bobWallet });
    // Only the caller's own mailbox can be unlinked, and this member has none.
    const expected = route === 'DELETE /gmail/unlink/me' ? [404] : [200, 204];
    assert.ok(expected.includes(status), `${route}: ${status}`);
  }
});

test('a stranger cannot name the wallet of someone else', async () => {
  for (const route of routesWith('user', 'owner')) {
    const { status, body } = await call(route, { user: ALICE, wallet: bobWallet });
    assert.equal(status, 404, route);
    assert.equal(body.error, 'WALLET_NOT_FOUND', route);
  }
});

test('administration needs the key as well as a signed-in user', async () => {
  const headers = { 'x-admin-key': 'test-admin-key' };
  for (const route of routesWith('admin')) {
    assert.equal((await call(route, { user: BOB })).status, 403, route);
    assert.equal((await call(route, { user: BOB, headers: { 'x-admin-key': 'wrong' } })).status, 403, route);
    assert.equal((await call(route, { headers })).status, 401, route);
    const { status } = await call(route, { user: BOB, headers });
    assert.ok([200, 400, 404].includes(status), `${route}: ${status}`);
  }
});

test('an owner can use what is theirs', async () => {
  // Deletes last, so the other calls still find what they read.
  const routes = routesWith('user', 'owner').sort((a, b) => Number(a.startsWith('DELETE')) - Number(b.startsWith('DELETE')));
  for (const route of routes) {
    const { status } = await call(route, { user: BOB });
    assert.ok(![401, 403].includes(status) || route === 'POST /pipeline/run/:emailId', `${route}: ${status}`);
  }
  assert.equal(await Transaction.countDocuments({ _id: bobs.transactions }), 0);
  assert.equal(await GmailAccount.countDocuments({}), 0);
});

test('a workflow of a tenant is visible to that tenant only', async () => {
  const { status } = await api.call('GET', `/workflows/email-processing-${BOB}-x`, undefined, { user: ALICE });
  assert.equal(status, 404);
  const pipeline = await api.call('POST', '/workflows/pipeline-agent-msg-1/cancel', undefined, { user: ALICE });
  assert.equal(pipeline.status, 404);
});
