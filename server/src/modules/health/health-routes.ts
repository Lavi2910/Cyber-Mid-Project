import { Router } from 'express';
import * as healthController from './health-controller.ts';

export const healthRouter = Router();

healthRouter.get('/', healthController.check);
