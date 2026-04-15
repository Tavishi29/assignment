import { getDiscrepancies, getDuplicates, runReconciliation } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Table } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';
import { formatCurrency } from '@/lib/format';

export function DiscrepancyTable() {
  const run = useApi(['reconciliation'], () => runReconciliation(), { staleTime: 10_000 });
  const discrepancies = useApi(['discrepancies'], () => getDiscrepancies());
  const duplicates = useApi(['duplicates'], () => getDuplicates());

  if (run.isLoading || discrepancies.isLoading || duplicates.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock
          title="Discrepancies"
          description="Reconciling billing, CRM, and duplicate-account mismatches."
        />
      </div>
    );
  }

  if (run.error || discrepancies.error || duplicates.error || !run.data || !discrepancies.data || !duplicates.data) {
    return (
      <div className="p-6">
        <ErrorBlock
          title="Reconciliation unavailable"
          description="The discrepancy views could not be loaded from the data engine."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="Control Tower"
        title="Cross-system discrepancies"
        description="Every mismatch above the 2% tolerance is surfaced here with directionality, magnitude, and the source records that created it."
      />

      <div className="grid gap-4 md:grid-cols-4">
        {Object.entries(run.data.bySeverity).map(([severity, count]) => (
          <div key={severity} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-slate-500">{severity}</p>
            <p className="mt-2 text-2xl font-semibold text-white">{count}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h3 className="mb-4 text-lg font-semibold text-white">Mismatch register</h3>
        <Table
          data={discrepancies.data.data}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'severity',
              label: 'Severity',
              render: (value) => (
                <Badge
                  variant={
                    value === 'critical'
                      ? 'error'
                      : value === 'high'
                        ? 'warning'
                        : value === 'medium'
                          ? 'info'
                          : 'neutral'
                  }
                >
                  {String(value)}
                </Badge>
              ),
            },
            { key: 'customerName', label: 'Customer' },
            { key: 'type', label: 'Type' },
            { key: 'description', label: 'Description' },
            {
              key: 'amount',
              label: 'Impact',
              render: (value) => formatCurrency(Number(value ?? 0) / 100),
            },
            {
              key: 'resolved',
              label: 'Status',
              render: (value) => (
                <Badge variant={value ? 'success' : 'warning'}>
                  {value ? 'resolved' : 'open'}
                </Badge>
              ),
            },
          ]}
        />
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h3 className="mb-4 text-lg font-semibold text-white">Duplicate-account candidates</h3>
        <Table
          data={duplicates.data.data}
          rowKey={(row) => row.id}
          columns={[
            { key: 'customerName', label: 'Customer' },
            {
              key: 'stripeMRR',
              label: 'Stripe MRR',
              render: (value) => formatCurrency(Number(value)),
            },
            {
              key: 'chargebeeMRR',
              label: 'Chargebee MRR',
              render: (value) => formatCurrency(Number(value)),
            },
            { key: 'overlapDays', label: 'Overlap Days' },
            {
              key: 'classification',
              label: 'Classification',
              render: (value) => (
                <Badge variant={value === 'true_duplicate' ? 'error' : 'info'}>
                  {String(value)}
                </Badge>
              ),
            },
            { key: 'confidence', label: 'Confidence' },
          ]}
        />
      </div>
    </div>
  );
}
