import { useEffect, useState } from 'react';
import { getScenarioPresets, runScenario } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Slider } from '@/components/ui/Slider';
import { Chart } from '@/components/ui/Chart';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';
import { formatCompactCurrency } from '@/lib/format';
import type { ScenarioInput, ScenarioResult } from '@/types';

const DEFAULT_INPUT: ScenarioInput = {
  churnRateDelta: 0,
  expansionRateDelta: 0,
  newBusinessDelta: 0,
  priceDelta: 0,
  costDelta: 0,
};

export function ScenarioModeler() {
  const presets = useApi(['scenario-presets'], getScenarioPresets);
  const [input, setInput] = useState<ScenarioInput>(DEFAULT_INPUT);
  const [result, setResult] = useState<ScenarioResult | null>(null);

  useEffect(() => {
    void runScenario(input).then(setResult);
  }, [input]);

  if (presets.isLoading || !result) {
    return (
      <div className="p-6">
        <LoadingBlock title="Scenarios" description="Preparing the 12-month board planning model." />
      </div>
    );
  }

  if (presets.error || !presets.data) {
    return (
      <div className="p-6">
        <ErrorBlock title="Scenarios unavailable" description="The scenario presets could not be loaded." />
      </div>
    );
  }

  const projectionData = result.projections.map((point) => ({
    month: point.month,
    arr: point.arr,
    mrr: point.mrr,
  }));

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="What-if Engine"
        title="12-month scenario modeling"
        description="Use the core board levers below to model downside and stabilization cases. The projection updates against the current ARR baseline."
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_1.5fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="mb-5 flex flex-wrap gap-2">
            {presets.data.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
                onClick={() => setInput(preset.input)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-5">
            <Slider label="Churn delta" min={-5} max={5} step={0.5} unit="%" value={input.churnRateDelta * 100} onChange={(value) => setInput((current) => ({ ...current, churnRateDelta: value / 100 }))} />
            <Slider label="Expansion delta" min={-5} max={5} step={0.5} unit="%" value={input.expansionRateDelta * 100} onChange={(value) => setInput((current) => ({ ...current, expansionRateDelta: value / 100 }))} />
            <Slider label="New business delta" min={-50000} max={50000} step={5000} value={input.newBusinessDelta} onChange={(value) => setInput((current) => ({ ...current, newBusinessDelta: value }))} />
            <Slider label="Price delta" min={-10} max={10} step={1} unit="%" value={input.priceDelta * 100} onChange={(value) => setInput((current) => ({ ...current, priceDelta: value / 100 }))} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Ending ARR</p>
              <p className="mt-2 text-2xl font-semibold text-white">{formatCompactCurrency(result.endingARR)}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">ARR change</p>
              <p className="mt-2 text-2xl font-semibold text-white">{formatCompactCurrency(result.arrChange)}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Percent change</p>
              <p className="mt-2 text-2xl font-semibold text-white">{result.arrChangePercent.toFixed(1)}%</p>
            </div>
          </div>

          <div className="mt-6">
            <Chart
              type="area"
              xAxisKey="month"
              height={320}
              data={projectionData}
              series={[
                { key: 'arr', label: 'ARR', color: '#38bdf8' },
                { key: 'mrr', label: 'MRR', color: '#22c55e' },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
