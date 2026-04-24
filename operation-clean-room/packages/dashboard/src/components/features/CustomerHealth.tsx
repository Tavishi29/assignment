import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getCustomerHealth } from '@/api/client';
import { useApi } from '@/hooks/useApi';
import { Table } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { SectionIntro, LoadingBlock, ErrorBlock } from '@/components/shared/States';
import { formatCurrency } from '@/lib/format';

export function CustomerHealth() {
  const health = useApi(['customer-health'], () => getCustomerHealth());
  const [searchParams] = useSearchParams();
  const selectedCustomerId = searchParams.get('customerId');
  const healthDataRows = health.data?.data ?? [];
  const filteredCustomers = useMemo(
    () =>
      selectedCustomerId
        ? healthDataRows.filter((customer) => customer.customerId === selectedCustomerId)
        : healthDataRows,
    [healthDataRows, selectedCustomerId],
  );
  const atRisk = filteredCustomers.filter((customer) => customer.healthScore < 50);

  if (health.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock title="Customer Health" description="Scoring churn risk across usage, support, payments, engagement, and NPS." />
      </div>
    );
  }

  if (health.error || !health.data) {
    return (
      <div className="p-6">
        <ErrorBlock title="Customer health unavailable" description="The health-scoring feed could not be loaded." />
      </div>
    );
  }

  const healthData = health.data;

  return (
    <div className="space-y-6 p-6">
      <SectionIntro
        eyebrow="Churn Watch"
        title="Customer health and at-risk accounts"
        description="This model combines product usage, support load, billing friction, engagement trends, and NPS into a defensible early-warning score."
      />

      <div className="grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Accounts scored</p>
          <p className="mt-2 text-2xl font-semibold text-white">{filteredCustomers.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">High risk</p>
          <p className="mt-2 text-2xl font-semibold text-red-300">{atRisk.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Worst score</p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {Math.min(...healthData.data.map((item) => item.healthScore))}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">ARR at risk</p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {formatCurrency(atRisk.reduce((sum, item) => sum + item.arr, 0))}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h3 className="mb-4 text-lg font-semibold text-white">At-risk customer register</h3>
        <Table
          data={filteredCustomers}
          rowKey={(row) => row.customerId}
          columns={[
            { key: 'name', label: 'Customer' },
            {
              key: 'grade',
              label: 'Grade',
              render: (value) => (
                <Badge variant={value === 'A' || value === 'B' ? 'success' : value === 'C' ? 'warning' : 'error'}>
                  {String(value)}
                </Badge>
              ),
            },
            { key: 'healthScore', label: 'Score' },
            {
              key: 'arr',
              label: 'ARR',
              render: (value) => formatCurrency(Number(value)),
            },
            { key: 'plan', label: 'Plan' },
            { key: 'churnRisk', label: 'Risk %' },
            { key: 'lastActivity', label: 'Last Activity' },
          ]}
        />
      </div>
    </div>
  );
}
