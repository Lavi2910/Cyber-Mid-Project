import { Router } from 'express';
import type { Request } from 'express';
import { audit } from '../../lib/audit.ts';
import { requireAuth } from '../../lib/auth.ts';
import { createTicket, getTicket, listTickets, replyToTicket } from './tickets-queries.ts';

const MAX_TICKET_ID = 2_147_483_647;

function authenticatedUser(req: Request) {
  if (!req.user) throw new Error('Ticket route is missing an authenticated user');
  return req.user;
}

function ticketId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && id <= MAX_TICKET_ID ? id : null;
}

function requiredText(input: unknown, key: 'subject' | 'body'): string | null {
  if (typeof input !== 'object' || input === null || !(key in input)) return null;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() && !value.includes('\0') ? value : null;
}

export const ticketsRouter = Router();
ticketsRouter.use(requireAuth);

ticketsRouter.get('/', async (req, res) => {
  const data = await listTickets(authenticatedUser(req).id);
  res.json({ data });
});

ticketsRouter.post('/', async (req, res) => {
  const subject = requiredText(req.body, 'subject');
  const body = requiredText(req.body, 'body');
  if (subject === null || body === null) {
    res.status(400).json({ error: 'Subject and body are required' });
    return;
  }

  const actor = authenticatedUser(req);
  const data = await createTicket(actor, subject, body);
  await audit(actor.id, 'ticket.created');
  res.status(201).json({ data });
});

ticketsRouter.get('/:id', async (req, res) => {
  const id = ticketId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: 'Invalid ticket ID' });
    return;
  }

  const data = await getTicket(id, authenticatedUser(req));
  if (!data) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  res.json({ data });
});

ticketsRouter.post('/:id/messages', async (req, res) => {
  const id = ticketId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: 'Invalid ticket ID' });
    return;
  }

  const body = requiredText(req.body, 'body');
  if (body === null) {
    res.status(400).json({ error: 'Message body is required' });
    return;
  }

  const actor = authenticatedUser(req);
  const data = await replyToTicket(id, actor, body);
  if (!data) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }

  await audit(actor.id, 'ticket.replied');
  res.status(201).json({ data });
});
