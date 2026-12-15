import type { Request, Response } from 'express';
import { MAX_STATEMENT_ID } from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId } from '../../lib/validate.ts';
import { getStatementPdf, listStatements } from './statements-service.ts';

export async function list(req: Request, res: Response): Promise<void> {
  const data = await listStatements(authenticatedUser(req).id);
  // Do not let automatic freshness handling replace the private JSON response either.
  res.status(200).type('json').end(JSON.stringify({ data }));
}

export async function download(req: Request<{ id: string }>, res: Response): Promise<void> {
  const id = parsePositiveId(req.params.id, MAX_STATEMENT_ID);
  if (id === null) {
    res.status(400).json({ error: 'Invalid statement ID' });
    return;
  }

  const pdf = await getStatementPdf(authenticatedUser(req).id, id);
  if (!pdf) {
    res.status(404).json({ error: 'Statement not found' });
    return;
  }

  res.status(200).set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${pdf.filename}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(pdf.bytes.length),
  });
  // Express send() can turn a conditional request into a 304 even without an ETag.
  res.end(pdf.bytes);
}
