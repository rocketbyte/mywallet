import { z } from 'zod';
import { emailAddress, objectId } from '../http/schemas';

/** Only what Pub/Sub sends that is used; the rest is Google's to change. */
export const PubSubMessageSchema = z.object({
  message: z.object({
    data: z.string().max(10_000),
    publishTime: z.string().max(40).optional(),
  }),
});

/** What `data` holds. Gmail sends the history id as a number. */
export const GmailNotificationSchema = z.object({
  emailAddress: z.string().trim().min(3).max(254),
  historyId: z.union([z.string().min(1).max(30), z.number()]).transform(String),
});

export const LinkGmailSchema = z.object({
  userId: objectId,
  email: emailAddress,
  refreshToken: z.string().min(1).max(2048),
  pubSubTopicName: z.string().min(1).max(300).optional(),
});

export const GmailUserParams = z.object({ userId: objectId });
