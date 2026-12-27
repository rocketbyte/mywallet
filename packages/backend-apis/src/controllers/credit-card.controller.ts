import { Request, Response } from 'express';
import type { ZodError } from 'zod';
import { CreditCardService, InvalidCreditCardError } from '../services/credit-card.service';
import {
  CreateCreditCardSchema,
  PaymentAmountSchema,
  UpdateCreditCardSchema,
} from '../types/credit-card.types';
import { getDataOwnerId } from '../auth';
import { containsSensitiveCardData } from '../utils/sensitive-data';
import { logger } from '../utils/logger';

const NOT_FOUND = { error: 'NotFound', message: 'Credit card not found' };

const invalid = (message: string, details?: { field: string; message: string }[]) => ({
  error: 'ValidationError',
  message,
  details,
});

function invalidFields(error: ZodError) {
  const details = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  const [{ field, message }] = details;
  return invalid(field ? `${field}: ${message}` : message, details);
}

const SENSITIVE_DATA_REJECTED = invalid(
  'Never send a full card number, verification code or PIN. Only the last four digits are accepted',
);

export class CreditCardController {
  private service = new CreditCardService();

  async listCards(req: Request, res: Response) {
    try {
      res.json({ creditCards: await this.service.list(getDataOwnerId(req)) });
    } catch (error) {
      this.fail(res, error, 'list credit cards');
    }
  }

  async getCard(req: Request, res: Response) {
    try {
      const creditCard = await this.service.getById(getDataOwnerId(req), req.params.id);
      if (!creditCard) return res.status(404).json(NOT_FOUND);
      res.json({ creditCard });
    } catch (error) {
      this.fail(res, error, 'get credit card');
    }
  }

  async createCard(req: Request, res: Response) {
    if (containsSensitiveCardData(req.body)) return res.status(400).json(SENSITIVE_DATA_REJECTED);
    const input = CreateCreditCardSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json(invalidFields(input.error));
    try {
      const creditCard = await this.service.create(getDataOwnerId(req), input.data);
      res.status(201).json({ creditCard });
    } catch (error) {
      this.fail(res, error, 'create credit card');
    }
  }

  async updateCard(req: Request, res: Response) {
    if (containsSensitiveCardData(req.body)) return res.status(400).json(SENSITIVE_DATA_REJECTED);
    const input = UpdateCreditCardSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json(invalidFields(input.error));
    try {
      const creditCard = await this.service.update(getDataOwnerId(req), req.params.id, input.data);
      if (!creditCard) return res.status(404).json(NOT_FOUND);
      res.json({ creditCard });
    } catch (error) {
      this.fail(res, error, 'update credit card');
    }
  }

  async deleteCard(req: Request, res: Response) {
    try {
      const deleted = await this.service.delete(getDataOwnerId(req), req.params.id);
      if (!deleted) return res.status(404).json(NOT_FOUND);
      res.json({ message: 'Credit card deleted' });
    } catch (error) {
      this.fail(res, error, 'delete credit card');
    }
  }

  async previewPayment(req: Request, res: Response) {
    const amount = PaymentAmountSchema.safeParse(req.query.amount);
    if (!amount.success) {
      return res.status(400).json(invalid('amount must be a number greater than 0'));
    }
    try {
      const preview = await this.service.previewPayment(
        getDataOwnerId(req),
        req.params.id,
        amount.data,
      );
      if (!preview) return res.status(404).json(NOT_FOUND);
      res.json({ preview });
    } catch (error) {
      this.fail(res, error, 'preview card payment');
    }
  }

  private fail(res: Response, error: unknown, action: string) {
    if (error instanceof InvalidCreditCardError) {
      return res.status(400).json(invalid(error.message));
    }
    logger.error(`Failed to ${action}`, { error });
    res.status(500).json({ error: 'InternalServerError', message: `Failed to ${action}` });
  }
}
