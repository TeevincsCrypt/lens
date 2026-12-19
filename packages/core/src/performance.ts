import { STABLE_MINTS, isQuote, normaliseMint } from './assets';

/**
 * Strategy performance engine. Methodology: docs/METRICS.md.
 *
 * Quantities here are UI units (number). Analytics tolerate float64; raw base-unit
 * bigint arithmetic is reserved for execution paths.
 */

export interface PerfTrade {
  ts: number; // ms since epoch
  inMint: string;
  inQty: number;
  outMint: string;
  outQty: number;
  /** USD value at execution; null if unpriced. */
  usdValue: number | null;
}

/** External transfer (deposit > 0, withdrawal < 0). Neutralised by TWR. */
export interface PerfFlow {
  ts: number;
  mint: string;
  qty: number;
}

/** Price of `mint` in USD at time `ts`, or null when unknown. */
export type PriceFn = (mint: string, ts: number) => number | null;

export interface PositionSummary {
  mint: string;
  quantity: number;
  /** Quantity with a known cost basis (acquired via priced, recorded buys). */
  trackedQuantity: number;
  costBasisUsd: number;
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
  realizedPnlUsd: number;
  openedAt: number | null;
}

export interface EquityPoint {
  ts: number;
  index: number;
  valueUsd: number;
}

export interface PerformanceResult {
  asOf: number;
  tradeCount: number;
  firstTradeAt: number | null;
  lastTradeAt: number | null;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  totalPnlUsd: number;
  totalReturn: number;
  maxDrawdown: number;
  currentDrawdown: number;
  winRate: number | null;
  sellEvents: number;
  winningSells: number;
  avgHoldSeconds: number | null;
  tradesPerWeek: number;
  positiveWeekShare: number | null;
  unpricedTrades: number;
  untrackedSells: number;
  portfolioValueUsd: number;
  positions: PositionSummary[];
  exposure: Array<{ mint: string; share: number; valueUsd: number }>;
  equity: EquityPoint[];
}

interface Lot {
  qty: number;
  costUsd: number;
  openedAt: number;
}

const DAY = 86_400_000;
const QTY_EPS = 1e-12;

