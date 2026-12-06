import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import { list } from './transactions-controller.ts';

export const transactionsRouter = Router();
transactionsRouter.get('/', requireAuth, list);
