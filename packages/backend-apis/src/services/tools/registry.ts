import type { TransactionQueries } from '../../queries/transaction-queries';
import { getBudget, getCreditCards, getInsights, type BudgetReader, type CardReader, type InsightsReader } from './account.tools';
import { analyzeTransactions } from './analyze-transactions.tool';
import type { Tool } from './define-tool';
import { findTransactions } from './find-transactions.tool';

export interface ToolSources {
  transactions: TransactionQueries;
  insights: InsightsReader;
  budgets: BudgetReader;
  cards: CardReader;
}

/** Every tool there is. Whoever offers them chooses which. */
export function createTools({ transactions, insights, budgets, cards }: ToolSources): Tool[] {
  return [
    findTransactions(transactions),
    analyzeTransactions(transactions),
    getInsights(insights),
    getBudget(budgets),
    getCreditCards(cards),
  ];
}
