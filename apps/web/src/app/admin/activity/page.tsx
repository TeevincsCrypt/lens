import { ExecutionTable, Panel } from '@/components/admin/parts';
import { AdminLocked } from '@/components/admin/locked';
import { FilterLinks } from '@/components/filter-links';
import { EXEC_FILTERS, SOURCE_FILTERS, listExecutions, adminAccess, type ExecFilter, type SourceFilter } from '@/server/data/admin';

export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<{ status?: string; source?: string }> }) {
  const access = await adminAccess();
  if (access.kind !== 'ok') return <AdminLocked signedInAs={access.signedInAs} />;
  const { sql } = access;
  const data = await listExecutions(sql, await searchParams);
  const href = (p: { status?: ExecFilter; source?: SourceFilter }) => {
    const q = new URLSearchParams();
    const status = p.status ?? data.status;
    const source = p.source ?? data.source;
    if (status !== 'all') q.set('status', status);
    if (source !== 'all') q.set('source', source);
    const s = q.toString();
    return `/admin/activity${s ? `?${s}` : ''}`;
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <FilterLinks label="Status" options={[...EXEC_FILTERS]} value={data.status} href={(v) => href({ status: v })} />
        <FilterLinks label="Source" options={[...SOURCE_FILTERS]} value={data.source} href={(v) => href({ source: v })} />
      </div>
      <Panel title="Trades across all users" aside={`latest ${data.rows.length}${data.rows.length === 200 ? ' (limit)' : ''}`} flush>
        <ExecutionTable rows={data.rows} />
      </Panel>
    </div>
  );
}
