import Link from 'next/link';
import { AdminLocked } from '@/components/admin/locked';
import { Panel, StatusPill, Table, Wallet, label, when } from '@/components/admin/parts';
import { Pill } from '@/components/ui';
import { usd } from '@/lib/format';
import { listAdminStrategies, adminAccess } from '@/server/data/admin';

const VERIFICATION: Record<string, { text: string; tone: 'up' | 'warn' | 'neutral' | 'down' }> = {
  verified: { text: 'Verified', tone: 'up' },
  partial: { text: 'Partial data', tone: 'warn' },
  ownership_verified: { text: 'Indexing', tone: 'neutral' },
  unverified: { text: 'Unverified', tone: 'down' },
};

export default async function AdminStrategiesPage() {
  const access = await adminAccess();
  if (access.kind !== 'ok') return <AdminLocked signedInAs={access.signedInAs} />;
  const { sql } = access;
  const rows = await listAdminStrategies(sql);
  const totals = rows.reduce((a, s) => ({ creator: a.creator + s.creatorEarnedUsd, lens: a.lens + s.lensEarnedUsd }), { creator: 0, lens: 0 });

  return (
    <Panel title="Strategies" aside={`${rows.length} not archived · ${usd(totals.creator)} to creators · ${usd(totals.lens)} to LENS`} flush>
      {rows.length === 0 ? (
        <p className="px-4 pb-5 pt-1 text-sm text-muted">No strategies yet.</p>
      ) : (
        <Table
          head={['Strategy', 'Creator', 'Status', 'Verification', 'Indexing', 'Followers', 'Trades', 'Score', 'Risk', 'To creator', 'To LENS']}
          right={[5, 6, 7, 9, 10]}
          minWidth={1180}
        >
          {rows.map((s) => {
            const v = VERIFICATION[s.verification] ?? { text: label(s.verification), tone: 'neutral' as const };
            return (
              <tr key={s.id}>
                <td>
                  <Link href={`/strategies/${s.slug}`} className="hover:underline">
                    {s.name}
                  </Link>
                  <div className="text-xs text-faint">listed {when(s.createdAt)}</div>
                </td>
                <td>
                  <Wallet wallet={s.creatorWallet} userId={s.creatorId} />
                </td>
                <td>
                  <StatusPill status={s.status} />
                </td>
                <td>
                  <Pill tone={v.tone}>{v.text}</Pill>
                </td>
                <td className="whitespace-nowrap text-xs">
                  {s.backfillComplete === null ? (
                    <span className="text-faint">not started</span>
                  ) : s.backfillComplete ? (
                    <span className="text-muted">complete</span>
                  ) : (
                    <span className="text-muted">backfilling</span>
                  )}
                  {s.indexErrors > 0 && <div className="text-down">{s.indexErrors} error{s.indexErrors === 1 ? '' : 's'}</div>}
                </td>
                <td className="num text-right">{s.followers}</td>
                <td className="num text-right">{s.tradeCount}</td>
                <td className="num text-right">{s.consistency === null ? <span className="text-faint">—</span> : Math.round(s.consistency)}</td>
                <td>{s.riskLevel ? label(s.riskLevel) : <span className="text-faint">—</span>}</td>
                <td className="num text-right">{usd(s.creatorEarnedUsd)}</td>
                <td className="num text-right">{usd(s.lensEarnedUsd)}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </Panel>
  );
}
