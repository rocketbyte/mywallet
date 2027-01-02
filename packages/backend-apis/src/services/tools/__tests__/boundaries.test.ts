/** That lint refuses an import that would tie the assistant to the database. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';

const RULE = '@typescript-eslint/no-restricted-imports';
const ROOT = resolve(__dirname, '../../../../../..');

async function isRefused(file: string, code: string): Promise<boolean> {
  const config = (await new ESLint({ cwd: ROOT }).calculateConfigForFile(resolve(ROOT, 'packages/backend-apis/src', file))) as Linter.Config;
  const rule = config.rules?.[RULE] ?? 'off';
  const found = new Linter().verify(code, {
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { [RULE]: rule },
  });
  return found.length > 0;
}

test('each side refuses the other, and accepts its own', async () => {
  const cases: [string, string, boolean][] = [
    ['services/tools/find-transactions.tool.ts', "import mongoose from 'mongoose';", true],
    ['services/tools/find-transactions.tool.ts', "import { Transaction } from '../../../../temporal-workflows/src/models';", true],
    ['services/tools/find-transactions.tool.ts', "import { round2 } from '../../../../temporal-workflows/src/shared/money';", true],
    ['services/tools/find-transactions.tool.ts', "import OpenAI from 'openai';", true],
    ['services/tools/find-transactions.tool.ts', "import { Router } from 'express';", true],
    ['services/tools/find-transactions.tool.ts', "import { z } from 'zod';", false],
    ['queries/transaction-queries.ts', "import mongoose from 'mongoose';", true],
    ['services/chat/chat.service.ts', "import { User } from '../../../../temporal-workflows/src/models';", true],
    ['services/chat/chat.service.ts', "import OpenAI from 'openai';", false],
    ['queries/mongo-transaction-queries.ts', "import { TOOLS } from '../services/tools';", true],
    ['queries/mongo-transaction-queries.ts', "import mongoose from 'mongoose';", false],
  ];
  for (const [file, code, expected] of cases) assert.equal(await isRefused(file, code), expected, `${file}: ${code}`);
});
