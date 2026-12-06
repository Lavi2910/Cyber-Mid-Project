import type { Request, Response } from 'express';
import { MAX_TICKET_ID, TICKET_REQUEST_ID_PATTERN } from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId, requiredText } from '../../lib/validate.ts';
import * as ticketsService from './tickets-service.ts';

function optionalRequestId(value: unknown): string | null | undefined {
  if (value === undefined) return null;
  if (typeof value === 'string' && TICKET_REQUEST_ID_PATTERN.test(value)) return value;
  return undefined;
}

export async function list(req: Request, res: Response): Promise<void> {
  const data = await ticketsService.listTickets(authenticatedUser(req).id);
  res.json({ data });
}

export async function create(req: Request, res: Response): Promise<void> {
  const subject = requiredText(req.body, 'subject');
  const body = requiredText(req.body, 'body');
  if (subject === null || body === null) {
    res.status(400).json({ error: 'Subject and body are required' });
    return;
  }

  const requestId = optionalRequestId(req.body.requestId);
  if (requestId === undefined) {
    res.status(400).json({ error: 'Invalid ticket request ID' });
    return;
  }
  const result = await ticketsService.createTicket(
    authenticatedUser(req),
    subject,
    body,
    requestId,
  );
  if (!result) {
    res.status(409).json({ error: 'Ticket request ID was already used with different content' });
    return;
  }
  res.status(result.created ? 201 : 200).json({ data: result.ticket });
}

export async function detail(req: Request<{ id: string }>, res: Response): Promise<void> {
  const id = parsePositiveId(req.params.id, MAX_TICKET_ID);
  if (id === null) {
    res.status(400).json({ error: 'Invalid ticket ID' });
    return;
  }

  const data = await ticketsService.getTicket(id, authenticatedUser(req));
  if (!data) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  res.json({ data });
}

export async function reply(req: Request<{ id: string }>, res: Response): Promise<void> {
  const id = parsePositiveId(req.params.id, MAX_TICKET_ID);
  if (id === null) {
    res.status(400).json({ error: 'Invalid ticket ID' });
    return;
  }

  const body = requiredText(req.body, 'body');
  if (body === null) {
    res.status(400).json({ error: 'Message body is required' });
    return;
  }

  const requestId = optionalRequestId(req.body.requestId);
  if (requestId === undefined) {
    res.status(400).json({ error: 'Invalid ticket request ID' });
    return;
  }
  const result = await ticketsService.replyToTicket(id, authenticatedUser(req), body, requestId);
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  if (result.status === 'conflict') {
    res.status(409).json({ error: 'Ticket request ID was already used with different content' });
    return;
  }
  res.status(result.status === 'created' ? 201 : 200).json({ data: result.message });
}
