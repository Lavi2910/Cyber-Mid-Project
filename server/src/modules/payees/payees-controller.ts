import type { Request, Response } from 'express';
import { authenticatedUser } from '../../lib/auth.ts';
import * as payeesService from './payees-service.ts';

// The owner always comes from the session, never from the request.
export async function list(req: Request, res: Response): Promise<void> {
  const data = await payeesService.listPayees(authenticatedUser(req).id);
  res.json({ data });
}
