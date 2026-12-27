import type { Request, Response } from 'express';
import { getDataOwnerId, isBudgetHidden } from '../auth';
import { InsightsService } from '../services/insights.service';
import type { InsightsFilters } from '../types/insights.types';

export class InsightsController {
  private service = new InsightsService();

  async getSummary(req: Request, res: Response, { query }: { query: InsightsFilters }) {
    res.json(await this.service.getSummary(getDataOwnerId(req), query, { budgetHidden: isBudgetHidden(req) }));
  }
}
