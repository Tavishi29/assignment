import { Router } from 'express';
import { getBoardSnapshot } from '../lib/board-service.js';

export const scenariosRouter = Router();

/**
 * Scenarios API
 *
 * These endpoints power the what-if scenario modeling in the dashboard.
 * The candidate should implement the following routes:
 *
 * POST /api/scenarios/run
 *   - Run a what-if scenario projection.
 *   - Body: ScenarioInput (churnRateDelta, expansionRateDelta, etc.).
 *   - Returns: ScenarioResult with 12-month projected ARR and impact breakdown.
 *
 * GET /api/scenarios/presets
 *   - Return a list of predefined scenario presets (e.g. "optimistic", "pessimistic",
 *     "price increase 10%", "churn reduction 20%").
 *
 * POST /api/scenarios/compare
 *   - Run multiple scenarios and return a comparison table.
 *   - Body: Array of ScenarioInput objects.
 *   - Returns: Array of ScenarioResult with labels for side-by-side comparison.
 */

function projectScenario(
  baselineArr: number,
  input: {
    label?: string;
    churnRateDelta: number;
    expansionRateDelta: number;
    newBusinessDelta: number;
    priceDelta: number;
    costDelta: number;
  },
) {
  const projections: Array<{ month: string; arr: number; mrr: number; customers: number }> = [];
  let arr = baselineArr;
  let customers = Math.max(1, Math.round(baselineArr / 2400));

  for (let offset = 1; offset <= 12; offset += 1) {
    const churnImpact = arr * (0.018 + input.churnRateDelta);
    const expansionImpact = arr * (0.01 + input.expansionRateDelta);
    const newBusinessImpact = input.newBusinessDelta * 12;
    const priceImpact = arr * input.priceDelta;
    arr = Math.max(0, arr - churnImpact + expansionImpact + newBusinessImpact + priceImpact);
    customers = Math.max(1, Math.round(customers * (1 - (0.01 + input.churnRateDelta)) + input.newBusinessDelta / 1000));
    projections.push({
      month: `2025-${String(offset).padStart(2, '0')}`,
      arr: Number(arr.toFixed(2)),
      mrr: Number((arr / 12).toFixed(2)),
      customers,
    });
  }

  return {
    label: input.label ?? 'Ad hoc Scenario',
    input,
    projections,
    endingARR: projections[projections.length - 1]?.arr ?? baselineArr,
    arrChange: Number(((projections[projections.length - 1]?.arr ?? baselineArr) - baselineArr).toFixed(2)),
    arrChangePercent: baselineArr === 0 ? 0 : Number(((((projections[projections.length - 1]?.arr ?? baselineArr) - baselineArr) / baselineArr) * 100).toFixed(1)),
    impactBreakdown: {
      churnImpact: Number((baselineArr * input.churnRateDelta * -1).toFixed(2)),
      expansionImpact: Number((baselineArr * input.expansionRateDelta).toFixed(2)),
      newBusinessImpact: Number((input.newBusinessDelta * 12 * 12).toFixed(2)),
      priceImpact: Number((baselineArr * input.priceDelta).toFixed(2)),
    },
  };
}

scenariosRouter.post('/run', async (req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(projectScenario(snapshot.overview.currentARR, req.body));
  } catch (error) {
    next(error);
  }
});

scenariosRouter.get('/presets', async (_req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    res.json(snapshot.scenarioPresets);
  } catch (error) {
    next(error);
  }
});

scenariosRouter.post('/compare', async (req, res, next) => {
  try {
    const snapshot = await getBoardSnapshot();
    const results = Array.isArray(req.body)
      ? req.body.map((input) => projectScenario(snapshot.overview.currentARR, input))
      : [];
    res.json(results);
  } catch (error) {
    next(error);
  }
});
