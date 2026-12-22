import type { Request, Response } from 'express';
import { MAX_HELP_QUERY_LENGTH } from '../../constants.ts';
import * as helpService from './help-service.ts';

export async function search(req: Request, res: Response): Promise<void> {
  const { q } = req.query;
  // ?q=a&q=b makes q an array, so anything that is not a string (or missing) is rejected.
  if (q !== undefined && typeof q !== 'string') {
    res.status(400).json({ error: 'Search text must be a single value' });
    return;
  }
  const search = (q ?? '').trim();
  if (search.length > MAX_HELP_QUERY_LENGTH) {
    res.status(400).json({ error: 'Search text is too long' });
    return;
  }
  const data = await helpService.searchArticles(search);
  res.json({ data });
}
