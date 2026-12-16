import { Router } from 'express';
import { requireAdmin, requireAuth } from '../../lib/auth.ts';
import { list, listAudit, listTickets } from './admin-controller.ts';

export const adminRouter = Router();
adminRouter.get('/users', requireAuth, requireAdmin, list);
adminRouter.get('/tickets', requireAuth, requireAdmin, listTickets);
adminRouter.get('/audit', requireAuth, requireAdmin, listAudit);
