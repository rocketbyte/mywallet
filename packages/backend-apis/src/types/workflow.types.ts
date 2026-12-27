import { z } from 'zod';
import { instant } from '../http/schemas';

export const WorkflowParams = z.object({ workflowId: z.string().min(1).max(300) });

export const StartEmailProcessingSchema = z.object({
  searchQuery: z.string().trim().min(1).max(500),
  maxResults: z.number().int().min(1).max(500).optional(),
  afterDate: instant.transform((value) => new Date(value)).optional(),
});

export const PipelineEmailParams = z.object({ emailId: z.string().min(1).max(200) });

export const PipelineStepParams = z.object({
  stepKey: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/, 'must be a step key'),
});

export const PipelineStepSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000),
    order: z.number().int().min(0).max(1000),
    systemPrompt: z.string().min(1).max(20_000),
    userPromptTemplate: z.string().min(1).max(20_000),
    model: z.string().trim().min(1).max(120),
    temperature: z.number().min(0).max(2),
    maxTokens: z.number().int().min(1).max(32_000),
    isActive: z.boolean(),
  })
  .partial()
  .refine((step) => Object.values(step).some((value) => value !== undefined), {
    message: 'At least one field must be provided for update',
  });
