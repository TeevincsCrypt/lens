import 'server-only';
import {
  STABLE_MINTS,
  computePerformance,
  consistencyScore,
  riskLevel,
  verificationLabel,
  type PerfFlow,
  type PerfTrade,
} from '@lens/core';
import type { Sql } from '@lens/db';
import { getPrices } from '../solana/jupiter';
import { solUsdCandles } from '../solana/pyth';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Sorted (ts, price) series with "last known at or before ts" lookup. */
class Series {
  private pts: Array<[number, number]> = [];
  private sorted = true;
  add(ts: number, p: number) {
    if (!(p > 0) || !Number.isFinite(p)) return;
    if (this.pts.length && ts < this.pts[this.pts.length - 1]![0]) this.sorted = false;
    this.pts.push([ts, p]);
  }
  at(ts: number): number | null {
    if (!this.sorted) {
      this.pts.sort((a, b) => a[0] - b[0]);
      this.sorted = true;
    }
    const a = this.pts;
    if (a.length === 0) return null;
    let lo = 0;
    let hi = a.length - 1;
    if (ts < a[0]![0]) return a[0]![0] - ts < 7 * DAY ? a[0]![1] : null;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (a[mid]![0] <= ts) lo = mid;
      else hi = mid - 1;
    }
    return a[lo]![1];
  }
}

/** Daily SOL/USD closes over a range, cached in price_points (source 'pyth_d'). */
async function solDaily(sql: Sql, fromMs: number, toMs: number): Promise<Array<[number, number]>> {
  const rows = await sql<{ ts: Date; price_usd: string }[]>`
    select ts, price_usd from price_points where mint = 'SOL' and source = 'pyth_d'
    and ts >= ${new Date(fromMs - DAY)} and ts <= ${new Date(toMs)} order by ts`;
  const haveDays = new Set(rows.map((r) => Math.floor(r.ts.getTime() / DAY)));
  const needed = Math.floor((toMs - fromMs) / DAY) + 1;
  if (haveDays.size < needed - 2) {
    try {
      const candles = await solUsdCandles(Math.floor((fromMs - DAY) / 1000), Math.floor(toMs / 1000), 'D');
      const ins = candles.map((c) => ({ mint: 'SOL', ts: new Date(c.t * 1000), price_usd: String(c.c), source: 'pyth_d' }));
      for (let i = 0; i < ins.length; i += 500) await sql`insert into price_points ${sql(ins.slice(i, i + 500))} on conflict do nothing`;
      return candles.map((c) => [c.t * 1000, c.c]);
    } catch {
      /* fall back to what is cached */
    }
  }
  return rows.map((r) => [r.ts.getTime(), Number(r.price_usd)]);
}

/**
 * Recompute a strategy's metrics, equity curve, positions and verification label from
 * its indexed swaps and transfers. Deterministic given the same inputs and prices.
 */
