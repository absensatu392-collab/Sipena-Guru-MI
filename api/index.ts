import type { Request, Response } from 'express';
import { createApiApp } from '../server/app.ts';

const app = createApiApp();

export default function handler(req: Request, res: Response) {
  if (req.url && !req.url.startsWith('/api/') && req.url !== '/api') {
    const clean = req.url.startsWith('/') ? req.url : `/${req.url}`;
    req.url = `/api${clean}`;
  }
  return app(req, res);
}
