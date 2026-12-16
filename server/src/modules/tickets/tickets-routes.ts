import { Router } from 'express';
import { PRIVATE_CACHE_CONTROL } from '../../constants.ts';
import { requireAuth } from '../../lib/auth.ts';
import * as ticketsController from './tickets-controller.ts';

export const ticketsRouter = Router();
ticketsRouter.use((_req, res, next) => {
  res.set('Cache-Control', PRIVATE_CACHE_CONTROL);
  next();
});
ticketsRouter.use(requireAuth);

ticketsRouter.get('/', ticketsController.list);
ticketsRouter.post('/', ticketsController.create);
ticketsRouter.get('/:id', ticketsController.detail);
ticketsRouter.post('/:id/messages', ticketsController.reply);
