import type { Request, Response } from 'express';
import { listCustomers } from './admin-service.ts';

export async function list(req: Request, res: Response): Promise<void> {
  const { q } = req.query;
  const structuredSearch = Object.keys(req.query).some((key) => key.startsWith('q['));
  if (structuredSearch || (q !== undefined && (typeof q !== 'string' || q.includes('\0')))) {
    res.status(400).json({ error: 'Search must be a single text value' });
    return;
  }
  const data = await listCustomers(q?.trim() ?? '');
  res.set('Cache-Control', 'private, no-store');
  res.json({ data });
}
