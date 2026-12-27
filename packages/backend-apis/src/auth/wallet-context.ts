import type { Request, Response, NextFunction } from 'express';
import { isValidObjectId } from 'mongoose';
import { Tenant, TenantMembership } from '../../../temporal-workflows/src/models';
import { NotFoundError } from '../http/errors';

export const WALLET_HEADER = 'x-wallet-id';

export type WalletRole = 'owner' | 'member';

declare module 'express-serve-static-core' {
  interface Request {
    /** Role of the caller within the acting wallet for this request. */
    walletRole?: WalletRole;
    /** True when the acting wallet hides budget values from members. */
    walletBudgetHidden?: boolean;
  }
}

const WALLET_NOT_FOUND = () => new NotFoundError('Wallet', 'WALLET_NOT_FOUND');

/**
 * Resolves the acting wallet for the request from the `X-Wallet-Id` header.
 *
 * - Header absent or equal to the caller's own tenant: they act as its owner, unless
 *   their account points at a wallet that someone else owns.
 * - Header names another tenant: requires an active TenantMembership,
 *   otherwise 404 (non-shared wallets are invisible). On success the
 *   request runs with a *cloned* req.user repointed at the acting wallet
 *   (the resolver caches AuthUser across requests — mutating it would leak
 *   member context into unrelated requests).
 *
 * Members are read-only: routes that change a wallet declare the `owner` access.
 */
export async function walletContext(req: Request, _res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) return next();
  const walletId = req.header(WALLET_HEADER)?.trim() || user.tenantId;
  const isOwnWallet = walletId === user.tenantId;

  if (isOwnWallet && (user.dataOwnerId ?? user.id) === user.id) {
    req.walletRole = 'owner';
    return next();
  }

  try {
    if (!isOwnWallet) {
      if (!isValidObjectId(walletId)) return next(WALLET_NOT_FOUND());
      const isMember = await TenantMembership.exists({
        tenantId: walletId,
        userId: user.id,
        status: 'active',
      });
      if (!isMember) return next(WALLET_NOT_FOUND());
    }
    const tenant = await Tenant.findById(walletId).lean();
    if (!tenant) return next(WALLET_NOT_FOUND());

    req.user = {
      ...user,
      tenantId: String(tenant._id),
      dataOwnerId: String(tenant.primaryUserId),
    };
    req.walletRole = 'member';
    req.walletBudgetHidden = tenant.showBudgetToMembers === false;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function getWalletRole(req: Request): WalletRole {
  return req.walletRole ?? 'owner';
}

export function isMemberContext(req: Request): boolean {
  return getWalletRole(req) === 'member';
}

/** True when budget values must be masked: member context + wallet hides them. */
export function isBudgetHidden(req: Request): boolean {
  return isMemberContext(req) && req.walletBudgetHidden === true;
}
