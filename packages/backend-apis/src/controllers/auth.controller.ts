import type { Request, Response } from 'express';
import type { z } from 'zod';
import { getDataOwnerId, getUserId } from '../auth';
import { NotFoundError } from '../http/errors';
import type { EmailProviderRegistry } from '../providers';
import { EmailLinkService } from '../services/email-link.service';
import { Tenant, User } from '../../../temporal-workflows/src/models';
import type { UserInterface } from '../../../temporal-workflows/src/models';
import { describeError, logger } from '../utils/logger';
import { renderLinkFailedPage, renderLinkedPage } from './auth.views';
import {
  isLanguage,
  isTheme,
  resolveAlertPreferences,
  type CallbackQuery,
  type ConnectSchema,
  type MeDTO,
  type UpdateMeInput,
} from '../types/auth.types';

/** A user document read with `.lean()` — a plain object, not a Mongoose doc. */
type LeanUser = Pick<
  UserInterface,
  | '_id'
  | 'email'
  | 'displayName'
  | 'emailVerified'
  | 'identities'
  | 'lastLoginAt'
  | 'createdAt'
  | 'tenantId'
  | 'language'
  | 'theme'
  | 'alertPreferences'
>;

export class AuthController {
  private readonly links = new EmailLinkService();

  constructor(private readonly registry: EmailProviderRegistry) {}

  async getMe(req: Request, res: Response) {
    const doc = await User.findById(getUserId(req)).lean();
    if (!doc) throw new NotFoundError('User');
    res.json({ user: await this.toMeDTO(doc, req.user!.provider) });
  }

  /** Updates the caller's own preferences. Only the ones sent change. */
  async updateMe(req: Request, res: Response, { body }: { body: UpdateMeInput }) {
    const { alertPreferences = {}, ...preferences } = body;
    // Dotted paths so a partial alertPreferences patch merges per-key without
    // clobbering unspecified keys.
    const alerts = Object.entries(alertPreferences).map(([key, on]) => [`alertPreferences.${key}`, on] as const);
    const doc = await User.findByIdAndUpdate(
      getUserId(req),
      { $set: { ...preferences, ...Object.fromEntries(alerts) } },
      { returnDocument: 'after' },
    ).lean();
    if (!doc) throw new NotFoundError('User');
    res.json({ user: await this.toMeDTO(doc, req.user!.provider) });
  }

  /** Serialize a user document (plus its tenant/role) into the public MeDTO. */
  private async toMeDTO(doc: LeanUser, provider: string): Promise<MeDTO> {
    const tenant = doc.tenantId ? await Tenant.findById(doc.tenantId).lean() : null;
    const isPrimary = !!tenant && String(tenant.primaryUserId) === String(doc._id);
    const role: MeDTO['role'] = isPrimary ? 'admin' : 'guest';

    return {
      id: String(doc._id),
      email: doc.email,
      displayName: doc.displayName,
      emailVerified: doc.emailVerified ?? false,
      provider,
      identities: (doc.identities ?? []).map((i) => ({
        provider: i.provider,
        subject: i.subject,
        linkedAt: i.linkedAt,
      })),
      lastLoginAt: doc.lastLoginAt,
      createdAt: doc.createdAt,
      tenantId: tenant ? String(tenant._id) : undefined,
      role,
      language: isLanguage(doc.language) ? doc.language : undefined,
      theme: isTheme(doc.theme) ? doc.theme : undefined,
      alertPreferences: resolveAlertPreferences(doc.alertPreferences),
    };
  }

  async connect(req: Request, res: Response, { body }: { body: z.output<typeof ConnectSchema> }) {
    const provider = this.registry.get(body.provider);
    const state = await this.links.start({
      userId: getDataOwnerId(req),
      email: body.email,
      provider: provider.type,
    });
    res.json({
      authUrl: provider.getAuthUrl({ email: body.email, state }),
      provider: provider.type,
      email: body.email,
    });
  }

  /**
   * Where the provider sends the user back. It answers with a page, because a person
   * reads it, and the page never says why in detail: anyone can open this address.
   */
  async handleCallback(
    req: Request,
    res: Response,
    { params, query }: { params: { provider: string }; query: z.output<typeof CallbackQuery> },
  ) {
    const provider = this.registry.get(params.provider);
    const refuse = (reason: string) => {
      logger.warn('Mailbox link refused', { requestId: req.requestId, reason });
      res.status(400).send(renderLinkFailedPage(req.requestId));
    };

    // Used up first, so a refused or failed attempt cannot be tried again.
    const link = await this.links.finish(query.state, provider.type);
    if (!link) return refuse('request altered, expired or already used');
    if (query.error || !query.code) return refuse('not authorized at the provider');

    try {
      const granted = await provider.exchangeCode(query.code);
      if (granted.email.toLowerCase() !== link.email) return refuse('another mailbox was authorized');
      await provider.linkAccount({ ...link, refreshToken: granted.refreshToken });
    } catch (error) {
      logger.error('Mailbox link failed', { requestId: req.requestId, error: describeError(error) });
      res.status(500).send(renderLinkFailedPage(req.requestId));
      return;
    }
    res.send(renderLinkedPage(link.email));
  }
}
