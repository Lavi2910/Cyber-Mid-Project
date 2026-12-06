import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as ticketsController from './tickets-controller.ts';

export const ticketsRouter = Router();
ticketsRouter.use(requireAuth);

ticketsRouter.get('/', ticketsController.list);
ticketsRouter.post('/', ticketsController.create);
ticketsRouter.get('/:id', ticketsController.detail);
ticketsRouter.post('/:id/messages', ticketsController.reply);
