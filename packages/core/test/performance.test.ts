import { describe, expect, it } from 'vitest';
import { computePerformance, type PriceFn } from '../src/performance';
import { USDC_MINT } from '../src/assets';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);
const TOK = 'TOKEN';

/** Piecewise price table: latest point at or before ts. */
function table(points: Record<string, Array<[number, number]>>): PriceFn {
  return (mint, ts) => {
    const series = points[mint];
    if (!series) return null;
    let p: number | null = null;
    for (const [t, v] of series) if (t <= ts) p = v;
    return p;
  };
}

describe('computePerformance', () => {
  it('computes FIFO realized PnL, win rate and hold time', () => {
    const price = table({ [TOK]: [[T0, 1], [T0 + 2 * DAY, 2], [T0 + 4 * DAY, 0.5]] });
    const r = computePerformance({
      flows: [{ ts: T0, mint: USDC_MINT, qty: 1_000 }],
      trades: [
        { ts: T0 + 1000, inMint: USDC_MINT, inQty: 100, outMint: TOK, outQty: 100, usdValue: 100 }, // lot A @1
        { ts: T0 + DAY, inMint: USDC_MINT, inQty: 100, outMint: TOK, outQty: 50, usdValue: 100 }, // lot B @2
        { ts: T0 + 2 * DAY, inMint: TOK, inQty: 120, outMint: USDC_MINT, outQty: 240, usdValue: 240 }, // sells A + 20 of B
        { ts: T0 + 4 * DAY, inMint: TOK, inQty: 30, outMint: USDC_MINT, outQty: 15, usdValue: 15 }, // sells rest of B
      ],
      price,
      asOf: T0 + 5 * DAY,
    });
    // Sell 1: proceeds 240, cost 100 + 20*2 = 140 → +100. Sell 2: proceeds 15, cost 60 → −45.
    expect(r.realizedPnlUsd).toBeCloseTo(55, 9);
    expect(r.sellEvents).toBe(2);
    expect(r.winRate).toBe(0.5);
    expect(r.unrealizedPnlUsd).toBeCloseTo(0, 9);
    expect(r.positions).toHaveLength(0);
    expect(r.tradeCount).toBe(4);
    expect(r.avgHoldSeconds).toBeGreaterThan(0);
    // Final cash 1000 - 200 + 240 + 15 = 1055 → 5.5% return with a single deposit.
    expect(r.totalReturn).toBeCloseTo(0.055, 9);
  });

  it('neutralises deposits and withdrawals in the time-weighted return', () => {
    const price = table({ [TOK]: [[T0, 1], [T0 + DAY, 1.1]] });
    const r = computePerformance({
      flows: [
        { ts: T0, mint: USDC_MINT, qty: 100 },
        { ts: T0 + DAY + 10, mint: USDC_MINT, qty: 10_000 }, // big deposit, not performance
      ],
      trades: [{ ts: T0 + 1, inMint: USDC_MINT, inQty: 100, outMint: TOK, outQty: 100, usdValue: 100 }],
      price,
      asOf: T0 + 2 * DAY,
    });
    expect(r.totalReturn).toBeCloseTo(0.1, 9);
    expect(r.unrealizedPnlUsd).toBeCloseTo(10, 9);
  });

  it('measures max drawdown on the index', () => {
    const price = table({ [TOK]: [[T0, 1], [T0 + DAY, 2], [T0 + 2 * DAY, 1], [T0 + 3 * DAY, 1.5]] });
    const r = computePerformance({
      flows: [{ ts: T0, mint: TOK, qty: 10 }],
      trades: [],
      price,
      asOf: T0 + 3 * DAY + 1,
    });
    expect(r.maxDrawdown).toBeCloseTo(0.5, 9);
    expect(r.currentDrawdown).toBeCloseTo(0.25, 9);
    expect(r.totalReturn).toBeCloseTo(0.5, 9);
  });

  it('does not guess cost basis for unpriced trades or untracked sells', () => {
    const r = computePerformance({
      flows: [{ ts: T0, mint: TOK, qty: 50 }], // tokens arrived by transfer: no cost basis
      trades: [
        { ts: T0 + 1, inMint: 'MYSTERY', inQty: 1, outMint: 'OTHER', outQty: 1, usdValue: null },
        { ts: T0 + 2, inMint: TOK, inQty: 50, outMint: USDC_MINT, outQty: 50, usdValue: 50 },
      ],
      price: () => null,
      asOf: T0 + DAY,
    });
    expect(r.unpricedTrades).toBe(1);
    expect(r.untrackedSells).toBe(1);
    expect(r.realizedPnlUsd).toBe(0);
    expect(r.winRate).toBeNull();
  });

  it('returns an empty but well-formed result with no data', () => {
    const r = computePerformance({ trades: [], price: () => null, asOf: T0 });
    expect(r.totalReturn).toBe(0);
    expect(r.equity).toEqual([]);
    expect(r.winRate).toBeNull();
  });
});