export function computePerformance(input: {
  trades: PerfTrade[];
  flows?: PerfFlow[];
  price: PriceFn;
  asOf: number;
}): PerformanceResult {
  const price: PriceFn = (mint, ts) => (STABLE_MINTS.has(mint) ? 1 : input.price(mint, ts));
  type Ev = { ts: number; trade?: PerfTrade; flow?: PerfFlow };
  const events = ([
    ...input.trades.map((t) => ({
      ts: t.ts,
      trade: { ...t, inMint: normaliseMint(t.inMint), outMint: normaliseMint(t.outMint) },
    })),
    ...(input.flows ?? []).map((f) => ({ ts: f.ts, flow: { ...f, mint: normaliseMint(f.mint) } })),
  ] as Ev[])
    .filter((e) => e.ts <= input.asOf)
    // Flows before trades at equal timestamps: funds must arrive before they're spent.
    .sort((a, b) => a.ts - b.ts || (a.flow ? -1 : 0) - (b.flow ? -1 : 0));

  const holdings = new Map<string, number>();
  const lots = new Map<string, Lot[]>();
  const realizedByMint = new Map<string, number>();
  let realized = 0;
  let unpricedTrades = 0;
  let untrackedSells = 0;
  let sellEvents = 0;
  let winningSells = 0;
  let holdWeighted = 0;
  let holdWeight = 0;
  let tradeCount = 0;
  let firstTradeAt: number | null = null;
  let lastTradeAt: number | null = null;

  const addHolding = (mint: string, qty: number) => {
    const v = (holdings.get(mint) ?? 0) + qty;
    holdings.set(mint, Math.abs(v) < QTY_EPS ? 0 : v);
  };

  const applyTrade = (t: PerfTrade) => {
    tradeCount++;
    firstTradeAt ??= t.ts;
    lastTradeAt = t.ts;
    addHolding(t.inMint, -t.inQty);
    addHolding(t.outMint, t.outQty);

    let usd = t.usdValue;
    if (usd === null) {
      const pin = price(t.inMint, t.ts);
      const pout = price(t.outMint, t.ts);
      usd = pin !== null ? pin * t.inQty : pout !== null ? pout * t.outQty : null;
    }
    if (usd === null) {
      unpricedTrades++;
      // Without a USD value we cannot assign cost basis; the acquired quantity stays
      // untracked and any lots consumed are dropped from PnL rather than guessed.
      if (!isQuote(t.inMint)) consumeLots(t.inMint, t.inQty);
      return;
    }

    if (!isQuote(t.inMint)) {
      const consumed = consumeLots(t.inMint, t.inQty);
      if (consumed.qty > QTY_EPS) {
        const proceeds = (usd * consumed.qty) / t.inQty;
        const pnl = proceeds - consumed.cost;
        realized += pnl;
        realizedByMint.set(t.inMint, (realizedByMint.get(t.inMint) ?? 0) + pnl);
        sellEvents++;
        if (pnl > 0) winningSells++;
        holdWeighted += consumed.costHoldMs;
        holdWeight += consumed.cost;
      }
      if (t.inQty - consumed.qty > Math.max(QTY_EPS, t.inQty * 1e-9)) untrackedSells++;
    }
    if (!isQuote(t.outMint)) {
      const list = lots.get(t.outMint) ?? [];
      list.push({ qty: t.outQty, costUsd: usd, openedAt: t.ts });
      lots.set(t.outMint, list);
    }
  };

  function consumeLots(mint: string, qty: number) {
    const list = lots.get(mint) ?? [];
    let remaining = qty;
    let cost = 0;
    let costHoldMs = 0;
    let consumedQty = 0;
    const now = lastTradeAt ?? 0;
    while (remaining > QTY_EPS && list.length > 0) {
      const lot = list[0]!;
      const take = Math.min(lot.qty, remaining);
      const share = take / lot.qty;
      const c = lot.costUsd * share;
      cost += c;
      costHoldMs += c * (now - lot.openedAt);
      consumedQty += take;
      lot.qty -= take;
      lot.costUsd -= c;
      remaining -= take;
      if (lot.qty <= QTY_EPS * Math.max(1, take)) list.shift();
    }
    lots.set(mint, list);
    return { qty: consumedQty, cost, costHoldMs };
  }

  const valueAt = (ts: number) => {
    let v = 0;
    for (const [mint, qty] of holdings) {
      if (qty <= 0) continue;
      const p = price(mint, ts);
      if (p !== null) v += qty * p;
    }
    return v;
  };

  // ── Time-weighted return ──
  // Sub-periods break at every external flow (portfolio valued just before and just after
  // the flow) and at every UTC day end, so deposits/withdrawals never count as performance.
  const equity: EquityPoint[] = [];
  let index = 1;
  let peak = 1;
  let maxDrawdown = 0;
  let periodBase = 0;
  const weekly: number[] = [];
  let weekStartIndex = 1;
  const closePeriod = (ts: number) => {
    const v = valueAt(ts);
    if (periodBase > 0) index *= v / periodBase;
    periodBase = v;
    return v;
  };

  if (events.length > 0) {
    const firstDay = Math.floor(events[0]!.ts / DAY);
    const lastDay = Math.floor(input.asOf / DAY);
    let i = 0;
    for (let day = firstDay; day <= lastDay; day++) {
      const dayEnd = Math.min((day + 1) * DAY - 1, input.asOf);
      while (i < events.length && events[i]!.ts <= dayEnd) {
        const e = events[i++]!;
        if (e.flow) {
          closePeriod(e.flow.ts);
          addHolding(e.flow.mint, e.flow.qty);
          periodBase = valueAt(e.flow.ts);
        } else if (e.trade) {
          applyTrade(e.trade);
        }
      }
      const endValue = closePeriod(dayEnd);
      peak = Math.max(peak, index);
      maxDrawdown = Math.max(maxDrawdown, 1 - index / peak);
      equity.push({ ts: dayEnd, index, valueUsd: endValue });
      if ((day - firstDay + 1) % 7 === 0) {
        weekly.push(index / weekStartIndex - 1);
        weekStartIndex = index;
      }
    }
  }

  // ── Positions & unrealized ──
  const positions: PositionSummary[] = [];
  let unrealized = 0;
  for (const [mint, qty] of holdings) {
    if (isQuote(mint) || qty <= QTY_EPS) continue;
    const open = lots.get(mint) ?? [];
    const trackedQty = open.reduce((s, l) => s + l.qty, 0);
    const cost = open.reduce((s, l) => s + l.costUsd, 0);
    const p = price(mint, input.asOf);
    const value = p !== null ? qty * p : null;
    const trackedValue = p !== null ? Math.min(trackedQty, qty) * p : null;
    const u = trackedValue !== null ? trackedValue - cost : null;
    if (u !== null) unrealized += u;
    positions.push({
      mint,
      quantity: qty,
      trackedQuantity: trackedQty,
      costBasisUsd: cost,
      valueUsd: value,
      unrealizedPnlUsd: u,
      realizedPnlUsd: realizedByMint.get(mint) ?? 0,
      openedAt: open[0]?.openedAt ?? null,
    });
  }
  positions.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));

  const portfolioValue = valueAt(input.asOf);
  const exposure: PerformanceResult['exposure'] = [];
  for (const [mint, qty] of holdings) {
    if (qty <= QTY_EPS) continue;
    const p = price(mint, input.asOf);
    if (p === null) continue;
    const v = qty * p;
    if (portfolioValue > 0) exposure.push({ mint, valueUsd: v, share: v / portfolioValue });
  }
  exposure.sort((a, b) => b.share - a.share);

  const spanWeeks =
    firstTradeAt !== null ? Math.max((input.asOf - firstTradeAt) / (7 * DAY), 1) : 1;

  return {
    asOf: input.asOf,
    tradeCount,
    firstTradeAt,
    lastTradeAt,
    realizedPnlUsd: realized,
    unrealizedPnlUsd: unrealized,
    totalPnlUsd: realized + unrealized,
    totalReturn: index - 1,
    maxDrawdown,
    currentDrawdown: 1 - index / peak,
    winRate: sellEvents > 0 ? winningSells / sellEvents : null,
    sellEvents,
    winningSells,
    avgHoldSeconds: holdWeight > 0 ? holdWeighted / holdWeight / 1000 : null,
    tradesPerWeek: tradeCount / spanWeeks,
    positiveWeekShare: weekly.length > 0 ? weekly.filter((w) => w > 0).length / weekly.length : null,
    unpricedTrades,
    untrackedSells,
    portfolioValueUsd: portfolioValue,
    positions,
    exposure,
    equity,
  };
}
