import Link from 'next/link';
import { AdminLocked } from '@/components/admin/locked';
import { AdminCharts } from '@/components/admin/charts';
import { CountList, ExecutionTable, Panel, Wallet, label } from '@/components/admin/parts';
import { FilterLinks } from '@/components/filter-links';
import { Card, Stat } from '@/components/ui';
import { dateTimeOf } from '@/lib/dates';
import { signClass, usd } from '@/lib/format';
import { ADMIN_RANGES, getAdminHealth, getAdminOverview, pickRange, recentExecutions, adminAccess } from '@/server/data/admin';

const num = (v: number) => v.toLocaleString('en-US');

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const access = await adminAccess();
  if (access.kind !== 'ok') return <AdminLocked signedInAs={access.signedInAs} />;
  const { sql } = access;
  const { range: rangeParam } = await searchParams;
  const range = pickRange(rangeParam);
  const [data, health, recent] = await Promise.all([getAdminOverview(sql, range.value), getAdminHealth(sql, range.value), recentExecutions(sql, 12)]);
  const t = data.totals;
  const r = range.label.toLowerCase();
  const outcomeTotal = health.outcomes.reduce((a, o) => a + o.count, 0);
  const confirmed = health.outcomes.find((o) => o.status === 'confirmed')?.count ?? 0;

  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-4">
        <Stat label="Users" value={num(t.users)} sub={`+${num(t.newUsers)} new · ${num(t.activeUsers)} signed in, last ${r}`} help="Wallets that have signed in to LENS at least once." />
        <Stat label="Creators" value={num(t.creators)} sub={`${num(t.strategiesListed)} listed · ${num(t.strategiesDraft)} draft`} />
        <Stat label="Followers" value={num(t.followers)} sub={`${num(t.followsActive)} active follows · ${num(t.followsPaused)} paused`} />
        <Stat label="Waiting for signature" value={num(t.awaitingSignature)} sub="trades prepared, not yet signed" />
        <Stat label="Trades confirmed" value={num(t.trades)} sub={`${num(t.periodTrades)} in the last ${r}`} />
        <Stat label="Trading volume" value={usd(t.volumeUsd, { compact: true })} sub={`${usd(t.periodVolumeUsd, { compact: true })} in the last ${r}`} help="USD value of confirmed LENS trades at execution, all sources." />
        <Stat
          label="LENS revenue"
          value={usd(t.lensRevenueUsd)}
          sub={`${usd(t.periodLensRevenueUsd)} in the last ${r}`}
          help="The 0.3% share of follower profit paid to the treasury wallet, valued at the time of each trade."
        />
        <Stat label="Paid to creators" value={usd(t.creatorPayoutsUsd)} sub={`${num(t.feePayments)} profitable sells charged`} />
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <FilterLinks label="Time range" options={ADMIN_RANGES} value={range.value} href={(v) => (v === '30d' ? '/admin' : `/admin?range=${v}`)} />
        <span className="text-xs text-faint">Days in UTC</span>
        <span className="ml-auto text-xs text-faint">
          Followers&apos; realized copy PnL, all time: <span className={`num ${signClass(t.followerRealizedUsd)}`}>{usd(t.followerRealizedUsd, { signed: true })}</span>
        </span>
      </div>

      <AdminCharts data={data} rangeLabel={r} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Trade outcomes" aside={outcomeTotal ? `${Math.round((confirmed / outcomeTotal) * 100)}% confirmed · last ${r}` : `last ${r}`}>
          <CountList items={health.outcomes.map((o) => ({ key: o.status, count: o.count }))} empty={`No trades prepared in the last ${r}.`} />
          {health.bySource.length > 0 && (
            <p className="mt-4 text-xs text-faint">
              Confirmed by source: {health.bySource.map((s) => `${label(s.source)} ${num(s.count)}`).join(' · ')}
            </p>
          )}
        </Panel>
        <Panel title="Why trades were skipped" aside={`last ${r}`}>
          <CountList items={health.skipReasons.map((s) => ({ key: s.reason, count: s.count }))} empty="Nothing skipped." />
        </Panel>
        <Panel title="Failures and expiries" aside={`last ${r}`}>
          <CountList items={health.errors.map((e) => ({ key: e.code, count: e.count }))} empty="No failed or expired trades." />
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Indexer" aside={health.indexer.lastIngestAt ? `last transaction ingested ${dateTimeOf(health.indexer.lastIngestAt)}` : 'nothing ingested yet'}>
          <div className="grid grid-cols-3 gap-4">
            <Stat label="Wallets tracked" value={num(health.indexer.wallets)} />
            <Stat label="Backfilling" value={num(health.indexer.backfilling)} />
            <Stat label="With errors" value={num(health.indexer.withErrors)} valueClass={health.indexer.withErrors ? 'text-down' : undefined} />
          </div>
          {health.indexer.failing.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
              {health.indexer.failing.map((f) => (
                <li key={f.wallet} className="flex flex-wrap items-baseline justify-between gap-2">
                  <Wallet wallet={f.wallet} />
                  <span className="min-w-0 flex-1 truncate text-xs text-faint" title={f.lastError ?? undefined}>
                    {f.errors} error{f.errors === 1 ? '' : 's'} · {f.lastError ?? 'no message'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-faint">Last confirmed trade: {health.lastTradeAt ? dateTimeOf(health.lastTradeAt) : 'none yet'}</p>
        </Panel>
        <Panel title="Risk controls triggered" aside={`last ${r}`}>
          <CountList items={health.riskEvents.map((e) => ({ key: e.action, count: e.count }))} empty="No risk events." />
        </Panel>
      </div>

      <Panel
        title="Latest trades"
        flush
        aside={
          <Link href="/admin/activity" className="text-muted hover:text-fg">
            All activity →
          </Link>
        }
      >
        <ExecutionTable rows={recent} />
      </Panel>
    </div>
  );
}
