import Link from 'next/link';
import { AdminLocked } from '@/components/admin/locked';
import { notFound } from 'next/navigation';
import { CountList, ExecutionTable, Panel, StatusPill, Table, Wallet, label, when } from '@/components/admin/parts';
import { Card, Stat, cx } from '@/components/ui';
import { dateTimeOf } from '@/lib/dates';
import { signClass, usd } from '@/lib/format';
import { getAdminUser, adminAccess } from '@/server/data/admin';

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await adminAccess();
  if (access.kind !== 'ok') return <AdminLocked signedInAs={access.signedInAs} />;
  const { sql } = access;
  const { id } = await params;
  const d = await getAdminUser(sql, id);
  if (!d) notFound();
  const u = d.user;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/users" className="text-xs text-muted hover:text-fg">
            ← All users
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Wallet wallet={u.wallet} chars={8} />
            <StatusPill status={u.tradingStatus} />
          </div>
          <div className="mt-1 break-all font-mono text-[11px] text-faint">{u.wallet}</div>
        </div>
        <div className="text-right text-xs text-faint">
          Joined {when(u.joinedAt)}
          <br />
          Last sign-in {when(u.lastLoginAt)}
        </div>
      </div>

      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
        <Stat label="Trades confirmed" value={u.trades.toLocaleString('en-US')} sub={u.lastTradeAt ? `last ${when(u.lastTradeAt)}` : 'none yet'} />
        <Stat label="Volume" value={usd(u.volumeUsd)} />
        <Stat label="Realized PnL" value={usd(u.realizedUsd, { signed: true })} valueClass={signClass(u.realizedUsd)} sub="closed LENS trades" />
        <Stat label="Profit share paid" value={usd(u.feesPaidUsd)} sub="as a follower" />
        <Stat label="Profit share earned" value={usd(u.earnedUsd)} sub="as a creator" />
      </Card>

      <Panel title="Follows" aside={`${d.follows.filter((f) => f.status !== 'stopped').length} current`} flush>
        {d.follows.length === 0 ? (
          <p className="px-4 pb-5 pt-1 text-sm text-muted">Not following any strategy.</p>
        ) : (
          <Table head={['Strategy', 'Status', 'Since', 'Allocation', 'Sizing', 'Realized PnL', 'High-water mark', 'Fees paid']} right={[3, 5, 6, 7]} minWidth={900}>
            {d.follows.map((f) => (
              <tr key={f.id} className={cx(f.status === 'stopped' && 'text-muted')}>
                <td>
                  <Link href={`/strategies/${f.strategySlug}`} className="hover:underline">
                    {f.strategyName}
                  </Link>
                </td>
                <td>
                  <StatusPill status={f.status} />
                  {f.pauseReason && <div className="mt-0.5 max-w-[200px] truncate text-xs text-faint" title={f.pauseReason}>{f.pauseReason}</div>}
                </td>
                <td className="whitespace-nowrap">
                  {when(f.createdAt)}
                  {f.stoppedAt && <div className="text-xs text-faint">stopped {when(f.stoppedAt)}</div>}
                </td>
                <td className="num text-right">{usd(f.allocationUsd)}</td>
                <td>{label(f.sizing)}</td>
                <td className={cx('num text-right', signClass(f.realizedUsd))}>{usd(f.realizedUsd, { signed: true })}</td>
                <td className="num text-right">{usd(f.highWaterMarkUsd)}</td>
                <td className="num text-right">{usd(f.feesPaidUsd)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      {d.strategies.length > 0 && (
        <Panel title="Strategies created" flush>
          <Table head={['Strategy', 'Status', 'Followers', 'Trades indexed', 'Profit share earned']} right={[2, 3, 4]} minWidth={640}>
            {d.strategies.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link href={`/strategies/${s.slug}`} className="hover:underline">
                    {s.name}
                  </Link>
                </td>
                <td>
                  <StatusPill status={s.status} />
                </td>
                <td className="num text-right">{s.followers}</td>
                <td className="num text-right">{s.tradeCount}</td>
                <td className="num text-right">{usd(s.creatorEarnedUsd)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Positions" aside="LENS-tracked">
          {d.positions.length === 0 ? (
            <p className="text-sm text-muted">No positions.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {d.positions.map((p, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3">
                  <span>
                    {p.token} <span className="text-xs text-faint">{label(p.source)}{p.open ? '' : ' · closed'}</span>
                  </span>
                  <span className="num text-right">
                    {p.open ? `${usd(p.costUsd)} cost` : ''}
                    {p.realizedUsd !== 0 && <span className={cx('ml-2 text-xs', signClass(p.realizedUsd))}>{usd(p.realizedUsd, { signed: true })}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Exit rules">
          <CountList items={d.automation.exitRules.map((r) => ({ key: r.status, count: r.count }))} empty="No exit rules." />
        </Panel>
        <Panel title="Intents">
          <CountList items={d.automation.intents.map((r) => ({ key: r.status, count: r.count }))} empty="No intents." />
        </Panel>
      </div>

      <Panel title="Trades" aside="latest 50" flush>
        <ExecutionTable rows={d.executions} showUser={false} />
      </Panel>

      <Panel title="Risk events" aside="latest 20" flush>
        {d.riskEvents.length === 0 ? (
          <p className="px-4 pb-5 pt-1 text-sm text-muted">No risk events.</p>
        ) : (
          <Table head={['Time (UTC)', 'Rule', 'Action', 'Detail']} minWidth={700}>
            {d.riskEvents.map((e, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap text-muted">{dateTimeOf(e.createdAt)}</td>
                <td>{label(e.rule)}</td>
                <td>{label(e.action)}</td>
                <td className="text-xs text-muted">{e.detail ?? ''}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
