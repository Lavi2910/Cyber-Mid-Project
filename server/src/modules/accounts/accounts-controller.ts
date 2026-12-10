import type { Request, Response } from 'express';
import { authenticatedUser } from '../../lib/auth.ts';
import * as accountsService from './accounts-service.ts';

// The owner always comes from the session, never from the request, so users only see their own.
export async function list(req: Request, res: Response): Promise<void> {
  const data = await accountsService.listAccounts(authenticatedUser(req).id);
  res.json({ data });
}
