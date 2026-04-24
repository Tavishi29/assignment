import { useMemo, useState } from 'react';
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
  const nrr = useApi(['nrr'], () => getNRR({ startDate: '', endDate: '' }));
  const churn = useApi(['churn'], () => getChurn({ startDate: '', endDate: '' }));
  const unitEconomics = useApi(['unit-economics'], () => getUnitEconomics('2025-Q1'));
  const arrMonthly = arr.data?.monthly ?? [];
  const [selectedMonth, setSelectedMonth] = useState('');

  const selectedMonthRow = useMemo(() => {
    if (arrMonthly.length === 0) {
      return undefined;
    }

    return arrMonthly.find((row) => row.month === selectedMonth) ?? arrMonthly[arrMonthly.length - 1];
  }, [arrMonthly, selectedMonth]);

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

  const arrData = arr.data;
  const nrrData = nrr.data;
  const churnData = churn.data;
  const overviewData = overview.data;
  const unitEconomicsData = unitEconomics.data;

  const monthlySeries = arrData.monthly.map((row) => ({
    month: row.month,
    arr: row.arr,
    recognizedRevenue: row.recognizedRevenue,
    newBusiness: row.newBusiness,
    expansion: row.expansion,
    contraction: row.contraction,
    churn: row.churn,
  }));

  const planMix = arrData.planMix.map((item) => ({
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
          value={formatCompactCurrency(overviewData.currentARR)}
          change={overviewData.arrGrowthRate}
          changeLabel="vs prior month"
          icon={<Landmark size={18} />}
        />
        <Card
          title="Current MRR"
          value={formatCompactCurrency(overviewData.mrr)}
          icon={<Wallet size={18} />}
        />
        <Card
          title="NRR"
          value={formatPercent(overviewData.nrr)}
          icon={<ArrowUpRight size={18} />}
        />
        <Card
          title="Gross Retention"
          value={formatPercent(overviewData.grossRetention)}
          icon={<Banknote size={18} />}
        />
        <Card
          title="Open Discrepancies"
          value={overviewData.discrepancyCount}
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
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-semibold text-white">Month inspector</h3>
              <p className="mb-4 text-sm text-slate-400">
                Check the ARR, MRR, and revenue movement for any individual month.
              </p>
            </div>
            <select
              value={selectedMonth || arrData.monthly[arrData.monthly.length - 1]?.month || ''}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200"
            >
              {arrData.monthly.map((row) => (
                <option key={row.month} value={row.month}>
                  {row.month}
                </option>
              ))}
            </select>
          </div>
          {selectedMonthRow ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Selected month MRR</p>
                <p className="mt-2 text-2xl font-semibold text-white">
                  {formatCurrency(selectedMonthRow.arr / 12)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Collected revenue</p>
                <p className="mt-2 text-2xl font-semibold text-white">
                  {formatCurrency(selectedMonthRow.recognizedRevenue)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">New business</p>
                <p className="mt-2 text-xl font-semibold text-white">{formatCurrency(selectedMonthRow.newBusiness)}</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Expansion / churn</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {formatCurrency(selectedMonthRow.expansion)} / {formatCurrency(selectedMonthRow.churn)}
                </p>
              </div>
            </div>
          ) : null}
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
            <h3 className="text-lg font-semibold text-white">Plan mix</h3>
            <p className="mb-4 text-sm text-slate-400">
              Current ARR split by plan family, including legacy carryover.
            </p>
            <Chart
              type="bar"
              data={planMix}
              xAxisKey="label"
              height={260}
              series={[{ key: 'arr', label: 'ARR', color: '#f59e0b' }]}
            />
          </div>
          <div className="rounded-2xl border border-slate-800/70 bg-slate-900/70 p-5">
            <h3 className="text-lg font-semibold text-white">Retention checkpoint</h3>
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Annual NRR</p>
                <p className="mt-2 text-2xl font-semibold text-white">{formatPercent(nrrData.nrr)}</p>
                <p className="mt-2 text-sm text-slate-400">
                  Starting {formatCurrency(nrrData.components.startingRevenue)} with
                  {' '}
                  {formatCurrency(nrrData.components.expansion)}
                  {' '}
                  expansion and
                  {' '}
                  {formatCurrency(nrrData.components.churn)}
                  {' '}
                  churn.
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Window: {nrrData.period.start} to {nrrData.period.end}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Gross churn</p>
                <p className="mt-2 text-2xl font-semibold text-white">
                  {formatPercent(churnData.grossChurnRate)}
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  {churnData.planBreakdown.filter((item) => item.churnRate > 3).length}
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
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Sales-cycle adjusted CAC</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {formatCurrency(unitEconomicsData.cac)}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Uses a {unitEconomicsData.acquisitionWindowMonths}-month trailing spend window, not just first-payment-quarter spend.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">LTV / CAC</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {unitEconomicsData.ltvCacRatio.toFixed(2)}x
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Payback</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {unitEconomicsData.paybackMonths.toFixed(1)} months
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Organic customers</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {unitEconomicsData.organicCustomers}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {unitEconomicsData.organicCustomerShare.toFixed(1)}% of attributed acquired customers in the spend window.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
