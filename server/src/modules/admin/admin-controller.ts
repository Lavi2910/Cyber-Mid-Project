import type { Request, Response } from 'express';
import { PRIVATE_CACHE_CONTROL } from '../../constants.ts';
import { listAuditEntries, listCustomers, listSupportTickets } from './admin-service.ts';

type SearchQuery = { valid: true; value: string } | { valid: false };

function readSearchQuery(query: Request['query']): SearchQuery {
  // Express can expose q[field] without a q value, so the string check alone is insufficient.
  const hasStructuredSearch = Object.keys(query).some((key) => key.startsWith('q['));
  const { q } = query;
  if (hasStructuredSearch || (q !== undefined && (typeof q !== 'string' || q.includes('\0')))) {
    return { valid: false };
  }
  return { valid: true, value: q?.trim() ?? '' };
}

export async function list(req: Request, res: Response): Promise<void> {
  const search = readSearchQuery(req.query);
  if (!search.valid) {
    res.status(400).json({ error: 'Search must be a single text value' });
    return;
  }
  const data = await listCustomers(search.value);
  res.set('Cache-Control', PRIVATE_CACHE_CONTROL);
  res.json({ data });
}

export async function listTickets(_req: Request, res: Response): Promise<void> {
  const data = await listSupportTickets();
  res.set('Cache-Control', PRIVATE_CACHE_CONTROL);
  res.json({ data });
}

export async function listAudit(_req: Request, res: Response): Promise<void> {
  const data = await listAuditEntries();
  res.set('Cache-Control', PRIVATE_CACHE_CONTROL);
  res.json({ data });
}
