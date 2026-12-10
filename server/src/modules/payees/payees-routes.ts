import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as payeesController from './payees-controller.ts';

export const payeesRouter = Router();
payeesRouter.use(requireAuth);

payeesRouter.get('/', payeesController.list);
