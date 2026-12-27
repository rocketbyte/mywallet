import type { Request, Response } from 'express';
import type { z } from 'zod';
import { SenderService } from '../services/sender.service';
import { getDataOwnerId } from '../auth';
import { NotFoundError, ValidationError } from '../http/errors';
import type { AddSenderSchema } from '../types/sender.types';

export class SenderController {
  private service = new SenderService();

  async getSenders(req: Request, res: Response) {
    res.json({ senders: await this.service.list(getDataOwnerId(req)) });
  }

  async addSender(req: Request, res: Response, { body }: { body: z.output<typeof AddSenderSchema> }) {
    const sender = await this.service.add(getDataOwnerId(req), body.value, body.source);
    if (!sender) {
      const message = 'must be an email address or a domain';
      throw new ValidationError(`value: ${message}`, [{ field: 'value', message }]);
    }
    res.status(201).json({ sender });
  }

  async removeSender(req: Request, res: Response, { params }: { params: { id: string } }) {
    const removed = await this.service.remove(getDataOwnerId(req), params.id);
    if (!removed) throw new NotFoundError('Watched sender');
    res.json({ message: 'Watched sender removed' });
  }
}
