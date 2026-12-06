import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { cors } from './lib/cors.ts';
import { authRouter } from './modules/auth/auth-routes.ts';
import { healthRouter } from './modules/health/health-routes.ts';
import { ticketsRouter } from './modules/tickets/tickets-routes.ts';

export const app = express();

app.use(cors);
app.use(express.json());

// Each module mounts its router here, under /api.
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/tickets', ticketsRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Express 5 sends errors from async routes here too, so routes need no try/catch.
// The 4 arguments are what tell Express this is the error handler.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // express.json() throws this when the request body is not valid JSON.
  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    res.status(400).json({ error: 'Invalid JSON' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});
