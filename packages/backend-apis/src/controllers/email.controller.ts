import type { Request, Response } from 'express';
import type { z } from 'zod';
import { EmailService } from '../services/email.service';
import { getDataOwnerId } from '../auth';
import { NotFoundError } from '../http/errors';
import type { EmailListQuery, EmailSearchQuery } from '../types/email.types';

export class EmailController {
  private service = new EmailService();

  async getAllEmails(req: Request, res: Response, { query }: { query: z.output<typeof EmailListQuery> }) {
    const userId = getDataOwnerId(req);
    res.json({ userId, ...(await this.service.list(userId, query)) });
  }

  async getEmailById(req: Request, res: Response, { params }: { params: { id: string } }) {
    const userId = getDataOwnerId(req);
    const email = await this.service.getById(userId, params.id);
    if (!email) throw new NotFoundError('Email');
    res.json({ userId, email });
  }

  async searchEmails(req: Request, res: Response, { query }: { query: z.output<typeof EmailSearchQuery> }) {
    const userId = getDataOwnerId(req);
    const { q: searchTerm, ...page } = query;
    const result = await this.service.list(userId, { ...page, searchTerm });
    res.json({ userId, ...result, searchTerm });
  }
}
