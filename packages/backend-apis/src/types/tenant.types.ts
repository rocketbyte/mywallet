import { z } from 'zod';
import { MAX_AMOUNT, currencyCode, emailAddress, objectId } from '../http/schemas';
import { isTimezone } from '../../../temporal-workflows/src/shared/calendar';
import type { TenantInterface, UserInterface } from '../../../temporal-workflows/src/models';

export type TenantType = 'individual' | 'business';

export type TenantShape = Pick<
  TenantInterface,
  '_id' | 'primaryUserId' | 'type' | 'name' | 'currency' | 'timezone' | 'budgetLimit' | 'notificationsEnabled' | 'emailSyncEnabled' | 'showBudgetToMembers'
>;

export type UserShape = Pick<UserInterface, '_id' | 'email' | 'displayName'>;

export interface TenantMemberDTO {
  id: string;
  email: string;
  displayName?: string;
  role: 'owner' | 'member';
  joinedAt?: string;
  /** @deprecated use role === 'owner' */
  isPrimary: boolean;
}

export interface TenantDTO {
  id: string;
  type: TenantType;
  name?: string;
  primaryUserId: string;
  currency: string;
  /** IANA name. Every day and month of the tenant starts and ends in it. */
  timezone: string;
  /** True until the owner sets one; the server's default applies meanwhile. */
  timezoneIsDefault: boolean;
  /** Null when budget values are hidden from the requesting member. */
  budgetLimit: number | null;
  notificationsEnabled: boolean;
  emailSyncEnabled: boolean;
  showBudgetToMembers: boolean;
  members: TenantMemberDTO[];
}

export const UpdateTenantSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    type: z.enum(['individual', 'business']),
    currency: currencyCode,
    timezone: z.string().max(64).refine(isTimezone, 'must be an IANA timezone, such as America/Santo_Domingo'),
    budgetLimit: z.number().min(0).max(MAX_AMOUNT),
    notificationsEnabled: z.boolean(),
    emailSyncEnabled: z.boolean(),
    showBudgetToMembers: z.boolean(),
  })
  .partial();

export type UpdateTenantInput = z.output<typeof UpdateTenantSchema>;

export const AddMemberSchema = z.object({
  email: emailAddress,
});

export type AddMemberInput = z.output<typeof AddMemberSchema>;

export const MemberParams = z.object({ userId: objectId });

/** One wallet the caller can act in — own wallet or an active membership. */
export interface WalletDTO {
  id: string;
  name?: string;
  ownerName?: string;
  role: 'owner' | 'member';
  budgetHidden: boolean;
}
