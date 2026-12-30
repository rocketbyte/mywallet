import type { Request, RequestHandler, Response } from 'express';
import { CreditCardService } from '../services/credit-card.service';
import type { CreateCreditCardInput, UpdateCreditCardInput } from '../types/credit-card.types';
import { getDataOwnerId } from '../auth';
import { NotFoundError, ValidationError } from '../http/errors';
import { containsSensitiveCardData } from '../utils/sensitive-data';

/** Runs before the schema, whose messages could name the field that holds the number. */
export const rejectSensitiveCardData: RequestHandler = (req, _res, next) => {
  if (!containsSensitiveCardData(req.body)) return next();
  next(
    new ValidationError(
      'Never send a full card number, verification code or PIN. Only the last four digits are accepted',
    ),
  );
};

export class CreditCardController {
  private service = new CreditCardService();

  async listCards(req: Request, res: Response) {
    res.json({ creditCards: await this.service.list(getDataOwnerId(req)) });
  }

  async getProjection(req: Request, res: Response, { query }: { query: { months: number } }) {
    res.json(await this.service.getProjection(getDataOwnerId(req), query.months));
  }

  async getCard(req: Request, res: Response, { params }: { params: { id: string } }) {
    const creditCard = await this.service.getById(getDataOwnerId(req), params.id);
    if (!creditCard) throw new NotFoundError('Credit card');
    res.json({ creditCard });
  }

  async createCard(req: Request, res: Response, { body }: { body: CreateCreditCardInput }) {
    res.status(201).json({ creditCard: await this.service.create(getDataOwnerId(req), body) });
  }

  async updateCard(
    req: Request,
    res: Response,
    { params, body }: { params: { id: string }; body: UpdateCreditCardInput },
  ) {
    const creditCard = await this.service.update(getDataOwnerId(req), params.id, body);
    if (!creditCard) throw new NotFoundError('Credit card');
    res.json({ creditCard });
  }

  async deleteCard(req: Request, res: Response, { params }: { params: { id: string } }) {
    const deleted = await this.service.delete(getDataOwnerId(req), params.id);
    if (!deleted) throw new NotFoundError('Credit card');
    res.json({ message: 'Credit card deleted' });
  }

  async previewPayment(
    req: Request,
    res: Response,
    { params, query }: { params: { id: string }; query: { amount: number } },
  ) {
    const preview = await this.service.previewPayment(getDataOwnerId(req), params.id, query.amount);
    if (!preview) throw new NotFoundError('Credit card');
    res.json({ preview });
  }
}
