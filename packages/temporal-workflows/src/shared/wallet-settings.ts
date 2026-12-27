import { isValidObjectId } from 'mongoose';
import { Tenant } from '../models/tenant.model';
import { dayOf, isTimezone, type Day } from './calendar';

/** What every calculation for a tenant depends on, besides its transactions. */
export interface WalletSettings {
  /** The data owner. */
  userId: string;
  /** Totals add amounts in this currency only. */
  currency: string;
  timezone: string;
}

export const DEFAULT_CURRENCY = 'USD';

/** The timezone of tenants that have not chosen one. */
export function defaultTimezone(): string {
  const configured = process.env.DEFAULT_TENANT_TZ;
  return configured && isTimezone(configured) ? configured : 'UTC';
}

export async function walletSettings(userId: string): Promise<WalletSettings> {
  const tenant = isValidObjectId(userId)
    ? await Tenant.findOne({ primaryUserId: userId }).select('currency timezone').lean()
    : null;
  return {
    userId,
    // Stored in any case before it was validated.
    currency: tenant?.currency?.toUpperCase() ?? DEFAULT_CURRENCY,
    timezone: tenant?.timezone ?? defaultTimezone(),
  };
}

export function today(wallet: Pick<WalletSettings, 'timezone'>): Day {
  return dayOf(new Date(), wallet.timezone);
}
