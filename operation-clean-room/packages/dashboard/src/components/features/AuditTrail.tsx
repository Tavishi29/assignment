import { Link } from 'react-router-dom';
import { getAuditTrail } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Table } from '@/components/ui/Table';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';

export function AuditTrail() {
  const audit = useApi(['audit'], () => getAuditTrail());

  if (audit.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock title="Audit Trail" description="Loading the drill-through ledger for reconciled metrics." />
      </div>
    );
  }

  if (audit.error || !audit.data) {
    return (
      <div className="p-6">
        <ErrorBlock title="Audit trail unavailable" description="The audit feed could not be loaded." />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="Evidence Chain"
        title="Audit trail"
        description="Each row shows the source records used in a reconciliation or metric derivation so finance and audit can trace outputs back to source."
      />

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <Table
          data={audit.data.data}
          rowKey={(row) => row.id}
          columns={[
            { key: 'timestamp', label: 'Timestamp' },
            {
              key: 'customerName',
              label: 'Customer',
              render: (_value, row) => (
                <Link
                  to={`/health?customerId=${encodeURIComponent(row.customerId)}`}
                  className="text-cyan-300 transition hover:text-cyan-200 hover:underline"
                >
                  {row.customerName}
                </Link>
              ),
            },
            { key: 'entity', label: 'Entity' },
            { key: 'entityId', label: 'Entity ID' },
            { key: 'action', label: 'Action' },
            { key: 'userId', label: 'Actor' },
          ]}
        />
      </div>
    </div>
  );
}
