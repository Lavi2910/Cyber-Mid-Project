import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as savingsController from './savings-controller.ts';

export const savingsRouter = Router();
savingsRouter.use(requireAuth);
savingsRouter.get('/', savingsController.list);
savingsRouter.post('/', savingsController.open);
savingsRouter.post('/:id/deposits', savingsController.deposit);
savingsRouter.post('/:id/redemptions', savingsController.redeem);
