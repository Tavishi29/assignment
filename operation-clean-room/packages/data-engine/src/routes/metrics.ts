import { Router } from 'express';
import { getBoardSnapshot } from '../lib/board-service.js';

export const metricsRouter = Router();

/**
 * Metrics API
 *
 * These endpoints serve computed SaaS metrics to the dashboard.
 * The candidate should implement the following routes:
 *
 * GET /api/metrics/arr
 *   - Calculate and return current ARR with breakdowns.
 *   - Supports query params: date, segmentBy, excludeTrials.
 *
 * GET /api/metrics/nrr
 *   - Calculate net revenue retention for a given period.
 *   - Requires query params: startDate, endDate.
 *   - Optional: segmentBy.
 *
 * GET /api/metrics/churn
 *   - Calculate churn metrics (gross, net, logo, revenue).
 *   - Requires query params: startDate, endDate.
 *
 * GET /api/metrics/unit-economics
 *   - Calculate CAC, LTV, LTV/CAC ratio, payback period.
 *   - Requires query params: period (e.g. "2024-Q1").
 *
 * GET /api/metrics/cohorts
 *   - Build cohort retention analysis.
 *   - Optional query params: startMonth, endMonth, granularity.
 *
 * GET /api/metrics/overview
 *   - Aggregate summary of all key metrics for the dashboard home page.
 */

metricsRouter.get('/arr', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.arr);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/nrr', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.nrr);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/churn', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.churn);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/unit-economics', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.unitEconomics);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/cohorts', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.cohorts);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/overview', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.overview);
  } catch (error) {
    next(error);
  }
});

metricsRouter.get('/customer-health', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json({
      data: snapshot.health,
      total: snapshot.health.length,
    });
  } catch (error) {
    next(error);
  }
});
