import { Router } from 'express';
import { requireAuth } from '../../lib/auth.ts';
import { readProfile, saveProfile } from './profile-controller.ts';

export const profileRouter = Router();
profileRouter.get('/', requireAuth, readProfile);
profileRouter.patch('/', requireAuth, saveProfile);