export async function recomputeStrategy(sql: Sql, strategyId: string): Promise<void> {
  const [strategy] = await sql<{ id: string; wallet_address: string; ownership_proved_at: Date | null }[]>`
    select id, wallet_address, ownership_proved_at from strategies where id = ${strategyId}`;
  if (!strategy) return;
  const wallet = strategy.wallet_address;
  const asOf = Date.now();

  const swaps = await sql<
    { block_time: Date; input_mint: string; input_amount: string; output_mint: string; output_amount: string; usd_value: string | null; in_dec: number; out_dec: number }[]
  >`
    select s.block_time, s.input_mint, s.input_amount, s.output_mint, s.output_amount, s.usd_value,
           coalesce(ti.decimals, 0) as in_dec, coalesce(tout.decimals, 0) as out_dec
    from swaps s left join tokens ti on ti.mint = s.input_mint left join tokens tout on tout.mint = s.output_mint
    where s.wallet_address = ${wallet} order by s.block_time`;
  const transfers = await sql<{ block_time: Date; deltas: Array<{ mint: string; amount: string; decimals: number }> }[]>`
    select block_time, deltas from indexed_transactions
    where wallet_address = ${wallet} and classification in ('transfer_in', 'transfer_out') order by block_time`;
  const [counts] = await sql<{ total: number; unsupported: number }[]>`
    select count(*)::int as total, count(*) filter (where classification = 'unsupported')::int as unsupported
    from indexed_transactions where wallet_address = ${wallet}`;
  const [state] = await sql<{ backfill_complete: boolean }[]>`select backfill_complete from wallet_index_state where wallet_address = ${wallet}`;

  const ui = (a: string, d: number) => Number(a) / 10 ** d;
  const trades: PerfTrade[] = swaps.map((s) => ({
    ts: s.block_time.getTime(),
    inMint: s.input_mint,
    inQty: ui(s.input_amount, s.in_dec),
    outMint: s.output_mint,
    outQty: ui(s.output_amount, s.out_dec),
    usdValue: s.usd_value === null ? null : Number(s.usd_value),
  }));
  const flows: PerfFlow[] = [];
  for (const t of transfers) {
    for (const d of t.deltas) flows.push({ ts: t.block_time.getTime(), mint: d.mint, qty: ui(d.amount, d.decimals) });
  }

  // Prices: swap-implied history per token, daily SOL closes, and current prices at asOf.
  const series = new Map<string, Series>();
  const get = (m: string) => series.get(m) ?? (series.set(m, new Series()), series.get(m)!);
  for (const t of trades) {
    if (t.usdValue === null) continue;
    if (!STABLE_MINTS.has(t.inMint) && t.inQty > 0) get(t.inMint === 'So11111111111111111111111111111111111111112' ? 'SOL' : t.inMint).add(t.ts, t.usdValue / t.inQty);
    if (!STABLE_MINTS.has(t.outMint) && t.outQty > 0) get(t.outMint === 'So11111111111111111111111111111111111111112' ? 'SOL' : t.outMint).add(t.ts, t.usdValue / t.outQty);
  }
  const first = Math.min(trades[0]?.ts ?? asOf, flows[0]?.ts ?? asOf);
  if (trades.length || flows.length) for (const [ts, p] of await solDaily(sql, first, asOf)) get('SOL').add(ts, p);
  const mints = new Set<string>(['SOL']);
  for (const t of trades) (mints.add(t.inMint), mints.add(t.outMint));
  for (const f of flows) mints.add(f.mint);
  let current = new Map<string, number>();
  try {
    current = await getPrices([...mints].filter((m) => !STABLE_MINTS.has(m)));
  } catch {
    /* current prices are best-effort; last swap-implied prices are used instead */
  }
  const price = (mint: string, ts: number) => {
    if (ts >= asOf - HOUR && current.has(mint)) return current.get(mint)!;
    return series.get(mint)?.at(ts) ?? null;
  };

  const perf = computePerformance({ trades, flows, price, asOf });
  const largest = perf.exposure.filter((e) => !STABLE_MINTS.has(e.mint) && e.mint !== 'SOL')[0]?.share ?? 0;
  const risk = riskLevel({
    maxDrawdown: perf.maxDrawdown,
    largestExposure: largest,
    typicalHoldSeconds: perf.avgHoldSeconds,
    tradeCount: perf.tradeCount,
  });
  const ageDays = perf.firstTradeAt ? (asOf - perf.firstTradeAt) / DAY : 0;
  const score = consistencyScore({
    positiveWeekShare: perf.positiveWeekShare,
    totalReturn: perf.totalReturn,
    maxDrawdown: perf.maxDrawdown,
    ageDays,
    tradeCount: perf.tradeCount,
  });
  const label = verificationLabel({
    ownershipProved: Boolean(strategy.ownership_proved_at),
    backfillComplete: Boolean(state?.backfill_complete),
    tradeCount: perf.tradeCount,
    unpricedTrades: perf.unpricedTrades,
    unclassifiedTxs: counts?.unsupported ?? 0,
    totalTxs: counts?.total ?? 0,
  });

  await sql.begin(async (tx) => {
    await tx`
      insert into strategy_metrics (strategy_id, as_of, total_return_pct, realized_pnl_usd, unrealized_pnl_usd, win_rate, max_drawdown_pct,
        trade_count, avg_hold_seconds, trades_per_week, first_trade_at, unpriced_trades, unclassified_txs, risk_level,
        consistency_score, token_exposure, positive_week_share, sell_events, untracked_sells, portfolio_value_usd)
      values (${strategyId}, ${new Date(asOf)}, ${perf.totalReturn}, ${perf.realizedPnlUsd}, ${perf.unrealizedPnlUsd}, ${perf.winRate},
        ${perf.maxDrawdown}, ${perf.tradeCount}, ${perf.avgHoldSeconds === null ? null : Math.round(perf.avgHoldSeconds)},
        ${perf.tradesPerWeek}, ${perf.firstTradeAt ? new Date(perf.firstTradeAt) : null}, ${perf.unpricedTrades},
        ${counts?.unsupported ?? 0}, ${risk.level}, ${score},
        ${tx.json(perf.exposure.slice(0, 12).map((e) => ({ mint: e.mint, share: e.share, valueUsd: e.valueUsd })))},
        ${perf.positiveWeekShare}, ${perf.sellEvents}, ${perf.untrackedSells}, ${perf.portfolioValueUsd})
      on conflict (strategy_id) do update set as_of = excluded.as_of, total_return_pct = excluded.total_return_pct,
        realized_pnl_usd = excluded.realized_pnl_usd, unrealized_pnl_usd = excluded.unrealized_pnl_usd, win_rate = excluded.win_rate,
        max_drawdown_pct = excluded.max_drawdown_pct, trade_count = excluded.trade_count, avg_hold_seconds = excluded.avg_hold_seconds,
        trades_per_week = excluded.trades_per_week, first_trade_at = excluded.first_trade_at, unpriced_trades = excluded.unpriced_trades,
        unclassified_txs = excluded.unclassified_txs, risk_level = excluded.risk_level, consistency_score = excluded.consistency_score,
        token_exposure = excluded.token_exposure, positive_week_share = excluded.positive_week_share, sell_events = excluded.sell_events,
        untracked_sells = excluded.untracked_sells, portfolio_value_usd = excluded.portfolio_value_usd`;
    await tx`delete from strategy_equity_points where strategy_id = ${strategyId}`;
    const eq = perf.equity.map((e) => ({ strategy_id: strategyId, ts: new Date(e.ts), equity_index: e.index, value_usd: e.valueUsd }));
    for (let i = 0; i < eq.length; i += 500) await tx`insert into strategy_equity_points ${tx(eq.slice(i, i + 500))}`;
    await tx`delete from strategy_positions where strategy_id = ${strategyId}`;
    for (const p of perf.positions) {
      if (!(p.quantity > 0)) continue;
      const [tok] = await tx<{ decimals: number }[]>`select decimals from tokens where mint = ${p.mint}`;
      const raw = BigInt(Math.floor(p.quantity * 10 ** (tok?.decimals ?? 0)));
      await tx`
        insert into strategy_positions (strategy_id, mint, quantity, cost_basis_usd, realized_pnl_usd, opened_at, value_usd, price_usd)
        values (${strategyId}, ${p.mint}, ${raw.toString()}, ${p.costBasisUsd}, ${p.realizedPnlUsd},
                ${p.openedAt ? new Date(p.openedAt) : null}, ${p.valueUsd}, ${price(p.mint, asOf)})`;
    }
    await tx`
      update strategies set verification = ${label === 'indexing' || label === 'unverified' ? 'ownership_verified' : label}::verification_level,
        updated_at = now() where id = ${strategyId}`;
  });
}
