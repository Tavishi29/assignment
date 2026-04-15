import { getPipelineQuality } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Table } from '@/components/ui/Table';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';
import { formatCompactCurrency } from '@/lib/format';

export function PipelineQuality() {
  const pipeline = useApi(['pipeline'], getPipelineQuality);

  if (pipeline.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock title="Pipeline" description="Scanning zombie deals and CRM-to-billing mismatches." />
      </div>
    );
  }

  if (pipeline.error || !pipeline.data) {
    return (
      <div className="p-6">
        <ErrorBlock title="Pipeline analysis unavailable" description="The CRM quality analysis could not be loaded." />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="CRM Audit"
        title="Pipeline quality analysis"
        description="This view flags stale negotiations, stage mismatches, and closed-won deals that never produced billable revenue."
      />

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Total pipeline</p>
          <p className="mt-2 text-2xl font-semibold text-white">{formatCompactCurrency(pipeline.data.totalValue)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Weighted</p>
          <p className="mt-2 text-2xl font-semibold text-white">{formatCompactCurrency(pipeline.data.weightedValue)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Zombie deals</p>
          <p className="mt-2 text-2xl font-semibold text-red-300">{pipeline.data.zombieDeals}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Zombie value</p>
          <p className="mt-2 text-2xl font-semibold text-white">{formatCompactCurrency(pipeline.data.zombieValue)}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h3 className="mb-4 text-lg font-semibold text-white">Flagged deals</h3>
        <Table
          data={pipeline.data.flaggedDeals}
          rowKey={(row) => row.id}
          columns={[
            { key: 'name', label: 'Account' },
            { key: 'stage', label: 'Stage' },
            { key: 'amount', label: 'Amount' },
            { key: 'daysInStage', label: 'Days in Stage' },
            { key: 'healthScore', label: 'Health' },
            { key: 'reason', label: 'Why flagged' },
          ]}
        />
      </div>
    </div>
  );
}
