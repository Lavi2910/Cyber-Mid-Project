import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { PROFILE_CACHE_CONTROL, STATEMENTS_CACHE_CONTROL } from './constants.ts';
import { cors } from './lib/cors.ts';
import { authRouter } from './modules/auth/auth-routes.ts';
import { healthRouter } from './modules/health/health-routes.ts';
import {
  handlePasswordParserError,
  sanitizePasswordError,
} from './modules/profile/profile-controller.ts';
import { profileRouter } from './modules/profile/profile-routes.ts';
import { statementsRouter } from './modules/statements/statements-routes.ts';
import { ticketsRouter } from './modules/tickets/tickets-routes.ts';
import { transactionsRouter } from './modules/transactions/transactions-routes.ts';

export const app = express();

// Apply the private cache policy even to errors from shared middleware.
app.use('/api/statements', (_req, res, next) => {
  res.set('Cache-Control', STATEMENTS_CACHE_CONTROL);
  next();
});
app.use('/api/profile', (_req, res, next) => {
  res.set('Cache-Control', PROFILE_CACHE_CONTROL);
  next();
});
app.use(cors);
// Parse here to preserve scalar validation and sanitize parser errors, but authenticate
// in the Profile router after shared middleware.
app.post(
  '/api/profile/password',
  express.json({ strict: false }),
  handlePasswordParserError,
  sanitizePasswordError,
);
// Let profile validation distinguish valid JSON scalars from malformed JSON.
app.patch('/api/profile', express.json({ strict: false }));
app.use(express.json());

// Each module mounts its router here, under /api.
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/tickets', ticketsRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/statements', statementsRouter);
app.use('/api/profile', profileRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Express 5 sends errors from async routes here too, so routes need no try/catch.
// The 4 arguments are what tell Express this is the error handler.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // Express rejects malformed JSON and route encoding before calling route handlers.
  if (
    (err instanceof SyntaxError || err instanceof URIError) &&
    'status' in err &&
    err.status === 400
  ) {
    res
      .status(400)
      .json({ error: err instanceof URIError ? 'Invalid URL parameter' : 'Invalid JSON' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});
