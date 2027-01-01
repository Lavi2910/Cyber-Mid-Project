import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import * as authController from './auth-controller.ts';

export const authRouter = Router();

authRouter.post('/signup', authController.signUp);
authRouter.post('/login', authController.login);
authRouter.post('/logout', requireAuth, authController.logout);
authRouter.post('/forgot-password', authController.forgotPassword);
authRouter.post('/reset-password', authController.resetPassword);
authRouter.get('/me', requireAuth, authController.me);
