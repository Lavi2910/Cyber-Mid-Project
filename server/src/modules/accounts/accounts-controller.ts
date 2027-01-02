import type { Request, Response } from 'express';
import { MAX_ACCOUNT_ID } from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId } from '../../lib/validate.ts';
import * as accountsService from './accounts-service.ts';

// The owner always comes from the session, never from the request, so users only see their own.
export async function list(req: Request, res: Response): Promise<void> {
  const data = await accountsService.listAccounts(authenticatedUser(req).id);
  res.json({ data });
}

export async function detail(req: Request<{ id: string }>, res: Response): Promise<void> {
  const id = parsePositiveId(req.params.id, MAX_ACCOUNT_ID);
  if (id === null) {
    res.status(400).json({ error: 'Invalid account id' });
    return;
  }
  // VULN: API1 Broken Object Level Authorization – any logged-in user can read any account by its id.
  const account = await accountsService.findAccount(id);
  if (!account) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  res.json({ data: account });
}
