import type { Request, Response } from 'express';
import { getDataOwnerId, isBudgetHidden } from '../auth';
import { InsightsService } from '../services/insights.service';
import { MonthlyExpensesService } from '../services/monthly-expenses.service';
import type { InsightsFilters } from '../types/insights.types';

export class InsightsController {
  private service = new InsightsService();
  private monthlyExpenses = new MonthlyExpensesService();

  async getSummary(req: Request, res: Response, { query }: { query: InsightsFilters }) {
    res.json(await this.service.getSummary(getDataOwnerId(req), query, { budgetHidden: isBudgetHidden(req) }));
  }

  async getMonthlyExpenses(req: Request, res: Response, { query }: { query: { month?: string } }) {
    res.json(await this.monthlyExpenses.get(getDataOwnerId(req), query.month));
  }
}
