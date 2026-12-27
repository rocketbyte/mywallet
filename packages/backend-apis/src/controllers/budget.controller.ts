import type { Request, Response } from 'express';
import { BudgetService } from '../services/budget.service';
import { getDataOwnerId, isBudgetHidden } from '../auth';
import { NotFoundError } from '../http/errors';
import type { UpdateBudgetInput, UpsertBudgetInput } from '../types/budget.types';
import { maskBudgetForMember } from '../utils/budget-visibility';

export class BudgetController {
  private service = new BudgetService();

  async getCurrentBudget(req: Request, res: Response) {
    const budget = await this.service.getCurrent(getDataOwnerId(req));
    res.json({ budget: budget && isBudgetHidden(req) ? maskBudgetForMember(budget) : budget });
  }

  async upsertBudget(req: Request, res: Response, { body }: { body: UpsertBudgetInput }) {
    res.status(201).json({ budget: await this.service.upsert(getDataOwnerId(req), body) });
  }

  async updateBudget(
    req: Request,
    res: Response,
    { params, body }: { params: { id: string }; body: UpdateBudgetInput },
  ) {
    const budget = await this.service.update(getDataOwnerId(req), params.id, body);
    if (!budget) throw new NotFoundError('Budget');
    res.json({ budget });
  }
}
