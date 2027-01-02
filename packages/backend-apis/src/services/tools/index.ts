/** The tools with the figures of this application: the one place where the two meet. */
import 'reflect-metadata';
import { container } from 'tsyringe';
import { monthOf } from '../../../../temporal-workflows/src/shared/calendar';
import { monthTotals } from '../../../../temporal-workflows/src/shared/money';
import { registerQueries } from '../../queries/register';
import { TRANSACTION_QUERIES, type TransactionQueries } from '../../queries/transaction-queries';
import { BudgetService } from '../budget.service';
import { CreditCardService } from '../credit-card.service';
import { InsightsService } from '../insights.service';
import type { Tool } from './define-tool';
import { todayIn } from './filters';
import { createTools } from './registry';

const scope = container.createChildContainer();
registerQueries(scope);
const budgets = new BudgetService();

export const TOOLS: readonly Tool[] = createTools({
  transactions: scope.resolve<TransactionQueries>(TRANSACTION_QUERIES),
  insights: new InsightsService(),
  cards: new CreditCardService(),
  budgets: {
    getCurrent: (userId) => budgets.getCurrent(userId),
    async spentThisMonth(wallet) {
      const { year, month } = monthOf(todayIn(wallet));
      return (await monthTotals(wallet, year, month)).expenses;
    },
  },
});
