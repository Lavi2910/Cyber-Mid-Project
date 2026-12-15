import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as transfersController from './transfers-controller.ts';

export const transfersRouter = Router();
transfersRouter.use(requireAuth);

transfersRouter.post('/', transfersController.create);
