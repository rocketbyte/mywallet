import type { Request, Response } from 'express';
import { TenantService } from '../services/tenant.service';
import { getTenantId, getUserId, isBudgetHidden, isMemberContext } from '../auth';
import { NotFoundError } from '../http/errors';
import type { AddMemberInput, UpdateTenantInput } from '../types/tenant.types';

export class TenantController {
  private service = new TenantService();

  async getTenant(req: Request, res: Response) {
    // In member context the acting wallet's tenant is on the request;
    // for owners fall back to their own tenant via the user record.
    const tenant = isMemberContext(req)
      ? await this.service.getByTenantId(getTenantId(req))
      : await this.service.getForUser(getUserId(req));
    if (!tenant) throw new NotFoundError('Tenant');
    if (isBudgetHidden(req)) tenant.budgetLimit = null;
    res.json({ tenant });
  }

  async updateTenant(req: Request, res: Response, { body }: { body: UpdateTenantInput }) {
    const tenant = await this.service.update(getUserId(req), body);
    if (!tenant) throw new NotFoundError('Tenant');
    res.json({ tenant });
  }

  async listMembers(req: Request, res: Response) {
    const members = isMemberContext(req)
      ? await this.service.listMembersForTenant(getTenantId(req))
      : await this.service.listMembersForUser(getUserId(req));
    res.json({ members });
  }

  async addMember(req: Request, res: Response, { body }: { body: AddMemberInput }) {
    res.status(201).json({ member: await this.service.addMember(getUserId(req), body) });
  }

  async removeMember(req: Request, res: Response, { params }: { params: { userId: string } }) {
    await this.service.removeMember(getUserId(req), params.userId);
    res.json({ status: 'removed' });
  }

  async listWallets(req: Request, res: Response) {
    res.json({ wallets: await this.service.listWalletsForUser(getUserId(req)) });
  }
}
