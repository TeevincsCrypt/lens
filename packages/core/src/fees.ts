/**
 * Profit share on copied trades. Spec: docs/BUSINESS.md "Profit share".
 *
 * On every copied SELL that realizes profit, the follower pays a share of that profit:
 *   - creatorBps (default 70 = 0.7%) to the strategy creator
 *   - platformBps (default 30 = 0.3%) to LENS
 *
 * Rules (each enforced here and covered by tests):
 *   1. Only realized profit is charged. Buys and unrealized gains are never charged.
 *   2. Profit is measured per follow, cumulatively, against a high-water mark (HWM).
 *      A fee is due only on the part of cumulative realized PnL above the HWM.
 *   3. Losses must be recovered before any new fee: the HWM never moves down.
 *   4. The same profit is never charged twice: when a fee is charged, the HWM rises to
 *      the cumulative PnL that was charged on, so that profit is below the HWM forever.
 *   5. If the fee would be dust (below `minFeeUsd`), nothing is charged and the HWM does
 *      not move, so that profit stays chargeable once, later.
 */

export const CREATOR_FEE_BPS = 70;
export const PLATFORM_FEE_BPS = 30;
const BPS = 10_000;

export interface ProfitShareInput {
  /** Cumulative realized PnL of the follow before this trade (USD, gross of fees). */
  realizedPnlBeforeUsd: number;
  /** Realized PnL of this trade (USD). Negative for a losing sell; 0 for buys. */
  tradePnlUsd: number;
  /** Highest cumulative realized PnL that has already been charged. Starts at 0. */
  highWaterMarkUsd: number;
  creatorBps?: number;
  platformBps?: number;
  /** Smallest total fee worth charging on-chain. Default $0.01. */
  minFeeUsd?: number;
}

export interface ProfitShare {
  /** Profit this fee is charged on (USD). 0 when nothing is due. */
  profitBaseUsd: number;
  creatorFeeUsd: number;
  platformFeeUsd: number;
  totalFeeUsd: number;
  charged: boolean;
  realizedPnlAfterUsd: number;
  highWaterMarkAfterUsd: number;
}

export function computeProfitShare(i: ProfitShareInput): ProfitShare {
  const creatorBps = i.creatorBps ?? CREATOR_FEE_BPS;
  const platformBps = i.platformBps ?? PLATFORM_FEE_BPS;
  const minFee = i.minFeeUsd ?? 0.01;
  if (!Number.isFinite(i.realizedPnlBeforeUsd) || !Number.isFinite(i.tradePnlUsd) || !Number.isFinite(i.highWaterMarkUsd)) {
    throw new Error('computeProfitShare: non-finite input');
  }
  if (creatorBps < 0 || platformBps < 0 || creatorBps + platformBps > BPS) {
    throw new Error('computeProfitShare: invalid fee bps');
  }
  const hwm = Math.max(0, i.highWaterMarkUsd);
  const after = i.realizedPnlBeforeUsd + i.tradePnlUsd;
  const none: ProfitShare = {
    profitBaseUsd: 0,
    creatorFeeUsd: 0,
    platformFeeUsd: 0,
    totalFeeUsd: 0,
    charged: false,
    realizedPnlAfterUsd: after,
    highWaterMarkAfterUsd: hwm,
  };
  // Only a profitable trade can trigger a fee, and only above the HWM.
  if (!(i.tradePnlUsd > 0) || after <= hwm) return none;

  const base = after - hwm;
  const creator = (base * creatorBps) / BPS;
  const platform = (base * platformBps) / BPS;
  if (creator + platform < minFee) return none;
  return {
    profitBaseUsd: base,
    creatorFeeUsd: creator,
    platformFeeUsd: platform,
    totalFeeUsd: creator + platform,
    charged: true,
    realizedPnlAfterUsd: after,
    highWaterMarkAfterUsd: after,
  };
}

/** USD → raw base units of a token, rounded DOWN so the follower is never overcharged. */
export function usdToRaw(usd: number, priceUsd: number, decimals: number): bigint {
  if (!(usd > 0) || !(priceUsd > 0)) return 0n;
  const units = (usd / priceUsd) * 10 ** decimals;
  if (!Number.isFinite(units)) return 0n;
  return BigInt(Math.floor(units));
}

// ───────────── Follower position accounting (average cost) ─────────────

export interface CostPosition {
  /** Raw base units held through LENS copies. */
  quantity: bigint;
  /** Total USD cost of `quantity`. */
  costBasisUsd: number;
  realizedPnlUsd: number;
}

export const EMPTY_POSITION: CostPosition = { quantity: 0n, costBasisUsd: 0, realizedPnlUsd: 0 };

export function applyBuy(p: CostPosition, qty: bigint, costUsd: number): CostPosition {
  if (qty <= 0n) throw new Error('applyBuy: qty must be positive');
  return { quantity: p.quantity + qty, costBasisUsd: p.costBasisUsd + Math.max(0, costUsd), realizedPnlUsd: p.realizedPnlUsd };
}

/**
 * Sell `qty` for `proceedsUsd`. Cost is released pro-rata (average cost). Selling more
 * than the tracked quantity is clamped: the untracked part has unknown cost and is
 * treated as zero-PnL (it cannot create chargeable profit).
 */
export function applySell(
  p: CostPosition,
  qty: bigint,
  proceedsUsd: number,
): { position: CostPosition; costReleasedUsd: number; pnlUsd: number } {
  if (qty <= 0n) throw new Error('applySell: qty must be positive');
  if (p.quantity <= 0n) {
    return { position: p, costReleasedUsd: 0, pnlUsd: 0 };
  }
  const tracked = qty > p.quantity ? p.quantity : qty;
  const share = Number(tracked) / Number(p.quantity);
  const costReleased = p.costBasisUsd * share;
  const trackedProceeds = proceedsUsd * (Number(tracked) / Number(qty));
  const pnl = trackedProceeds - costReleased;
  const remaining = p.quantity - tracked;
  return {
    position: {
      quantity: remaining,
      costBasisUsd: remaining === 0n ? 0 : p.costBasisUsd - costReleased,
      realizedPnlUsd: p.realizedPnlUsd + pnl,
    },
    costReleasedUsd: costReleased,
    pnlUsd: pnl,
  };
}
