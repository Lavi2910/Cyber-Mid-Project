import type { Request, Response } from 'express';
import { MAX_TICKET_ID } from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId, requiredText } from '../../lib/validate.ts';
import * as ticketsService from './tickets-service.ts';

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

  const data = await ticketsService.createTicket(authenticatedUser(req), subject, body);
  res.status(201).json({ data });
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

  const data = await ticketsService.replyToTicket(id, authenticatedUser(req), body);
  if (data === 'closed') {
    res.status(409).json({ error: 'Ticket is closed' });
    return;
  }
  if (!data) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  res.status(201).json({ data });
}
