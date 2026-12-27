import { z } from 'zod';
import { ALERT_KINDS } from '../../../temporal-workflows/src/models/alert.model';

export interface AlertDTO {
  id: string;
  userId: string;
  kind?: string;
  title?: string;
  body?: string;
  read: boolean;
  readAt?: Date;
  createdAt: Date;
}

export const CreateAlertSchema = z.object({
  kind: z.enum(ALERT_KINDS),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
});

export type CreateAlertInput = z.output<typeof CreateAlertSchema>;
