import type { Request, Response } from 'express';
import { TransactionService } from '../services/transaction.service';
import { SpendingService } from '../services/spending.service';
import { getDataOwnerId, isBudgetHidden } from '../auth';
import { NotFoundError } from '../http/errors';
import type {
  BalanceFilters,
  CreateTransactionInput,
  TransactionFilters,
  UpdateTransactionInput,
} from '../types/transaction.types';

export class TransactionController {
  private service = new TransactionService();
  private spending = new SpendingService();

  async getTransactions(req: Request, res: Response, { query }: { query: TransactionFilters }) {
    res.json(await this.service.list(getDataOwnerId(req), query));
  }

  getCategories(_req: Request, res: Response) {
    res.json({ categories: this.service.listCategories() });
  }

  async createTransaction(req: Request, res: Response, { body }: { body: CreateTransactionInput }) {
    res.status(201).json({ transaction: await this.service.create(getDataOwnerId(req), body) });
  }

  async getTransactionById(req: Request, res: Response, { params }: { params: { id: string } }) {
    const transaction = await this.service.getById(getDataOwnerId(req), params.id);
    if (!transaction) throw new NotFoundError('Transaction');
    res.json({ transaction });
  }

  async updateTransaction(
    req: Request,
    res: Response,
    { params, body }: { params: { id: string }; body: UpdateTransactionInput },
  ) {
    const transaction = await this.service.update(getDataOwnerId(req), params.id, body);
    if (!transaction) throw new NotFoundError('Transaction');
    res.json({ transaction });
  }

  async deleteTransaction(req: Request, res: Response, { params }: { params: { id: string } }) {
    const deleted = await this.service.delete(getDataOwnerId(req), params.id);
    if (!deleted) throw new NotFoundError('Transaction');
    res.json({ message: 'Transaction deleted' });
  }

  async getFixedExpensesSummary(req: Request, res: Response) {
    res.json(await this.spending.getFixedExpensesSummary(getDataOwnerId(req)));
  }

  async getSpendingPace(req: Request, res: Response) {
    const pace = await this.spending.getSpendingPace(getDataOwnerId(req));
    // Members of a wallet that hides budget values get the pace status
    // and spend-derived figures, but every budget-derived number is
    // nulled — any of them would let the budget be back-derived.
    if (isBudgetHidden(req)) {
      return res.json({
        ...pace,
        variableBudget: null,
        expectedDailyAverage: null,
        variancePct: null,
        safeToSpendRemaining: null,
        safeToSpendPerDay: null,
        budgetHidden: true,
      });
    }
    res.json(pace);
  }

  async getBalance(req: Request, res: Response, { query }: { query: BalanceFilters }) {
    res.json(await this.spending.getBalance(getDataOwnerId(req), query));
  }
}
