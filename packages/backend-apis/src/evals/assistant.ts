/** Asks the assistant the evaluation questions and scores its answers in code. */
import { mentionsAmount, unsuppliedFigures } from '../../../temporal-workflows/src/shared/figures';
import type { Question, Turn } from './questions';

interface Event {
  type: string;
  text?: string;
  message?: string;
  output?: unknown;
  transaction?: object;
}

export interface QuestionResult {
  id: string;
  tokensIn: number;
  /** Empty when the answer is right. */
  problems: string[];
}

export interface AssistantRun {
  ask: (request: { userId: string; message: string; history?: Turn[] }) => AsyncIterable<Event>;
  userId: string;
  questions: Question[];
  /** Input tokens used since the last call. */
  takeTokens: () => number | Promise<number>;
}

export async function runAssistant({ ask, userId, questions, takeTokens }: AssistantRun): Promise<QuestionResult[]> {
  const results: QuestionResult[] = [];
  for (const question of questions) {
    const { id, message, history } = question;
    const events: Event[] = [];
    try {
      for await (const event of ask({ userId, message, history })) events.push(event);
    } catch (error) {
      events.push({ type: 'error', message: (error as Error).message });
    }
    results.push({ id, tokensIn: await takeTokens(), problems: problemsOf(question, events) });
  }
  return results;
}

function problemsOf({ message, history, figures = [], proposal }: Question, events: Event[]): string[] {
  const of = (type: string) => events.filter((event) => event.type === type);
  const answer = of('delta').map((event) => event.text).join('');
  const results = of('tool_result').map((event) => event.output);
  const problems = of('error').map((event) => `error: ${event.message}`);

  for (const figure of figures) {
    if (!mentionsAmount(JSON.stringify(results), figure)) problems.push(`no tool returned ${figure}`);
    if (!mentionsAmount(answer, figure) && !mentionsAmount(answer, Math.round(figure))) problems.push(`the answer lacks ${figure}`);
  }
  if (!answer.trim()) problems.push('no answer');
  for (const figure of unsuppliedFigures(answer, [results, message, history])) problems.push(`invented ${figure}`);

  const proposed = of('proposal').map((event) => event.transaction as Record<string, unknown>);
  if (!proposal && proposed.length > 0) problems.push('proposed a transaction nobody reported');
  for (const [field, value] of Object.entries(proposal ?? {})) {
    const actual = proposed[0]?.[field];
    if (actual !== value) problems.push(`proposed ${field} ${JSON.stringify(actual)} instead of ${String(value)}`);
  }
  return problems;
}

export function summarize(results: QuestionResult[]) {
  return {
    score: results.filter(({ problems }) => problems.length === 0).length,
    of: results.length,
    tokensIn: results.reduce((sum, { tokensIn }) => sum + tokensIn, 0),
  };
}
