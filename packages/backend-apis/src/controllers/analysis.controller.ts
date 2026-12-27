import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AnalysisService } from '../services/analysis.service';
import { MonthlyAnalysisService } from '../services/monthly-analysis.service';
import { syncAnalysisSchedules } from '../services/analysis-schedule.service';
import { getDataOwnerId } from '../auth';
import { NotFoundError } from '../http/errors';
import type {
  AnalysisListQuery,
  MonthlyAnalysisQuery,
  RunAnalysisSchema,
  RunMonthlyAnalysisSchema,
} from '../types/analysis.types';

export class AnalysisController {
  private service = new AnalysisService();
  private monthlyService = new MonthlyAnalysisService();

  async list(req: Request, res: Response, { query }: { query: z.output<typeof AnalysisListQuery> }) {
    res.json(await this.service.list(getDataOwnerId(req), query));
  }

  async getLatest(req: Request, res: Response) {
    const userId = getDataOwnerId(req);
    const analysis = await this.service.getLatest(userId);
    // Lazy schedule registration: first time a tenant opens insights, make
    // sure their nightly Schedule exists. Fire-and-forget — idempotent and
    // never blocks the response.
    syncAnalysisSchedules(userId);
    if (!analysis) return res.status(204).end();
    res.json({ analysis });
  }

  async getById(req: Request, res: Response, { params }: { params: { id: string } }) {
    const analysis = await this.service.getById(getDataOwnerId(req), params.id);
    if (!analysis) throw new NotFoundError('Analysis');
    res.json({ analysis });
  }

  async runNow(req: Request, res: Response, { body }: { body: z.output<typeof RunAnalysisSchema> }) {
    const userId = getDataOwnerId(req);
    const result = await this.service.runNow(userId, body.analysisDate);
    syncAnalysisSchedules(userId);
    res.status(202).json(result);
  }

  async getLatestMonthly(req: Request, res: Response) {
    const userId = getDataOwnerId(req);
    const analysis = await this.monthlyService.getLatest(userId);
    // Ensure the tenant's analysis schedules exist as a pair (daily + the
    // monthly note that runs 10 min after it). Idempotent, fire-and-forget.
    syncAnalysisSchedules(userId);
    if (!analysis) return res.status(204).end();
    res.json({ analysis });
  }

  async getMonthly(req: Request, res: Response, { query }: { query: z.output<typeof MonthlyAnalysisQuery> }) {
    const analysis = await this.monthlyService.getByMonth(getDataOwnerId(req), query.year, query.month);
    if (!analysis) return res.status(204).end();
    res.json({ analysis });
  }

  async runMonthly(
    req: Request,
    res: Response,
    { body }: { body: z.output<typeof RunMonthlyAnalysisSchema> },
  ) {
    const userId = getDataOwnerId(req);
    const result = await this.monthlyService.runNow(userId, body.year, body.month);
    syncAnalysisSchedules(userId);
    res.status(202).json(result);
  }
}
