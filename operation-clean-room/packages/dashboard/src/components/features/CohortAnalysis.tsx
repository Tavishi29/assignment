import { getCohorts, getChurn } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Chart } from '@/components/ui/Chart';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';
import { formatCurrency, formatPercent } from '@/lib/format';

export function CohortAnalysis() {
  const cohorts = useApi(['cohorts'], () => getCohorts());
  const churn = useApi(['cohort-churn'], () =>
    getChurn({ startDate: '2024-12-01', endDate: '2025-03-31' }),
  );

  if (cohorts.isLoading || churn.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock title="Cohorts" description="Loading retention curves and churn segmentation." />
      </div>
    );
  }

  if (cohorts.error || churn.error || !cohorts.data || !churn.data) {
    return (
      <div className="p-6">
        <ErrorBlock title="Cohort analysis unavailable" description="Retention cohorts could not be loaded from the API." />
      </div>
    );
  }

  const topCohorts = cohorts.data.cohorts.slice(0, 6);

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="Retention Lens"
        title="Cohort durability and churn pressure"
        description="The board asked for trailing retention by cohort. These cohorts show whether later signup groups hold revenue and logos better than earlier ones."
      />

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="mb-4 text-lg font-semibold text-white">Revenue retention by cohort</h3>
          <Chart
            type="line"
            xAxisKey="monthIndex"
            height={340}
            data={Array.from({ length: 6 }, (_, monthIndex) => {
              const point: Record<string, string | number> = { monthIndex: `M${monthIndex}` };
              for (const cohort of topCohorts) {
                point[cohort.cohort] = cohort.retention[monthIndex] ?? 0;
              }
              return point;
            })}
            series={topCohorts.map((cohort, index) => ({
              key: cohort.cohort,
              label: cohort.cohort,
              color: ['#38bdf8', '#22c55e', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6'][index] ?? '#38bdf8',
            }))}
          />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-lg font-semibold text-white">Churn hotspots</h3>
          <div className="mt-4 space-y-3">
            {churn.data.planBreakdown.slice(0, 5).map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-white">{item.label}</span>
                  <span className={item.churnRate > 3 ? 'text-red-300' : 'text-emerald-300'}>
                    {formatPercent(item.churnRate)}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-400">
                  Revenue exposed:
                  {' '}
                  {formatCurrency(item.revenue)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
