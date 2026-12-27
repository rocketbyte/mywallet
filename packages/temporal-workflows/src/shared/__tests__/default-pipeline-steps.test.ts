/**
 * The seeded prompts use only variables the code supplies, and stay short.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/default-pipeline-steps.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PIPELINE_STEPS } from '../default-pipeline-steps';

const EMAIL = ['email_from', 'email_date', 'email_subject', 'email_body'];
const FACTS = ['language', 'facts_json'];

/** The variables of each prompt, and the characters it had before it was rewritten. */
const STEPS: Record<string, { variables: string[]; before: number }> = {
  classify_email: { variables: EMAIL, before: 1_841 },
  extract_transaction: { variables: ['transaction_type', ...EMAIL], before: 4_395 },
  store_transaction: { variables: [], before: 84 },
  analyze_day: { variables: FACTS, before: 3_631 },
  analyze_month: { variables: FACTS, before: 4_795 },
};

test('there is a prompt for each step', () => {
  assert.deepEqual(DEFAULT_PIPELINE_STEPS.map((step) => step.stepKey), Object.keys(STEPS));
});

for (const { stepKey, systemPrompt, userPromptTemplate } of DEFAULT_PIPELINE_STEPS) {
  test(`${stepKey}: known variables, the instructions free of data, shorter than before`, () => {
    const { variables, before } = STEPS[stepKey];
    const used = [...userPromptTemplate.matchAll(/\{\{(\w+)\}\}/g)].map(([, name]) => name);
    assert.deepEqual(used.sort(), [...variables].sort());
    assert.doesNotMatch(systemPrompt, /\{\{/, 'instructions that never change can be cached');
    assert.ok(systemPrompt.length + userPromptTemplate.length < before);
  });
}
