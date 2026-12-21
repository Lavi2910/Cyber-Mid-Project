import { Router } from 'express';
import { PROFILE_PASSWORD_PATH } from '../../constants.ts';
import { requireAuth } from '../../lib/auth.ts';
import { changePassword, readProfile, saveProfile } from './profile-controller.ts';

export const profileRouter = Router();
profileRouter.get('/', requireAuth, readProfile);
profileRouter.patch('/', requireAuth, saveProfile);
profileRouter.post(PROFILE_PASSWORD_PATH, requireAuth, changePassword);
