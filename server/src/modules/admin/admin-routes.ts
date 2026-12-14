import { Router } from 'express';
import { requireAdmin, requireAuth } from '../../lib/auth.ts';
import { list } from './admin-controller.ts';

export const adminRouter = Router();
adminRouter.get('/users', requireAuth, requireAdmin, list);
