import { Router } from 'express';
import { db } from '../../lib/db.ts';

export const healthRouter = Router();

// Lets you (and Docker) check that the server is up and can reach the database.
healthRouter.get('/', async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ data: { status: 'ok' } });
});
