import { Router } from 'express';
import { getBoardSnapshot } from '../lib/board-service.js';

export const reconciliationRouter = Router();

/**
 * Reconciliation API
 *
 * These endpoints expose the reconciliation engine to the dashboard.
 * The candidate should implement the following routes:
 *
 * POST /api/reconciliation/run
 *   - Trigger a full reconciliation pass across all data sources.
 *   - Body may include options such as date range, tolerance thresholds, etc.
 *   - Returns a ReconciliationResult with discrepancies and summary stats.
 *
 * GET /api/reconciliation/discrepancies
 *   - List all detected discrepancies.
 *   - Supports query params: severity, type, page, limit, sort.
 *
 * GET /api/reconciliation/discrepancies/:id
 *   - Get a single discrepancy by ID with full detail (source records, etc.).
 *
 * POST /api/reconciliation/discrepancies/:id/resolve
 *   - Mark a discrepancy as resolved with a resolution note.
 *
 * GET /api/reconciliation/duplicates
 *   - List detected cross-system duplicates.
 *   - Supports filtering by classification (true_duplicate, migration, uncertain).
 *
 * GET /api/reconciliation/pipeline
 *   - Return pipeline quality analysis results.
 */

reconciliationRouter.post('/run', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot(true);
    res.json(snapshot.reconciliation);
  } catch (error) {
    next(error);
  }
});

reconciliationRouter.get('/discrepancies', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json({ data: snapshot.discrepancies, total: snapshot.discrepancies.length });
  } catch (error) {
    next(error);
  }
});

reconciliationRouter.get('/discrepancies/:id', async (req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    const discrepancy = snapshot.discrepancies.find((item) => item.id === req.params.id);
    if (!discrepancy) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json(discrepancy);
  } catch (error) {
    next(error);
  }
});

reconciliationRouter.post('/discrepancies/:id/resolve', async (req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    const discrepancy = snapshot.discrepancies.find((item) => item.id === req.params.id);
    if (!discrepancy) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    discrepancy.resolved = true;
    discrepancy.resolutionNote = String(req.body?.resolutionNote ?? 'Resolved in dashboard');
    res.json(discrepancy);
  } catch (error) {
    next(error);
  }
});

reconciliationRouter.get('/duplicates', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json({ data: snapshot.duplicates, total: snapshot.duplicates.length });
  } catch (error) {
    next(error);
  }
});

reconciliationRouter.get('/pipeline', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.pipeline);
  } catch (error) {
    next(error);
  }
});
