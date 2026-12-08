import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import { download, list } from './statements-controller.ts';

export const statementsRouter = Router();
statementsRouter.get('/', requireAuth, list);
statementsRouter.get('/:id/download', requireAuth, download);
