import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as accountsController from './accounts-controller.ts';

export const accountsRouter = Router();
accountsRouter.use(requireAuth);

accountsRouter.get('/', accountsController.list);
accountsRouter.get('/:id', accountsController.detail);
