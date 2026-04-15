import type { Express } from 'express';
import { Router } from 'express';
import { healthRouter } from './health.js';
import { reconciliationRouter } from './reconciliation.js';
import { metricsRouter } from './metrics.js';
import { scenariosRouter } from './scenarios.js';
import { getBoardSnapshot } from '../lib/board-service.js';

/**
 * Register all route modules on the Express application.
 *
 * Each router is mounted under `/api` so that the frontend proxy and any
 * future API gateway can route cleanly.
 */
export function registerRoutes(app: Express): void {
  app.use('/api/health', healthRouter);
  app.use('/api/reconciliation', reconciliationRouter);
  app.use('/api/metrics', metricsRouter);
  app.use('/api/scenarios', scenariosRouter);
  const auditRouter = Router();
  auditRouter.get('/', async (_req, res, next) => {
    try {
      const snapshot = await getBoardSnapshot();
      res.json({ data: snapshot.auditTrail, total: snapshot.auditTrail.length });
    } catch (error) {
      next(error);
    }
  });
  app.use('/api/audit', auditRouter);
}
