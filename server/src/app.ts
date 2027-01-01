import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  PROFILE_CACHE_CONTROL,
  PROFILE_PASSWORD_PATH,
  STATEMENTS_CACHE_CONTROL,
} from './constants.ts';
import { cors } from './lib/cors.ts';
import { accountsRouter } from './modules/accounts/accounts-routes.ts';
import { adminRouter } from './modules/admin/admin-routes.ts';
import { authRouter } from './modules/auth/auth-routes.ts';
import { healthRouter } from './modules/health/health-routes.ts';
import { helpRouter } from './modules/help/help-routes.ts';
import { payeesRouter } from './modules/payees/payees-routes.ts';
import { handlePasswordParserError } from './modules/profile/profile-controller.ts';
import { profileRouter } from './modules/profile/profile-routes.ts';
import { savingsRouter } from './modules/savings/savings-routes.ts';
import { statementsRouter } from './modules/statements/statements-routes.ts';
import { ticketsRouter } from './modules/tickets/tickets-routes.ts';
import { transactionsRouter } from './modules/transactions/transactions-routes.ts';
import { transfersRouter } from './modules/transfers/transfers-routes.ts';

export const app = express();
const PROFILE_MOUNT_PATH = '/api/profile';
// Match the Profile router's default case-insensitive, optional trailing slash behavior.
const PASSWORD_POST_PATH = new RegExp(`^${PROFILE_MOUNT_PATH}${PROFILE_PASSWORD_PATH}/?$`, 'i');

app.use(cors);
app.use('/api/statements', (_req, res, next) => {
  // Set this before body parsing, auth and route decoding can return errors.
  res.set('Cache-Control', STATEMENTS_CACHE_CONTROL);
  next();
});
app.use(PROFILE_MOUNT_PATH, (_req, res, next) => {
  res.set('Cache-Control', PROFILE_CACHE_CONTROL);
  next();
});
// Let Profile validation distinguish JSON scalars from malformed JSON.
app.patch(PROFILE_MOUNT_PATH, express.json({ strict: false }));
app.post(PASSWORD_POST_PATH, express.json({ strict: false }), handlePasswordParserError);
app.use(express.json());
app.use(cookieParser());

// Each module mounts its router here, under /api.
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/help', helpRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/payees', payeesRouter);
app.use('/api/transfers', transfersRouter);
app.use('/api/savings', savingsRouter);
app.use('/api/tickets', ticketsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/statements', statementsRouter);
app.use(PROFILE_MOUNT_PATH, profileRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'POST' || !PASSWORD_POST_PATH.test(req.path)) {
    next(error);
    return;
  }
  if (!res.headersSent) res.set('Cache-Control', PROFILE_CACHE_CONTROL);
  // This also catches credential-bearing failures before the Profile router.
  next(new Error('Password change request failed'));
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
