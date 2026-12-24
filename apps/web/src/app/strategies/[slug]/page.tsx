import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EquityChart } from '@/components/charts/equity-chart';
import { CopyButton } from '@/components/copy-button';
import { styleLabel } from '@/components/strategy-card';
import { TradesTable } from '@/components/trades-table';
import { Avatar, Card, RiskBadge, SectionTitle, Stat, VerificationBadge, buttonPrimary, verificationHelp } from '@/components/ui';
import { age, duration, pct, qty, shortAddress, signClass, usd } from '@/lib/format';
import { getRepository } from '@/server/data';
import { currentSession } from '@/server/auth/request';
import { IndexingProgress } from '@/components/indexing-progress';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const s = await (await getRepository()).getStrategy(slug);
  return { title: s ? s.name : 'Strategy not found' };
}

export default async function StrategyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await (await getRepository()).getStrategy(slug);
  if (!s) notFound();
  const m = s.metrics;
  const now = m?.asOf ?? Date.now();
  const isCreator = (await currentSession())?.wallet === s.walletAddress;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-6">
      <Link href="/strategies" className="text-sm text-muted hover:text-fg">← All strategies</Link>

      <div className="mt-6 flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <Avatar name={s.creatorName} size={56} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[clamp(30px,3.6vw,44px)] font-medium leading-[1.05]">{s.name}</h1>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <span>by {s.creatorName}</span>
              <span className="text-faint">·</span>
              <span className="num" title={s.walletAddress}>{shortAddress(s.walletAddress, 6)}</span>
              <CopyButton value={s.walletAddress} label="Copy wallet address" />
              <a href={`https://solscan.io/account/${s.walletAddress}`} target="_blank" rel="noopener noreferrer" className="text-faint hover:text-fg">
                Explorer ↗
              </a>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <VerificationBadge v={s.verification} />
              <span className="rounded-full border border-line bg-surface px-2 py-[3px] text-[11px] leading-none text-muted">{styleLabel(s.style)}</span>
              {m && <RiskBadge level={m.riskLevel} />}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="num font-display text-2xl font-medium">{s.followerCount.toLocaleString()}</div>
            <div className="text-xs text-muted">followers</div>
          </div>
          {m && !isCreator ? (
            <Link href={`/strategies/${s.slug}/follow`} className={buttonPrimary}>Follow strategy</Link>
          ) : (
            <span className="text-xs text-muted">{isCreator ? 'This is your strategy' : 'Following opens after indexing'}</span>
          )}
        </div>
      </div>

      {s.description && <p className="mt-6 max-w-3xl text-sm leading-relaxed text-muted">{s.description}</p>}

      {!m ? (
        isCreator ? (
          <Card className="mt-8 p-6">
            <IndexingProgress slug={s.slug} />
          </Card>
        ) : (
        <Card className="mt-8 p-8 text-center">
          <h2 className="font-medium">History is being indexed</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted">
            The creator has proven ownership of this wallet. LENS is backfilling and classifying its on-chain history.
            Performance is hidden until the record is complete, so partial results are never shown as a track record.
          </p>
        </Card>
        )
      ) : (
        <>
          <Card className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Total PnL" value={usd(m.totalPnlUsd, { signed: true, compact: true })} valueClass={signClass(m.totalPnlUsd)} sub="realized + unrealized" />
            <Stat label="Realized PnL" value={usd(m.realizedPnlUsd, { signed: true, compact: true })} valueClass={signClass(m.realizedPnlUsd)} sub="closed (FIFO)" />
            <Stat label="Unrealized PnL" value={usd(m.unrealizedPnlUsd, { signed: true, compact: true })} valueClass={signClass(m.unrealizedPnlUsd)} sub="open positions" />
            <Stat label="Win rate" value={pct(m.winRate, 0)} sub={`${s.sellEvents} closing trades`} />
            <Stat label="Max drawdown" value={pct(-m.maxDrawdown, 1)} sub="peak to trough" />
            <Stat label="Avg holding time" value={duration(m.avgHoldSeconds)} sub="cost-weighted" />
            <Stat label="Trading frequency" value={`${m.tradesPerWeek.toFixed(1)}/wk`} />
            <Stat label="Swaps" value={m.tradeCount.toLocaleString()} sub="classified spot swaps" />
            <Stat label="Strategy age" value={age(m.firstTradeAt, m.asOf)} sub={m.firstTradeAt ? `since ${new Date(m.firstTradeAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}` : undefined} />
            <Stat label="30-day return" value={pct(m.return30d, 1, true)} valueClass={signClass(m.return30d)} />
          </Card>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="min-w-0 space-y-6 lg:col-span-2">
              <Card className="p-5">
                <EquityChart points={s.equity} />
                <p className="mt-3 text-xs text-faint">
                  Time-weighted: deposits and withdrawals are excluded so only trading and price moves count. Includes
                  SOL and stablecoin balances held by the wallet.
                </p>
              </Card>
              <Card className="p-5">
                <SectionTitle aside={`latest ${Math.min(s.recentTrades.length, 15)}`}>Recent trades</SectionTitle>
                <TradesTable trades={s.recentTrades.slice(0, 15)} now={now} />
              </Card>
            </div>

            <div className="min-w-0 space-y-6">
              <Card className="p-5">
                <SectionTitle aside={`score v1`}>Risk profile</SectionTitle>
                <div className="flex items-center justify-between">
                  <RiskBadge level={m.riskLevel} />
                  <div className="text-right">
                    <div className="num text-lg font-medium">{m.consistencyScore.toFixed(0)}<span className="text-sm text-faint">/100</span></div>
                    <div className="text-xs text-muted">consistency</div>
                  </div>
                </div>
                {m.riskReasons.length > 0 && (
                  <ul className="mt-4 space-y-1.5 text-sm text-muted">
                    {m.riskReasons.map((r) => (
                      <li key={r} className="flex gap-2"><span className="text-warn" aria-hidden>•</span>{r}</li>
                    ))}
                  </ul>
                )}
                <Link href="/methodology#risk-level" className="mt-4 inline-block text-xs text-faint hover:text-fg">How risk and consistency are calculated →</Link>
              </Card>

              <Card className="p-5">
                <SectionTitle aside="share of portfolio value">Holdings exposure</SectionTitle>
                <ul className="space-y-2.5">
                  {s.exposure.slice(0, 6).map((e) => (
                    <li key={e.token.mint}>
                      <div className="flex justify-between text-sm">
                        <span>{e.token.symbol}</span>
                        <span className="num text-muted">{pct(e.share, 1)}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-surface-3">
                        <div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(e.share * 100, 1)}%` }} />
                      </div>
                    </li>
                  ))}
                  {s.exposure.length === 0 && <li className="text-sm text-faint">No holdings.</li>}
                </ul>
              </Card>

              <Card className="p-5">
                <SectionTitle aside={`${s.positions.length} open`}>Open positions</SectionTitle>
                {s.positions.length === 0 ? (
                  <p className="text-sm text-faint">No open token positions.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-xs text-faint">
                      <tr><th className="pb-2 text-left font-normal">Token</th><th className="pb-2 text-right font-normal">Value</th><th className="pb-2 text-right font-normal">Unrealized</th></tr>
                    </thead>
                    <tbody>
                      {s.positions.slice(0, 6).map((p) => (
                        <tr key={p.token.mint} className="border-t border-line/60">
                          <td className="py-2"><div>{p.token.symbol}</div><div className="num text-xs text-faint">{qty(p.quantity)}</div></td>
                          <td className="num py-2 text-right">{usd(p.valueUsd)}</td>
                          <td className={`num py-2 text-right ${signClass(p.unrealizedPnlUsd)}`}>{usd(p.unrealizedPnlUsd, { signed: true })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>

              <Card className="p-5">
                <SectionTitle>Data quality</SectionTitle>
                <p className="text-sm text-muted">{verificationHelp(s.verification)}</p>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between"><dt className="text-muted">Swaps used</dt><dd className="num">{m.tradeCount.toLocaleString()}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">Unpriced swaps (excluded)</dt><dd className="num">{m.unpricedTrades}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">Unsupported transactions</dt><dd className="num">{m.unclassifiedTxs}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">Sells without cost basis</dt><dd className="num">{s.untrackedSells}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">As of</dt><dd className="num">{new Date(m.asOf).toISOString().slice(0, 16).replace('T', ' ')} UTC</dd></div>
                </dl>
              </Card>
            </div>
          </div>
          <p className="mt-8 text-xs text-faint">
            Past performance does not predict future results. Followers trade after the creator, at different prices, and
            subject to their own limits — follower results will differ from the figures above.
          </p>
        </>
      )}
    </div>
  );
}
