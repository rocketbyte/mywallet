/**
 * The real API over HTTP and an in-memory database. Only the sign-in is replaced: the
 * `x-test-user` header holds the id of the caller, who owns the tenant whose primary
 * user they are.
 */
import './test-env';
import 'reflect-metadata';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../../app';
import type { AuthUser } from '../../auth';
import { UnauthorizedError } from '../../http/errors';
import { Tenant } from '../../../../temporal-workflows/src/models';

export interface CallOptions {
  user?: string;
  wallet?: string;
  headers?: Record<string, string>;
}

export interface CallResult {
  status: number;
  body: any;
  headers: Headers;
}

export interface TestApi {
  app: Express;
  base: string;
  call(method: string, path: string, body?: unknown, options?: CallOptions): Promise<CallResult>;
  stop(): Promise<void>;
}

async function signIn(id: string | undefined): Promise<AuthUser> {
  if (!id) throw new UnauthorizedError('Missing Bearer token');
  const tenant = mongoose.isValidObjectId(id) ? await Tenant.findOne({ primaryUserId: id }).lean() : null;
  return {
    id,
    authUid: `uid-${id}`,
    provider: 'firebase',
    tenantId: tenant ? String(tenant._id) : `own-${id}`,
    dataOwnerId: id,
  };
}

export async function startTestApi(): Promise<TestApi> {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const app = createApp({ verifier: { verify: (req) => signIn(req.header('x-test-user')) } });
  const server = await new Promise<Server>((resolve) => {
    const listening: Server = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  return {
    app,
    base,
    async call(method, path, body, { user, wallet, headers } = {}) {
      const res = await fetch(base + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(user && { 'x-test-user': user }),
          ...(wallet && { 'x-wallet-id': wallet }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      const isJson = res.headers.get('content-type')?.includes('application/json');
      return { status: res.status, body: isJson ? JSON.parse(text) : text, headers: res.headers };
    },
    async stop() {
      server.close();
      server.closeAllConnections();
      await mongoose.disconnect();
      await mongod.stop();
    },
  };
}
