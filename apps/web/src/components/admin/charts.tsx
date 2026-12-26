'use client';

import type { ReactNode } from 'react';
import type { AdminOverview } from '@/server/data/admin';
import { axisUsd, bucketHead, bucketLong, bucketShort, dayLong, dayShort } from '@/lib/dates';
import { usd } from '@/lib/format';
import { BarChart, StepLineChart } from '../charts';
import { Card, SectionTitle } from '../ui';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function ChartCard({ title, aside, empty, children }: { title: string; aside: ReactNode; empty: string | null; children: ReactNode }) {
  return (
    <Card className="p-5">
      <SectionTitle aside={<span className="num text-xs text-faint">{aside}</span>}>{title}</SectionTitle>
      {empty ? (
        <div className="mt-4 flex h-[220px] items-center justify-center rounded-xl border border-dashed border-line px-6 text-center text-sm text-muted">{empty}</div>
      ) : (
        <div className="mt-4">{children}</div>
      )}
    </Card>
  );
}

export function AdminCharts({ data, rangeLabel }: { data: AdminOverview; rangeLabel: string }) {
  const t = data.totals;
  const short = bucketShort(data.bucket);
  const long = bucketLong(data.bucket);
  const head = bucketHead(data.bucket);
  const per = data.bucket;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ChartCard title="Total users" aside={`+${t.newUsers.toLocaleString('en-US')} in the last ${rangeLabel}`} empty={t.users ? null : 'No one has signed in yet.'}>
        <StepLineChart
          points={data.userSeries.map((p) => ({ x: p.day, v: p.count }))}
          label={`Signed-in wallets at the end of each day, last ${rangeLabel}`}
          valueLabel={(v) => plural(v, 'user')}
          fmtX={dayShort}
          fmtXLong={dayLong}
          headY="Users"
        />
      </ChartCard>
      <ChartCard title={`New users per ${per}`} aside={plural(t.newUsers, 'sign-up')} empty={t.newUsers ? null : `No new users in the last ${rangeLabel}.`}>
        <BarChart
          bars={data.signups.map((b) => ({ x: b.start, v: b.count, n: b.count }))}
          label={`New users per ${per}, last ${rangeLabel}`}
          fmtValue={(v) => v.toLocaleString('en-US')}
          fmtX={short}
          fmtXLong={long}
          detail={(b) => plural(b.n, 'new user')}
          headX={head}
          headY="New users"
          integer
        />
      </ChartCard>
      <ChartCard
        title={`Trading volume per ${per}`}
        aside={`${usd(t.periodVolumeUsd)} · ${plural(t.periodTrades, 'trade')}`}
        empty={t.periodTrades ? null : `No confirmed trades in the last ${rangeLabel}.`}
      >
        <BarChart
          bars={data.volume.map((b) => ({ x: b.start, v: b.usd, n: b.trades }))}
          label={`Confirmed trade volume per ${per} (USD at execution), last ${rangeLabel}`}
          fmtValue={(v) => (v === 0 ? '$0' : usd(v))}
          fmtAxis={axisUsd}
          fmtX={short}
          fmtXLong={long}
          detail={(b) => plural(b.n, 'trade')}
          headX={head}
          headY="Volume"
        />
      </ChartCard>
      <ChartCard
        title={`LENS revenue per ${per}`}
        aside={`${usd(t.periodLensRevenueUsd)} in the last ${rangeLabel}`}
        empty={t.periodLensRevenueUsd > 0 ? null : `No profit share in the last ${rangeLabel}. LENS earns 0.3% only when a follower sells at a profit above their peak.`}
      >
        <BarChart
          bars={data.revenue.map((b) => ({ x: b.start, v: b.usd, n: b.payments }))}
          label={`LENS 0.3% profit share received per ${per}, last ${rangeLabel}`}
          fmtValue={(v) => (v === 0 ? '$0' : usd(v))}
          fmtAxis={axisUsd}
          fmtX={short}
          fmtXLong={long}
          detail={(b) => plural(b.n, 'payment')}
          headX={head}
          headY="Revenue"
        />
      </ChartCard>
    </div>
  );
}
