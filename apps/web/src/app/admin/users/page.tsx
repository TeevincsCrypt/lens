import Link from 'next/link';
import { AdminLocked } from '@/components/admin/locked';
import { Panel, StatusPill, Table, Wallet, when } from '@/components/admin/parts';
import { FilterLinks } from '@/components/filter-links';
import { buttonSecondary, cx } from '@/components/ui';
import { signClass, usd } from '@/lib/format';
import { USER_SORTS, USERS_PER_PAGE, listAdminUsers, adminAccess, type UserSort } from '@/server/data/admin';

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; sort?: string; page?: string }> }) {
  const access = await adminAccess();
  if (access.kind !== 'ok') return <AdminLocked signedInAs={access.signedInAs} />;
  const { sql } = access;
  const data = await listAdminUsers(sql, await searchParams);
  const href = (p: { sort?: UserSort; page?: number }) => {
    const q = new URLSearchParams();
    if (data.q) q.set('q', data.q);
    const sort = p.sort ?? data.sort;
    if (sort !== 'newest') q.set('sort', sort);
    const page = p.page ?? 1;
    if (page > 1) q.set('page', String(page));
    const s = q.toString();
    return `/admin/users${s ? `?${s}` : ''}`;
  };
  const from = (data.page - 1) * USERS_PER_PAGE + 1;
  const to = from + data.rows.length - 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <form action="/admin/users" method="get" className="flex gap-2" role="search">
          <label htmlFor="q" className="sr-only">
            Search by wallet
          </label>
          <input
            id="q"
            name="q"
            defaultValue={data.q}
            placeholder="Search wallet address"
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-72 max-w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm outline-none focus:border-brand"
          />
          {data.sort !== 'newest' && <input type="hidden" name="sort" value={data.sort} />}
          <button type="submit" className={cx(buttonSecondary, 'h-9')}>
            Search
          </button>
          {data.q && (
            <Link href={href({})} className="self-center text-xs text-muted hover:text-fg">
              Clear
            </Link>
          )}
        </form>
        <FilterLinks label="Sort users" options={USER_SORTS} value={data.sort} href={(v) => href({ sort: v })} />
      </div>

      <Panel
        title={data.q ? `Users matching “${data.q}”` : 'All users'}
        aside={data.total ? `${from.toLocaleString('en-US')}–${to.toLocaleString('en-US')} of ${data.total.toLocaleString('en-US')}` : undefined}
        flush
      >
        {data.rows.length === 0 ? (
          <p className="px-4 pb-5 pt-1 text-sm text-muted">{data.q ? 'No wallet matches that search.' : 'No one has signed in yet.'}</p>
        ) : (
          <Table head={['Wallet', 'Joined', 'Last sign-in', 'Role', 'Trading', 'Trades', 'Volume', 'Realized PnL', 'Fees paid', 'Earned']} right={[5, 6, 7, 8, 9]} minWidth={1080}>
            {data.rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <Wallet wallet={u.wallet} userId={u.id} />
                </td>
                <td className="whitespace-nowrap text-muted">{when(u.joinedAt)}</td>
                <td className="whitespace-nowrap text-muted">{when(u.lastLoginAt)}</td>
                <td className="whitespace-nowrap text-xs">
                  {u.strategies > 0 && <span className="mr-1.5 rounded bg-brand-soft px-1.5 py-0.5 text-brand">Creator · {u.strategies}</span>}
                  {u.follows > 0 && <span className="rounded bg-surface-3 px-1.5 py-0.5 text-muted">Following {u.follows}</span>}
                  {!u.strategies && !u.follows && <span className="text-faint">—</span>}
                </td>
                <td>
                  <StatusPill status={u.tradingStatus} />
                </td>
                <td className="num text-right">
                  {u.trades.toLocaleString('en-US')}
                  {u.lastTradeAt && <div className="text-xs text-faint">{when(u.lastTradeAt)}</div>}
                </td>
                <td className="num text-right">{u.trades ? usd(u.volumeUsd) : <span className="text-faint">—</span>}</td>
                <td className={cx('num text-right', u.trades ? signClass(u.realizedUsd) : 'text-faint')}>{u.trades ? usd(u.realizedUsd, { signed: true }) : '—'}</td>
                <td className="num text-right">{u.feesPaidUsd ? usd(u.feesPaidUsd) : <span className="text-faint">—</span>}</td>
                <td className="num text-right">{u.earnedUsd ? usd(u.earnedUsd) : <span className="text-faint">—</span>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      {data.pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {data.page > 1 ? (
            <Link href={href({ page: data.page - 1 })} className="text-muted hover:text-fg">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-xs text-faint">
            Page {data.page} of {data.pages}
          </span>
          {data.page < data.pages ? (
            <Link href={href({ page: data.page + 1 })} className="text-muted hover:text-fg">
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
      <p className="text-xs text-faint">
        Realized PnL counts closed LENS trades only (mirrored and own positions). Fees paid is the profit share a user paid as a follower; Earned is what they
        received as a creator.
      </p>
    </div>
  );
}
