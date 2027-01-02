/**
 * What a tool is, for whoever offers it: the chat today, other agents later. A tool knows
 * neither, nor the database. It does not think: it checks its input, asks for the figures
 * and returns them.
 */
import { z } from 'zod';
import { InvalidQueryError, QueryTooLargeError, type Wallet } from '../../queries/transaction-queries';

export interface ToolContext {
  /** Always from the server, never from the model. */
  wallet: Wallet;
  /** A member of a shared wallet may not. */
  canSeeBudget: boolean;
}

/** What was wrong with the call, in words the caller can act on. */
export class ToolInputError extends Error {}

export interface JsonProperty {
  type?: string;
  enum?: unknown[];
  items?: JsonProperty;
  description?: string;
}

export interface JsonSchema {
  type: 'object';
  properties: Record<string, JsonProperty>;
  required?: string[];
}

export interface Tool {
  name: string;
  description: string;
  /** False for one that can change something. */
  readOnly: boolean;
  inputSchema: JsonSchema;
  run(context: ToolContext, args: Record<string, unknown>): Promise<Record<string, unknown>>;
}

interface Definition<I extends z.ZodObject, O extends z.ZodObject> {
  name: string;
  description: string;
  /** Strict, so that a filter that does not exist is an error and not a wrong answer. */
  input: I;
  /** Strict, so that nothing gets out that is not listed. */
  output: O;
  run: (context: ToolContext, input: z.output<I>) => Promise<z.input<O>>;
}

/** A tool that only reads. */
export function defineTool<I extends z.ZodObject, O extends z.ZodObject>({ name, description, input, output, run }: Definition<I, O>): Tool {
  const inputSchema = schemaOf(input);
  return {
    name,
    description,
    readOnly: true,
    inputSchema,
    async run(context, args) {
      const { success, data, error } = input.safeParse(tidy(args, inputSchema));
      if (!success) {
        throw new ToolInputError(error.issues.map(({ path, message }) => [path.join('.'), message].filter(Boolean).join(' ')).join('; '));
      }
      try {
        return output.parse(await run(context, data));
      } catch (error) {
        if (error instanceof InvalidQueryError || error instanceof QueryTooLargeError) throw new ToolInputError(error.message);
        throw error;
      }
    },
  };
}

/** Only what helps to fill it in: the rest is checked here, and would cost tokens in every message. */
function schemaOf(input: z.ZodObject): JsonSchema {
  const { properties = {}, required } = z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }) as unknown as JsonSchema;
  const brief = ({ type, enum: values, items, description }: JsonProperty): JsonProperty => ({
    ...(type && { type }),
    ...(values && { enum: values }),
    ...(items && { items: brief(items) }),
    ...(description && { description }),
  });
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(properties).map(([name, property]) => [name, brief(property)])),
    ...(required?.length && { required }),
  };
}

/**
 * Models fill what they do not use with null or nothing, and write numbers as text. Those
 * have one meaning, and refusing them would cost another call. Nothing else is guessed.
 */
function tidy(args: Record<string, unknown>, { properties }: JsonSchema): Record<string, unknown> {
  const isNothing = (value: unknown) => value === null || value === '' || (typeof value === 'object' && Object.keys(value).length === 0);
  return Object.fromEntries(
    Object.entries(args)
      .filter(([, value]) => !isNothing(value))
      .map(([name, value]) => {
        const type = Object.hasOwn(properties, name) ? properties[name].type : undefined;
        if (typeof value !== 'string') return [name, value];
        if ((type === 'number' || type === 'integer') && /^\d+(\.\d+)?$/.test(value)) return [name, Number(value)];
        if (type === 'boolean' && /^(true|false)$/.test(value)) return [name, value === 'true'];
        return [name, type === 'array' ? [value] : value];
      }),
  );
}
