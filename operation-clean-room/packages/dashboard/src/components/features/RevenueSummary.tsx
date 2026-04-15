import { AlertTriangle, ArrowUpRight, Banknote, Landmark, Wallet } from 'lucide-react';
import { getARR, getChurn, getMetricsOverview, getNRR, getUnitEconomics } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Card } from '@/components/ui/Card';
import { Chart } from '@/components/ui/Chart';
import { Badge } from '@/components/ui/Badge';
import { LoadingBlock, ErrorBlock, SectionIntro } from '@/components/shared/States';
import { formatCompactCurrency, formatCurrency, formatPercent } from '@/lib/format';

export function RevenueSummary() {
  const overview = useApi(['overview'], getMetricsOverview);
  const arr = useApi(['arr'], () => getARR());
  const nrr = useApi(['nrr'], () =>
    getNRR({ startDate: '2024-12-01', endDate: '2025-03-31' }),
  );
  const churn = useApi(['churn'], () =>
    getChurn({ startDate: '2024-12-01', endDate: '2025-03-31' }),
  );
  const unitEconomics = useApi(['unit-economics'], () => getUnitEconomics('2025-Q1'));

  if (
    overview.isLoading ||
    arr.isLoading ||
    nrr.isLoading ||
    churn.isLoading ||
    unitEconomics.isLoading
  ) {
    return (
      <div className="p-6">
        <LoadingBlock
          title="Revenue Summary"
          description="Loading reconciled ARR, retention, and unit economics from the clean room engine."
        />
      </div>
    );
  }

  if (
    overview.error ||
    arr.error ||
    nrr.error ||
    churn.error ||
    unitEconomics.error ||
    !overview.data ||
    !arr.data ||
    !nrr.data ||
    !churn.data ||
    !unitEconomics.data
  ) {
    return (
      <div className="p-6">
        <ErrorBlock
          title="Revenue data unavailable"
          description="The dashboard could not load the board-readiness metrics. The backend may still be compiling or unavailable."
        />
      </div>
    );
  }

  const monthlySeries = arr.data.monthly.map((row) => ({
    month: row.month,
    arr: row.arr,
    recognizedRevenue: row.recognizedRevenue,
    newBusiness: row.newBusiness,
    expansion: row.expansion,
    contraction: row.contraction,
    churn: row.churn,
  }));

  const planMix = arr.data.planMix.map((item) => ({
    label: item.plan,
    arr: item.arr,
  }));

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="Board Pack"
        title="Real ARR and revenue movement"
        description="This page reconciles the billing systems into a board-friendly ARR view, shows the monthly waterfall drivers, and keeps retention plus unit economics on the same surface so the CFO can explain deltas fast."
      />

      <div className="grid gap-4 xl:grid-cols-5">
        <Card
          title="Current ARR"
          value={formatCompactCurrency(overview.data.currentARR)}
          change={overview.data.arrGrowthRate}
          changeLabel="vs prior month"
          icon={<Landmark size={18} />}
        />
        <Card
          title="MRR"
          value={formatCompactCurrency(overview.data.mrr)}
          icon={<Wallet size={18} />}
        />
        <Card
          title="NRR"
          value={formatPercent(overview.data.nrr)}
          icon={<ArrowUpRight size={18} />}
        />
        <Card
          title="Gross Retention"
          value={formatPercent(overview.data.grossRetention)}
          icon={<Banknote size={18} />}
        />
        <Card
          title="Open Discrepancies"
          value={overview.data.discrepancyCount}
          icon={<AlertTriangle size={18} />}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.75fr_1fr]">
        <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-white">Monthly ARR vs collected revenue</h3>
              <p className="text-sm text-slate-400">
                ARR trend since January 2024 with recognized cash alongside it.
              </p>
            </div>
            <Badge variant="info">Auditor view</Badge>
          </div>
          <Chart
            type="line"
            data={monthlySeries}
            xAxisKey="month"
            height={320}
            series={[
              { key: 'arr', label: 'ARR', color: '#38bdf8' },
              { key: 'recognizedRevenue', label: 'Collected Revenue', color: '#34d399' },
            ]}
          />
        </div>

        <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
          <h3 className="text-lg font-semibold text-white">Plan mix</h3>
          <p className="mb-4 text-sm text-slate-400">
            Current ARR split by plan family, including legacy carryover.
          </p>
          <Chart
            type="bar"
            data={planMix}
            xAxisKey="label"
            height={320}
            series={[{ key: 'arr', label: 'ARR', color: '#f59e0b' }]}
          />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
          <h3 className="text-lg font-semibold text-white">ARR waterfall drivers</h3>
          <p className="mb-4 text-sm text-slate-400">
            New business, expansion, contraction, and churn by month for the board narrative.
          </p>
          <Chart
            type="bar"
            data={monthlySeries}
            xAxisKey="month"
            height={320}
            series={[
              { key: 'newBusiness', label: 'New Business', color: '#22c55e' },
              { key: 'expansion', label: 'Expansion', color: '#38bdf8' },
              { key: 'contraction', label: 'Contraction', color: '#f59e0b' },
              { key: 'churn', label: 'Churn', color: '#ef4444' },
            ]}
          />
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
            <h3 className="text-lg font-semibold text-white">Retention checkpoint</h3>
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Quarterly NRR</p>
                <p className="mt-2 text-2xl font-semibold text-white">{formatPercent(nrr.data.nrr)}</p>
                <p className="mt-2 text-sm text-slate-400">
                  Starting {formatCurrency(nrr.data.components.startingRevenue)} with
                  {' '}
                  {formatCurrency(nrr.data.components.expansion)}
                  {' '}
                  expansion and
                  {' '}
                  {formatCurrency(nrr.data.components.churn)}
                  {' '}
                  churn.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Gross churn</p>
                <p className="mt-2 text-2xl font-semibold text-white">
                  {formatPercent(churn.data.grossChurnRate)}
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  {churn.data.planBreakdown.filter((item) => item.churnRate > 3).length}
                  {' '}
                  plan segments are above the CFO red-flag threshold of 3%.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
            <h3 className="text-lg font-semibold text-white">Unit economics</h3>
            <div className="mt-4 grid gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">CAC</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {formatCurrency(unitEconomics.data.cac)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">LTV / CAC</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {unitEconomics.data.ltvCacRatio.toFixed(2)}x
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Payback</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {unitEconomics.data.paybackMonths.toFixed(1)} months
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
