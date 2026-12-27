import { z } from 'zod';
import { emailAddress } from '../http/schemas';

export const ConnectSchema = z.object({
  email: emailAddress,
  provider: z.string().trim().toLowerCase().min(1).max(20),
});

export const CallbackParams = z.object({ provider: z.string().min(1).max(20) });

/** What the provider adds to the return address. Repeated parameters are refused. */
export const CallbackQuery = z.object({
  code: z.string().min(1).max(2048).optional(),
  state: z.string().min(1).max(2048).optional(),
  error: z.string().max(200).optional(),
});

export type UserRole = 'admin' | 'guest';

/** UI languages the system supports. Extend here as new locales are added. */
const SUPPORTED_LANGUAGES = ['en', 'es'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/** UI color themes the system supports. */
const SUPPORTED_THEMES = ['light', 'dark'] as const;
export type Theme = (typeof SUPPORTED_THEMES)[number];

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (SUPPORTED_THEMES as readonly string[]).includes(value);
}

/** Alert kinds that carry a per-account on/off preference. */
export const ALERT_PREFERENCE_KEYS = [
  'overBudget', 'largeTransaction', 'lowBalance', 'weeklySummary',
] as const;
export type AlertPreferenceKey = (typeof ALERT_PREFERENCE_KEYS)[number];

const AlertPreferencesPatch = z
  .object({
    overBudget: z.boolean(),
    largeTransaction: z.boolean(),
    lowBalance: z.boolean(),
    weeklySummary: z.boolean(),
  } satisfies Record<AlertPreferenceKey, z.ZodBoolean>)
  .partial();

/** Fully-resolved preferences as returned to clients (every key present). */
export type AlertPreferencesDTO = Record<AlertPreferenceKey, boolean>;

/**
 * Resolve a stored (possibly partial/absent) preferences object into a full DTO
 * where every key is present. An unset key defaults to `true` — the switches
 * default on.
 */
export function resolveAlertPreferences(
  stored: Partial<Record<AlertPreferenceKey, unknown>> | null | undefined,
): AlertPreferencesDTO {
  const out = {} as AlertPreferencesDTO;
  for (const key of ALERT_PREFERENCE_KEYS) {
    out[key] = stored?.[key] !== false;
  }
  return out;
}

/** Any subset of the preferences; what is left out keeps its stored value. */
export const UpdateMeSchema = z
  .object({
    language: z.enum(SUPPORTED_LANGUAGES).optional(),
    theme: z.enum(SUPPORTED_THEMES).optional(),
    alertPreferences: AlertPreferencesPatch.optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'No updatable fields provided',
  });

export type UpdateMeInput = z.output<typeof UpdateMeSchema>;

export interface MeDTO {
  id: string;
  email: string;
  displayName?: string;
  emailVerified: boolean;
  provider: string;
  identities: { provider: string; subject: string; linkedAt?: Date }[];
  lastLoginAt?: Date;
  createdAt: Date;
  tenantId?: string;
  role: UserRole;
  /**
   * Preferred UI language ('en' | 'es'). Absent when the user has never
   * chosen one — clients fall back to the device locale, then English.
   */
  language?: Language;
  /**
   * Preferred UI color theme ('light' | 'dark'). Absent when the user has
   * never chosen one — clients render light (the dark switch defaults off).
   */
  theme?: Theme;
  /**
   * Per-account alert on/off flags, fully resolved: every key is present, with
   * an unset stored preference reported as `true` (switches default on).
   */
  alertPreferences: AlertPreferencesDTO;
}
