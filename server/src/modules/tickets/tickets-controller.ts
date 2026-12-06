import type { Request, Response } from 'express';
import * as ticketsService from './tickets-service.ts';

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
  const id = ticketId(req.params.id);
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

  const data = await ticketsService.replyToTicket(id, authenticatedUser(req), body);
  if (!data) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  res.status(201).json({ data });
}
