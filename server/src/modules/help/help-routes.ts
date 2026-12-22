import { Router } from 'express';
import * as helpController from './help-controller.ts';

// Public: the Help centre is on the home page, before anyone logs in.
export const helpRouter = Router();

helpRouter.get('/', helpController.search);
