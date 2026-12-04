import type { Request, Response } from 'express';
import { createApiApp } from '../server/app.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default function handler(req: Request, res: Response) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }
    return cachedApp(req, res);
  } catch (err) {
    console.error('Serverless API handler error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error interno del servidor.',
    });
  }
}
