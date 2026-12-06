import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.ts';

// The client runs on another port, so the browser needs CORS headers to send cookies.
// Only CLIENT_ORIGIN is allowed.
export function cors(req: Request, res: Response, next: NextFunction): void {
  if (req.headers.origin === config.clientOrigin) {
    res.setHeader('Access-Control-Allow-Origin', config.clientOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}
