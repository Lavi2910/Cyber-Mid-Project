import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';

export const authRouter = Router();

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ data: { user: req.user } });
});
