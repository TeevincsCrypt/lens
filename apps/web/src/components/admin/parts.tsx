import Link from 'next/link';
import type { ReactNode } from 'react';
import type { AdminExecutionRow } from '@/server/data/admin';
import { dateOf, dateTimeOf } from '@/lib/dates';
import { shortAddress, usd } from '@/lib/format';
import { Card, Pill, cx } from '../ui';

type Tone = 'neutral' | 'up' | 'down' | 'warn' | 'accent';

const EXEC_TONE: Record<string, Tone> = {
  confirmed: 'up',
  failed: 'down',
  expired: 'warn',
  skipped: 'neutral',
  awaiting_signature: 'accent',
  submitted: 'accent',
  pending: 'neutral',
  quoted: 'neutral',
  simulated: 'neutral',
};
const STATUS_TONE: Record<string, Tone> = { active: 'up', paused: 'warn', stopped: 'down', draft: 'neutral', archived: 'neutral' };

export const label = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function ExecStatus({ status }: { status: string }) {
  return <Pill tone={EXEC_TONE[status] ?? 'neutral'}>{label(status === 'awaiting_signature' ? 'awaiting signature' : status)}</Pill>;
}

export function StatusPill({ status }: { status: string | null }) {
  if (!status) return <span className="text-faint">—</span>;
  return <Pill tone={STATUS_TONE[status] ?? 'neutral'}>{label(status)}</Pill>;
}

/** A wallet: links to the user's admin page when known, with a Solscan link beside it. */
export function Wallet({ wallet, userId, chars = 4 }: { wallet: string; userId?: string; chars?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[13px]">
      {userId ? (
        <Link href={`/admin/users/${userId}`} className="text-fg hover:underline" title={wallet}>
          {shortAddress(wallet, chars)}
        </Link>
      ) : (
        <span title={wallet}>{shortAddress(wallet, chars)}</span>
      )}
      <a
        href={`https://solscan.io/account/${wallet}`}
        target="_blank"
        rel="noreferrer"
        className="text-faint hover:text-fg"
        aria-label={`Open ${shortAddress(wallet)} on Solscan`}
        title="Open on Solscan"
      >
        ↗
      </a>
    </span>
  );
}

export const when = (ms: number | null) => (ms ? dateOf(ms) : '—');

export function Table({ head, children, right = [], minWidth = 760 }: { head: string[]; children: ReactNode; right?: number[]; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead className="text-xs text-faint">
          <tr className="border-b border-line">
            {head.map((h, i) => (
              <th key={h} className={cx('whitespace-nowrap px-4 py-2.5 font-normal', right.includes(i) ? 'text-right' : 'text-left')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:px-4 [&_td]:py-2.5 [&_tr]:border-b [&_tr]:border-line/60 [&_tr:last-child]:border-0">{children}</tbody>
      </table>
    </div>
  );
}

export function Panel({ title, aside, children, flush }: { title: string; aside?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <Card className={flush ? 'p-0' : 'p-5'}>
      <div className={cx('flex flex-wrap items-baseline justify-between gap-2', flush && 'px-4 pt-4')}>
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside && <span className="text-xs text-faint">{aside}</span>}
      </div>
      <div className={flush ? 'mt-2' : 'mt-4'}>{children}</div>
    </Card>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 pb-5 pt-1 text-sm text-muted">{children}</p>;
}

/** Ranked counts (e.g. skip reasons) as a compact list with proportional bars. */
export function CountList({ items, empty }: { items: Array<{ key: string; count: number }>; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const max = Math.max(...items.map((i) => i.count));
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-muted" title={i.key}>{label(i.key)}</span>
            <span className="num shrink-0 text-fg">{i.count.toLocaleString('en-US')}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-3">
            <div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.max(2, (i.count / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ExecutionTable({ rows, showUser = true }: { rows: AdminExecutionRow[]; showUser?: boolean }) {
  if (rows.length === 0) return <Empty>No trades yet.</Empty>;
  return (
    <Table head={['Time (UTC)', ...(showUser ? ['User'] : []), 'Source', 'Trade', 'Value', 'Status', 'Note', 'Tx']} right={[showUser ? 4 : 3]} minWidth={showUser ? 940 : 820}>
      {rows.map((e) => (
        <tr key={e.id}>
          <td className="whitespace-nowrap text-muted">{dateTimeOf(e.createdAt)}</td>
          {showUser && (
            <td>
              <Wallet wallet={e.wallet} userId={e.userId} />
            </td>
          )}
          <td>
            {label(e.source)}
            {e.strategyName && <div className="text-xs text-faint">{e.strategyName}</div>}
          </td>
          <td className="whitespace-nowrap">
            {e.side ? label(e.side) : '—'} <span className="text-muted">{e.token}</span>
          </td>
          <td className="num text-right">{usd(e.usd)}</td>
          <td>
            <ExecStatus status={e.status} />
          </td>
          <td className="max-w-[220px] truncate text-xs text-faint" title={e.reason ?? undefined}>
            {e.reason ? label(e.reason) : ''}
          </td>
          <td>
            {e.signature ? (
              <a href={`https://solscan.io/tx/${e.signature}`} target="_blank" rel="noreferrer" className="font-mono text-xs text-muted hover:text-fg">
                {e.signature.slice(0, 6)}…
              </a>
            ) : (
              <span className="text-faint">—</span>
            )}
          </td>
        </tr>
      ))}
    </Table>
  );
}
