/**
 * Follower trade sizing. See docs/EXECUTION.md §3 — this file is the implementation
 * of that spec; keep them in sync.
 *
 * Sizing is done in USD (number) for buys and in fractional quantity for sells.
 * Conversion to raw token base units happens at quote time.
 */

export type SizingModel =
  | { kind: 'proportional' }
  | { kind: 'fixed_amount'; usd: number }
  | { kind: 'fixed_pct'; pct: number };

export interface FollowerSizingContext {
  allocationUsd: number;
  model: SizingModel;
  maxTradeUsd: number;
  minTradeUsd: number;
  /** Fraction of allocation (0-1] allowed in a single token. */
  maxTokenExposurePct: number;
  /** USD value of the quote asset available to spend. */
  availableQuoteUsd: number;
  /** Current USD value the follower already holds in the token being bought. */
  currentTokenExposureUsd: number;
}

export interface BuySignal {
  creatorTradeUsd: number;
  /** Creator portfolio value immediately before the trade; null when unknown. */
  creatorPortfolioUsd: number | null;
}

export type SizingStep = 'raw' | 'max_trade' | 'available_balance' | 'token_exposure';

export type BuySizing =
  | { action: 'buy'; usd: number; rawUsd: number; limitedBy: SizingStep[] }
  | { action: 'skip'; reason: SkipReason; rawUsd: number | null };

export type SkipReason =
  | 'creator_portfolio_unknown'
  | 'invalid_signal'
  | 'below_minimum'
  | 'exposure_limit_reached'
  | 'insufficient_balance'
  | 'no_position'
  | 'invalid_settings';

const EPS = 1e-9;

export function sizeBuy(signal: BuySignal, ctx: FollowerSizingContext): BuySizing {
  if (!validSettings(ctx)) return { action: 'skip', reason: 'invalid_settings', rawUsd: null };
  if (!(signal.creatorTradeUsd > 0)) return { action: 'skip', reason: 'invalid_signal', rawUsd: null };

  let raw: number;
  switch (ctx.model.kind) {
    case 'proportional': {
      const p = signal.creatorPortfolioUsd;
      if (p === null || !(p > 0)) return { action: 'skip', reason: 'creator_portfolio_unknown', rawUsd: null };
      // A creator can't spend more than their portfolio; clamp to 100% for safety.
      raw = Math.min(signal.creatorTradeUsd / p, 1) * ctx.allocationUsd;
      break;
    }
    case 'fixed_amount':
      raw = ctx.model.usd;
      break;
    case 'fixed_pct':
      raw = ctx.model.pct * ctx.allocationUsd;
      break;
  }

  const limitedBy: SizingStep[] = [];
  let usd = raw;
  const cap = (value: number, step: SizingStep) => {
    if (value < usd - EPS) {
      usd = value;
      limitedBy.push(step);
    }
  };
  cap(ctx.maxTradeUsd, 'max_trade');
  cap(Math.max(ctx.availableQuoteUsd, 0), 'available_balance');
  const exposureRoom = ctx.maxTokenExposurePct * ctx.allocationUsd - ctx.currentTokenExposureUsd;
  cap(Math.max(exposureRoom, 0), 'token_exposure');

  if (usd < ctx.minTradeUsd - EPS || usd <= 0) {
    // Report the binding constraint so the follower understands why nothing happened.
    const last = limitedBy[limitedBy.length - 1];
    const reason: SkipReason =
      last === 'token_exposure'
        ? 'exposure_limit_reached'
        : last === 'available_balance'
          ? 'insufficient_balance'
          : 'below_minimum';
    return { action: 'skip', reason, rawUsd: raw };
  }
  return { action: 'buy', usd: round2(usd), rawUsd: raw, limitedBy };
}

export interface SellSignal {
  /** Quantity the creator sold (UI units). */
  creatorQtySold: number;
  /** Creator's quantity held immediately before the sell (UI units). */
  creatorQtyBefore: number;
}

export interface FollowerSellContext {
  followerQty: number;
  /** Current price of the token in USD (for the minimum check); null if unknown. */
  priceUsd: number | null;
  minTradeUsd: number;
}

export type SellSizing =
  | { action: 'sell'; qty: number; fraction: number; closesPosition: boolean }
  | { action: 'skip'; reason: SkipReason };

export function sizeSell(signal: SellSignal, ctx: FollowerSellContext): SellSizing {
  if (!(ctx.followerQty > 0)) return { action: 'skip', reason: 'no_position' };
  if (!(signal.creatorQtySold > 0) || !(signal.creatorQtyBefore > 0)) {
    return { action: 'skip', reason: 'invalid_signal' };
  }
  const fraction = Math.min(signal.creatorQtySold / signal.creatorQtyBefore, 1);
  // Treat a ≥99.5% sell as a full exit so followers aren't left with dust.
  const closesPosition = fraction >= 0.995;
  const qty = closesPosition ? ctx.followerQty : ctx.followerQty * fraction;

  if (!closesPosition && ctx.priceUsd !== null && qty * ctx.priceUsd < ctx.minTradeUsd - EPS) {
    return { action: 'skip', reason: 'below_minimum' };
  }
  return { action: 'sell', qty, fraction: closesPosition ? 1 : fraction, closesPosition };
}

function validSettings(ctx: FollowerSizingContext): boolean {
  const m = ctx.model;
  if (!(ctx.allocationUsd > 0) || !(ctx.maxTradeUsd > 0) || ctx.minTradeUsd < 0) return false;
  if (ctx.minTradeUsd > ctx.maxTradeUsd) return false;
  if (!(ctx.maxTokenExposurePct > 0 && ctx.maxTokenExposurePct <= 1)) return false;
  if (m.kind === 'fixed_amount' && !(m.usd > 0)) return false;
  if (m.kind === 'fixed_pct' && !(m.pct > 0 && m.pct <= 1)) return false;
  return true;
}

function round2(n: number): number {
  return Math.floor(n * 100 + EPS) / 100;
}
