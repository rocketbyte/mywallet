import type { Request, Response } from 'express';
import { AlertService } from '../services/alert.service';
import { getDataOwnerId } from '../auth';
import { NotFoundError } from '../http/errors';
import type { CreateAlertInput } from '../types/alert.types';

export class AlertController {
  private service = new AlertService();

  async getAlerts(req: Request, res: Response) {
    res.json({ alerts: await this.service.list(getDataOwnerId(req)) });
  }

  async createAlert(req: Request, res: Response, input: { body: CreateAlertInput }) {
    const alert = await this.service.create(getDataOwnerId(req), input.body);
    res.status(201).json({ alert });
  }

  async markAlertRead(req: Request, res: Response, { params }: { params: { id: string } }) {
    const alert = await this.service.markRead(getDataOwnerId(req), params.id);
    if (!alert) throw new NotFoundError('Alert');
    res.json({ alert });
  }

  async deleteAlert(req: Request, res: Response, { params }: { params: { id: string } }) {
    if (!(await this.service.delete(getDataOwnerId(req), params.id))) throw new NotFoundError('Alert');
    res.json({ message: 'Alert deleted' });
  }
}
