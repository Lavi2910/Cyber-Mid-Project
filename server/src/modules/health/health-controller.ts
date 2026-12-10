import type { Request, Response } from 'express';
import * as healthService from './health-service.ts';

// Lets you (and Docker) check that the server is up and can reach the database.
export async function check(_req: Request, res: Response): Promise<void> {
  await healthService.checkDatabase();
  res.json({ data: { status: 'ok' } });
}
