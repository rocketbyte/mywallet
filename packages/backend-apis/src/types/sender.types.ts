import { z } from 'zod';
import type { WatchedSenderKind, WatchedSenderSource } from '../../../temporal-workflows/src/models';

export interface WatchedSenderDTO {
  id: string;
  value: string;
  kind: WatchedSenderKind;
  source: WatchedSenderSource;
  createdAt: Date;
}

/** `backfill` is reserved for the backfill script, so a caller cannot send it. */
export const AddSenderSchema = z.object({
  value: z.string().trim().min(1).max(254),
  source: z.enum(['manual', 'onboarding']).optional(),
});

export type CallerSenderSource = NonNullable<z.output<typeof AddSenderSchema>['source']>;
