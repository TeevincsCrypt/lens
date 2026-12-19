/**
 * DEMO DATA — synthetic, clearly labelled, never presented as real.
 *
 * Synthetic traders trade fictional tokens on synthetic price paths. Their swap
 * histories are then run through the real @lens/core analytics (FIFO PnL, TWR,
 * drawdown, risk level, consistency score, verification label) and the dashboard's
 * follower is simulated by replaying creator trades through the real sizing and risk
 * engine. Everything is deterministic for a given day.
 */
import {
  USDC_MINT,
  computePerformance,
  consistencyScore,
  riskLevel,
  sizeBuy,
  sizeSell,
  verificationLabel,
  type PerfFlow,
  type PerfTrade,
  type PerformanceResult,
} from '@lens/core';
import type {
  ActivityView,
  DashboardView,
  FollowView,
  PositionView,
  Repository,
  StrategyDetail,
  StrategyMetrics,
  StrategySummary,
  TokenRef,
  TradeView,
  TradingStyle,
  Verification,
} from './types';

const DAY = 86_400_000;
const ORIGIN = Date.UTC(2025, 3, 1); // synthetic price history starts here

// ───────────────────────── Deterministic randomness ─────────────────────────

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    const u = Math.max(next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  const exp = (mean: number) => -Math.log(Math.max(next(), 1e-12)) * mean;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
  return { next, normal, exp, pick };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function demoAddress(seed: string): string {
  const r = rng(hash(seed));
  let s = 'Demo';
  while (s.length < 44) s += B58[Math.floor(r.next() * B58.length)];
  return s;
}

// ───────────────────────── Synthetic market ─────────────────────────

interface DemoToken extends TokenRef {
  start: number;
  vol: number;
  drift: number;
}

const SOL: DemoToken = { mint: 'SOL', symbol: 'SOL', start: 140, vol: 0.032, drift: 0.00021 };
const TOKENS: DemoToken[] = [
  { mint: demoAddress('tok-orbit'), symbol: 'ORBIT', start: 0.84, vol: 0.055, drift: 0.00077 },
  { mint: demoAddress('tok-kelp'), symbol: 'KELP', start: 0.031, vol: 0.075, drift: 0.00042 },
  { mint: demoAddress('tok-fern'), symbol: 'FERN', start: 2.4, vol: 0.045, drift: 0.00052 },
  { mint: demoAddress('tok-quill'), symbol: 'QUILL', start: 0.0042, vol: 0.09, drift: -0.00014 },
  { mint: demoAddress('tok-sable'), symbol: 'SABLE', start: 11.2, vol: 0.04, drift: 0.00031 },
  { mint: demoAddress('tok-moth'), symbol: 'MOTH', start: 0.00071, vol: 0.11, drift: -0.00042 },
  { mint: demoAddress('tok-tide'), symbol: 'TIDE', start: 0.37, vol: 0.06, drift: 0.00063 },
  { mint: demoAddress('tok-ember'), symbol: 'EMBER', start: 0.0093, vol: 0.085, drift: 0.00017 },
  { mint: demoAddress('tok-prism'), symbol: 'PRISM', start: 4.6, vol: 0.05, drift: 0.00038 },
];
const ALL_TOKENS = [SOL, ...TOKENS];
const SYMBOL = new Map<string, string>([[USDC_MINT, 'USDC'], ...ALL_TOKENS.map((t) => [t.mint, t.symbol] as const)]);
const symbolOf = (mint: string) => SYMBOL.get(mint) ?? mint.slice(0, 4);

class Market {
  private series = new Map<string, Float64Array>();
  constructor(private days: number) {
    for (const t of ALL_TOKENS) {
      const r = rng(hash(`price-${t.symbol}`));
      const arr = new Float64Array(days + 2);
      let logp = Math.log(t.start);
      for (let i = 0; i < arr.length; i++) {
        arr[i] = Math.exp(logp);
        // Fat-ish tails: occasional jumps.
        const jump = r.next() < 0.02 ? r.normal() * t.vol * 4 : 0;
        logp += t.drift + r.normal() * t.vol + jump;
      }
      this.series.set(t.mint, arr);
    }
  }
  price = (mint: string, ts: number): number | null => {
    if (mint === USDC_MINT) return 1;
    const arr = this.series.get(mint);
    if (!arr) return null;
    const x = Math.min(Math.max((ts - ORIGIN) / DAY, 0), this.days);
    const i = Math.floor(x);
    const f = x - i;
    return Math.exp(Math.log(arr[i]!) * (1 - f) + Math.log(arr[i + 1]!) * f);
  };
}

// ───────────────────────── Synthetic traders ─────────────────────────

interface Persona {
  slug: string;
  name: string;
  creator: string;
  style: TradingStyle;
  description: string;
  ageDays: number;
  tradesPerDay: number;
  holdDays: number;
  skill: number;
  sizeFrac: number;
  quote: 'USDC' | 'SOL';
  tokens: number[];
  initialUsd: number;
  stopLoss: number | null;
  followers: number;
  newFollowers7d: number;
  unclassifiedShare?: number;
  backfillComplete?: boolean;
}

const PERSONAS: Persona[] = [
  {
    slug: 'meridian-rotation', name: 'Meridian Rotation', creator: 'meridian', style: 'rotation',
    description: 'Rotates between a small set of mid-cap Solana tokens based on relative strength. Holds for days, cuts losers early, rarely more than four positions.',
    ageDays: 410, tradesPerDay: 1.1, holdDays: 6, skill: 0.168, sizeFrac: 0.18, quote: 'USDC', tokens: [0, 2, 4, 6, 8],
    initialUsd: 42_000, stopLoss: 0.15, followers: 1_284, newFollowers7d: 61,
  },
  {
    slug: 'slow-carry', name: 'Slow Carry', creator: 'halcyon.sol', style: 'position',
    description: 'Long-horizon positions in established tokens, accumulated in tranches. Low turnover by design.',
    ageDays: 380, tradesPerDay: 0.35, holdDays: 30, skill: 0.132, sizeFrac: 0.12, quote: 'USDC', tokens: [0, 2, 4, 8],
    initialUsd: 120_000, stopLoss: 0.25, followers: 2_031, newFollowers7d: 22,
  },
  {
    slug: 'tidewater', name: 'Tidewater', creator: 'tidewater', style: 'swing',
    description: 'Swing trades around multi-day ranges. SOL-denominated; sizing scales with conviction.',
    ageDays: 260, tradesPerDay: 1.6, holdDays: 3.5, skill: 0.152, sizeFrac: 0.2, quote: 'SOL', tokens: [0, 1, 2, 6, 7, 8],
    initialUsd: 18_500, stopLoss: 0.18, followers: 642, newFollowers7d: 48,
  },
  {
    slug: 'kestrel-momentum', name: 'Kestrel Momentum', creator: 'kestrel', style: 'momentum',
    description: 'Buys breakouts on volume and exits into strength. Higher turnover and higher drawdowns than most.',
    ageDays: 190, tradesPerDay: 4.2, holdDays: 1.2, skill: 0.08, sizeFrac: 0.22, quote: 'SOL', tokens: [1, 3, 5, 6, 7],
    initialUsd: 9_800, stopLoss: 0.22, followers: 913, newFollowers7d: 137,
  },
  {
    slug: 'quiet-compounder', name: 'Quiet Compounder', creator: 'ostrom', style: 'swing',
    description: 'Small, frequent position adjustments in liquid tokens. Prioritises low drawdown over headline returns.',
    ageDays: 330, tradesPerDay: 2.1, holdDays: 4, skill: 0.144, sizeFrac: 0.08, quote: 'USDC', tokens: [0, 2, 4, 8],
    initialUsd: 65_000, stopLoss: 0.08, followers: 1_507, newFollowers7d: 39,
  },
  {
    slug: 'night-desk', name: 'Night Desk', creator: 'nightdesk', style: 'scalper',
    description: 'Intraday scalps on high-volume pairs during Asian hours. Very short holds; not suited to slow copy latency.',
    ageDays: 120, tradesPerDay: 14, holdDays: 0.004, skill: 0.072, sizeFrac: 0.15, quote: 'USDC', tokens: [0, 1, 6, 7],
    initialUsd: 25_000, stopLoss: null, followers: 188, newFollowers7d: 12,
  },
  {
    slug: 'atlas-systematic', name: 'Atlas Systematic', creator: 'atlas labs', style: 'algorithmic',
    description: 'Rules-based trend following across nine tokens with volatility-scaled sizing. Parameters published monthly.',
    ageDays: 300, tradesPerDay: 3, holdDays: 2.5, skill: 0.07, sizeFrac: 0.1, quote: 'USDC', tokens: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    initialUsd: 80_000, stopLoss: 0.12, followers: 1_122, newFollowers7d: 84,
  },
  {
    slug: 'deep-value-sol', name: 'Deep Value', creator: 'quarry', style: 'position',
    description: 'Concentrated contrarian positions. Long holds through volatility; expect large swings.',
    ageDays: 230, tradesPerDay: 0.25, holdDays: 40, skill: 0.100, sizeFrac: 0.35, quote: 'SOL', tokens: [3, 5, 7],
    initialUsd: 14_000, stopLoss: null, followers: 274, newFollowers7d: 9,
  },
  {
    slug: 'harbor-lp-mixed', name: 'Harbor', creator: 'harbor', style: 'other',
    description: 'Mixes spot swaps with liquidity provision. LP activity is not a supported spot swap, so part of this wallet is unclassified.',
    ageDays: 200, tradesPerDay: 0.9, holdDays: 7, skill: 0.120, sizeFrac: 0.15, quote: 'USDC', tokens: [0, 2, 6],
    initialUsd: 33_000, stopLoss: 0.2, followers: 97, newFollowers7d: 6, unclassifiedShare: 0.24,
  },
  {
    slug: 'first-light', name: 'First Light', creator: 'firstlight', style: 'swing',
    description: 'New strategy. History is still being indexed, so performance is not shown yet.',
    ageDays: 9, tradesPerDay: 1.5, holdDays: 2, skill: 0.120, sizeFrac: 0.15, quote: 'USDC', tokens: [0, 4, 8],
    initialUsd: 6_000, stopLoss: 0.15, followers: 14, newFollowers7d: 14, backfillComplete: false,
  },
  {
    slug: 'ember-rush', name: 'Ember Rush', creator: 'rushmode', style: 'momentum',
    description: 'Aggressive momentum in small caps. Recent, high variance, small sample.',
    ageDays: 38, tradesPerDay: 3.5, holdDays: 0.8, skill: 0.112, sizeFrac: 0.3, quote: 'SOL', tokens: [1, 3, 5, 7],
    initialUsd: 4_200, stopLoss: null, followers: 326, newFollowers7d: 201,
  },
];

interface TradeMeta {
  /** Creator portfolio value immediately before the trade (sizing input). */
  portfolioBeforeUsd: number;
  /** For sells: quantity held before the sell. */
  qtyBefore: number;
}

interface SimResult {
  persona: Persona;
  wallet: string;
  start: number;
  trades: PerfTrade[];
  meta: TradeMeta[];
  flows: PerfFlow[];
}

function simulateTrader(p: Persona, market: Market, asOf: number): SimResult {
  const r = rng(hash(`trader-${p.slug}`));
  const start = Math.floor((asOf - p.ageDays * DAY) / DAY) * DAY + 9 * 3_600_000;
  const quoteMint = p.quote === 'USDC' ? USDC_MINT : 'SOL';
  const holdings = new Map<string, number>();
  const held = new Map<string, { since: number; until: number; entry: number }>();
  const trades: PerfTrade[] = [];
  const meta: TradeMeta[] = [];
  const flows: PerfFlow[] = [];
  const px = (m: string, t: number) => market.price(m, t) ?? 0;

  const deposit = (t: number, usd: number) => {
    const q = usd / px(quoteMint, t);
    holdings.set(quoteMint, (holdings.get(quoteMint) ?? 0) + q);
    flows.push({ ts: t, mint: quoteMint, qty: q });
  };
  const portfolioUsd = (t: number) => {
    let v = 0;
    for (const [m, q] of holdings) v += q * px(m, t);
    return v;
  };
  deposit(start, p.initialUsd);

  const swap = (t: number, inMint: string, inQty: number, outMint: string) => {
    const usd = inQty * px(inMint, t);
    const outQty = (usd * (1 - 0.0025)) / px(outMint, t); // fees + price impact
    meta.push({ portfolioBeforeUsd: portfolioUsd(t), qtyBefore: holdings.get(inMint) ?? 0 });
    holdings.set(inMint, (holdings.get(inMint) ?? 0) - inQty);
    holdings.set(outMint, (holdings.get(outMint) ?? 0) + outQty);
    trades.push({ ts: t, inMint, inQty, outMint, outQty, usdValue: usd });
  };

  let t = start + r.exp(DAY / p.tradesPerDay);
  let nextFlowCheck = start + 30 * DAY;
  while (t < asOf) {
    if (t > nextFlowCheck) {
      if (r.next() < 0.25) deposit(t, p.initialUsd * (0.1 + r.next() * 0.3));
      else if (r.next() < 0.15) {
        const q = (holdings.get(quoteMint) ?? 0) * 0.2;
        if (q > 0) {
          holdings.set(quoteMint, (holdings.get(quoteMint) ?? 0) - q);
          flows.push({ ts: t, mint: quoteMint, qty: -q });
        }
      }
      nextFlowCheck += 30 * DAY;
    }

    // Exits first: positions past their planned hold, or through the stop.
    let acted = false;
    for (const [mint, h] of held) {
      const price = px(mint, t);
      const stopped = p.stopLoss !== null && price < h.entry * (1 - p.stopLoss);
      if (t >= h.until || stopped) {
        const q = holdings.get(mint) ?? 0;
        const partial = !stopped && r.next() < 0.3;
        const sellQty = partial ? q * (0.4 + r.next() * 0.3) : q;
        if (sellQty * price > 1) swap(t, mint, sellQty, quoteMint);
        if (partial) h.until = t + r.exp(p.holdDays * DAY * 0.5);
        else held.delete(mint);
        acted = true;
        break;
      }
    }

    if (!acted) {
      const cashUsd = (holdings.get(quoteMint) ?? 0) * px(quoteMint, t);
      const budget = portfolioUsd(t) * p.sizeFrac * (0.6 + r.next() * 0.8);
      if (cashUsd > budget * 0.5 && held.size < 6) {
        const candidates = p.tokens.map((i) => TOKENS[i]!);
        let choice = r.pick(candidates);
        if (r.next() < p.skill) {
          // "Skill": favour tokens with better forward drift over the planned hold window.
          const horizon = Math.max(p.holdDays, 0.5) * DAY;
          choice = candidates.reduce((best, c) =>
            px(c.mint, t + horizon) / px(c.mint, t) > px(best.mint, t + horizon) / px(best.mint, t) ? c : best,
          );
        }
        const spend = Math.min(budget, cashUsd * 0.98) / px(quoteMint, t);
        if (spend * px(quoteMint, t) > 5) {
          swap(t, quoteMint, spend, choice.mint);
          const existing = held.get(choice.mint);
          if (!existing) {
            held.set(choice.mint, { since: t, until: t + r.exp(p.holdDays * DAY), entry: px(choice.mint, t) });
          }
        }
      }
    }
    t += r.exp(DAY / p.tradesPerDay);
  }
  return { persona: p, wallet: demoAddress(`wallet-${p.slug}`), start, trades, meta, flows };
}

// ───────────────────────── Assembly through @lens/core ─────────────────────────

function sampleSpark(equity: PerformanceResult['equity'], n = 60): number[] {
  if (equity.length === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.round((i / (n - 1)) * (equity.length - 1));
    out.push(equity[idx]!.index);
  }
  return out;
}

function return30d(equity: PerformanceResult['equity']): number | null {
  if (equity.length < 31) return null;
  return equity[equity.length - 1]!.index / equity[equity.length - 31]!.index - 1;
}

interface Built {
  summary: StrategySummary;
  detail: StrategyDetail;
  sim: SimResult;
}

function build(sim: SimResult, market: Market, asOf: number): Built {
  const p = sim.persona;
  const perf = computePerformance({ trades: sim.trades, flows: sim.flows, price: market.price, asOf });
  const totalTxs = Math.round(perf.tradeCount / (1 - (p.unclassifiedShare ?? 0.02)));
  const verification = verificationLabel({
    ownershipProved: true,
    backfillComplete: p.backfillComplete ?? true,
    tradeCount: perf.tradeCount,
    unpricedTrades: perf.unpricedTrades,
    unclassifiedTxs: totalTxs - perf.tradeCount,
    totalTxs,
  }) as Verification;

  const largestExposure = perf.exposure.find((e) => e.mint !== 'SOL' && e.mint !== USDC_MINT)?.share ?? 0;
  const risk = riskLevel({
    maxDrawdown: perf.maxDrawdown,
    largestExposure,
    typicalHoldSeconds: perf.avgHoldSeconds,
    tradeCount: perf.tradeCount,
  });
  const ageDays = perf.firstTradeAt ? (asOf - perf.firstTradeAt) / DAY : 0;

  const metrics: StrategyMetrics | null =
    verification === 'indexing'
      ? null
      : {
          asOf,
          totalReturn: perf.totalReturn,
          totalPnlUsd: perf.totalPnlUsd,
          realizedPnlUsd: perf.realizedPnlUsd,
          unrealizedPnlUsd: perf.unrealizedPnlUsd,
          winRate: perf.winRate,
          maxDrawdown: perf.maxDrawdown,
          tradeCount: perf.tradeCount,
          avgHoldSeconds: perf.avgHoldSeconds,
          tradesPerWeek: perf.tradesPerWeek,
          firstTradeAt: perf.firstTradeAt,
          riskLevel: risk.level,
          riskReasons: risk.reasons,
          consistencyScore: consistencyScore({
            positiveWeekShare: perf.positiveWeekShare,
            totalReturn: perf.totalReturn,
            maxDrawdown: perf.maxDrawdown,
            ageDays,
            tradeCount: perf.tradeCount,
          }),
          return30d: return30d(perf.equity),
          unpricedTrades: perf.unpricedTrades,
          unclassifiedTxs: totalTxs - perf.tradeCount,
          sparkline: sampleSpark(perf.equity),
        };

  const summary: StrategySummary = {
    id: `demo-${p.slug}`,
    slug: p.slug,
    name: p.name,
    description: p.description,
    style: p.style,
    walletAddress: sim.wallet,
    creatorName: p.creator,
    verification,
    isDemo: true,
    createdAt: sim.start,
    followerCount: p.followers,
    newFollowers7d: p.newFollowers7d,
    metrics,
  };

  const recentTrades: TradeView[] = sim.trades
    .slice(-40)
    .reverse()
    .map((t, i) => ({
      id: `${p.slug}-${sim.trades.length - i}`,
      signature: null,
      ts: t.ts,
      side: t.inMint === USDC_MINT || t.inMint === 'SOL' ? 'buy' : t.outMint === USDC_MINT || t.outMint === 'SOL' ? 'sell' : 'swap',
      venue: ['jupiter', 'jupiter', 'jupiter', 'raydium', 'orca', 'meteora'][hash(`${p.slug}${i}`) % 6]!,
      input: { mint: t.inMint, symbol: symbolOf(t.inMint), amount: t.inQty },
      output: { mint: t.outMint, symbol: symbolOf(t.outMint), amount: t.outQty },
      usdValue: t.usdValue,
    }));

  const positions: PositionView[] = perf.positions.map((pos) => ({
    token: { mint: pos.mint, symbol: symbolOf(pos.mint) },
    quantity: pos.quantity,
    costBasisUsd: pos.costBasisUsd,
    valueUsd: pos.valueUsd,
    unrealizedPnlUsd: pos.unrealizedPnlUsd,
    realizedPnlUsd: pos.realizedPnlUsd,
    openedAt: pos.openedAt,
  }));

  const detail: StrategyDetail = {
    ...summary,
    equity: verification === 'indexing' ? [] : perf.equity.map((e) => ({ ts: e.ts, index: e.index })),
    positions: verification === 'indexing' ? [] : positions,
    exposure: verification === 'indexing'
      ? []
      : perf.exposure.map((e) => ({ token: { mint: e.mint, symbol: symbolOf(e.mint) }, share: e.share, valueUsd: e.valueUsd })),
    recentTrades: verification === 'indexing' ? [] : recentTrades,
    sellEvents: perf.sellEvents,
    untrackedSells: perf.untrackedSells,
  };
  return { summary, detail, sim };
}

// ───────────────────────── Simulated follower (dashboard) ─────────────────────────

const FOLLOWS = [
  { slug: 'meridian-rotation', allocationUsd: 2_500, sinceDays: 75 },
  { slug: 'atlas-systematic', allocationUsd: 1_500, sinceDays: 52 },
  { slug: 'kestrel-momentum', allocationUsd: 1_000, sinceDays: 28 },
];
const FOLLOWER_RISK = { maxTradeUsd: 300, minTradeUsd: 10, maxTokenExposurePct: 0.35 };
const LATENCY_SLIPPAGE = 0.004; // follower fills modelled 0.4% worse than creator
const NETWORK_FEE_SOL = 0.000105;

function simulateFollower(built: Map<string, Built>, market: Market, asOf: number): DashboardView {
  const r = rng(hash('demo-follower'));
  const follows: FollowView[] = [];
  const activity: ActivityView[] = [];
  const positions: DashboardView['positions'] = [];
  const allTrades: PerfTrade[] = [];
  const allFlows: PerfFlow[] = [];
  const totals = { allocatedUsd: 0, valueUsd: 0, realizedPnlUsd: 0, unrealizedPnlUsd: 0, activeStrategies: 0 };

  for (const f of FOLLOWS) {
    const b = built.get(f.slug);
    if (!b) continue;
    const since = asOf - f.sinceDays * DAY;
    const quoteMint = USDC_MINT;
    const hold = new Map<string, number>([[quoteMint, f.allocationUsd]]);
    const trades: PerfTrade[] = [];
    const flows: PerfFlow[] = [{ ts: since, mint: quoteMint, qty: f.allocationUsd }];
    let copied = 0;
    let skipped = 0;

    b.sim.trades.forEach((ct, i) => {
      if (ct.ts < since) return;
      const m = b.sim.meta[i]!;
      const ts = ct.ts + 2_000 + Math.floor(r.next() * 4_000); // detection + execution latency
      const isBuy = ct.inMint === USDC_MINT || ct.inMint === 'SOL';
      const token = isBuy ? ct.outMint : ct.inMint;
      const price = market.price(token, ts) ?? 0;
      const base = {
        id: `${f.slug}-${i}`,
        ts,
        strategySlug: f.slug,
        strategyName: b.summary.name,
        side: (isBuy ? 'buy' : 'sell') as 'buy' | 'sell',
        signature: null,
      };

      if (isBuy) {
        const exposure = (hold.get(token) ?? 0) * price;
        const sizing = sizeBuy(
          { creatorTradeUsd: ct.usdValue ?? 0, creatorPortfolioUsd: m.portfolioBeforeUsd },
          {
            allocationUsd: f.allocationUsd,
            model: { kind: 'proportional' },
            ...FOLLOWER_RISK,
            availableQuoteUsd: hold.get(quoteMint) ?? 0,
            currentTokenExposureUsd: exposure,
          },
        );
        const input = { mint: quoteMint, symbol: 'USDC', amount: sizing.action === 'buy' ? sizing.usd : 0 };
        if (sizing.action === 'skip') {
          skipped++;
          activity.push({ ...base, status: 'skipped', reason: sizing.reason, input, output: { mint: token, symbol: symbolOf(token), amount: 0 }, usdValue: sizing.rawUsd, feeUsd: null });
          return;
        }
        if (r.next() < 0.03) {
          activity.push({ ...base, status: 'failed', reason: 'slippage_exceeded', input, output: { mint: token, symbol: symbolOf(token), amount: 0 }, usdValue: sizing.usd, feeUsd: NETWORK_FEE_SOL * (market.price('SOL', ts) ?? 0) });
          return;
        }
        const outQty = (sizing.usd * (1 - LATENCY_SLIPPAGE)) / price;
        hold.set(quoteMint, (hold.get(quoteMint) ?? 0) - sizing.usd);
        hold.set(token, (hold.get(token) ?? 0) + outQty);
        trades.push({ ts, inMint: quoteMint, inQty: sizing.usd, outMint: token, outQty, usdValue: sizing.usd });
        copied++;
        activity.push({ ...base, status: 'confirmed', reason: null, input, output: { mint: token, symbol: symbolOf(token), amount: outQty }, usdValue: sizing.usd, feeUsd: NETWORK_FEE_SOL * (market.price('SOL', ts) ?? 0) });
      } else {
        const sizing = sizeSell(
          { creatorQtySold: ct.inQty, creatorQtyBefore: m.qtyBefore },
          { followerQty: hold.get(token) ?? 0, priceUsd: price, minTradeUsd: FOLLOWER_RISK.minTradeUsd },
        );
        if (sizing.action === 'skip') {
          // Not holding the token is the normal case when the matching buy was skipped; only surface other reasons.
          if (sizing.reason !== 'no_position') {
            skipped++;
            activity.push({ ...base, status: 'skipped', reason: sizing.reason, input: { mint: token, symbol: symbolOf(token), amount: 0 }, output: { mint: quoteMint, symbol: 'USDC', amount: 0 }, usdValue: null, feeUsd: null });
          }
          return;
        }
        const proceeds = sizing.qty * price * (1 - LATENCY_SLIPPAGE);
        hold.set(token, (hold.get(token) ?? 0) - sizing.qty);
        hold.set(quoteMint, (hold.get(quoteMint) ?? 0) + proceeds);
        trades.push({ ts, inMint: token, inQty: sizing.qty, outMint: quoteMint, outQty: proceeds, usdValue: proceeds });
        copied++;
        activity.push({ ...base, status: 'confirmed', reason: null, input: { mint: token, symbol: symbolOf(token), amount: sizing.qty }, output: { mint: quoteMint, symbol: 'USDC', amount: proceeds }, usdValue: proceeds, feeUsd: NETWORK_FEE_SOL * (market.price('SOL', ts) ?? 0) });
      }
    });

    const perf = computePerformance({ trades, flows, price: market.price, asOf });
    allTrades.push(...trades);
    allFlows.push(...flows);
    follows.push({
      id: `demo-follow-${f.slug}`,
      strategy: { slug: b.summary.slug, name: b.summary.name, creatorName: b.summary.creatorName, verification: b.summary.verification, isDemo: true },
      status: f.slug === 'kestrel-momentum' ? 'paused' : 'active',
      mode: 'assisted',
      allocationUsd: f.allocationUsd,
      valueUsd: perf.portfolioValueUsd,
      realizedPnlUsd: perf.realizedPnlUsd,
      unrealizedPnlUsd: perf.unrealizedPnlUsd,
      copiedTrades: copied,
      skippedTrades: skipped,
      since,
    });
    for (const pos of perf.positions) {
      positions.push({
        strategySlug: f.slug,
        token: { mint: pos.mint, symbol: symbolOf(pos.mint) },
        quantity: pos.quantity,
        costBasisUsd: pos.costBasisUsd,
        valueUsd: pos.valueUsd,
        unrealizedPnlUsd: pos.unrealizedPnlUsd,
        realizedPnlUsd: pos.realizedPnlUsd,
        openedAt: pos.openedAt,
      });
    }
    totals.allocatedUsd += f.allocationUsd;
    totals.valueUsd += perf.portfolioValueUsd;
    totals.realizedPnlUsd += perf.realizedPnlUsd;
    totals.unrealizedPnlUsd += perf.unrealizedPnlUsd;
  }
  totals.activeStrategies = follows.filter((f) => f.status === 'active').length;
  const combined = computePerformance({ trades: allTrades, flows: allFlows, price: market.price, asOf });
  activity.sort((a, b) => b.ts - a.ts);
  return {
    isDemo: true,
    totals,
    follows,
    positions: positions.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)),
    activity: activity.slice(0, 150),
    equity: combined.equity.map((e) => ({ ts: e.ts, index: e.index })),
  };
}

// ───────────────────────── Repository ─────────────────────────

interface Dataset {
  key: number;
  built: Map<string, Built>;
  dashboard: DashboardView;
}
let cache: Dataset | null = null;

function dataset(): Dataset {
  const asOf = Math.floor(Date.now() / 3_600_000) * 3_600_000; // stable within the hour
  if (cache && cache.key === asOf) return cache;
  const market = new Market(Math.ceil((asOf - ORIGIN) / DAY) + 2);
  const built = new Map<string, Built>();
  for (const p of PERSONAS) built.set(p.slug, build(simulateTrader(p, market, asOf), market, asOf));
  cache = { key: asOf, built, dashboard: simulateFollower(built, market, asOf) };
  return cache;
}

export const demoRepository: Repository = {
  mode: 'demo',
  async listStrategies() {
    return [...dataset().built.values()].map((b) => b.summary);
  },
  async getStrategy(slug) {
    return dataset().built.get(slug)?.detail ?? null;
  },
  async getDashboard() {
    return dataset().dashboard;
  },
};
