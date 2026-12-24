import { describe, expect, it } from 'vitest';
import { EMPTY_POSITION, applyBuy, applySell, computeProfitShare, usdToRaw } from '../src/fees';

const share = (before: number, trade: number, hwm: number, extra: Partial<Parameters<typeof computeProfitShare>[0]> = {}) =>
  computeProfitShare({ realizedPnlBeforeUsd: before, tradePnlUsd: trade, highWaterMarkUsd: hwm, ...extra });

describe('computeProfitShare', () => {
  it('charges 0.7% to the creator and 0.3% to LENS on new realized profit', () => {
    const s = share(0, 100, 0);
    expect(s.charged).toBe(true);
    expect(s.profitBaseUsd).toBeCloseTo(100);
    expect(s.creatorFeeUsd).toBeCloseTo(0.7);
    expect(s.platformFeeUsd).toBeCloseTo(0.3);
    expect(s.totalFeeUsd).toBeCloseTo(1);
    expect(s.highWaterMarkAfterUsd).toBeCloseTo(100);
  });

  it('never charges a losing or flat trade', () => {
    expect(share(50, -20, 50).charged).toBe(false);
    expect(share(50, 0, 0).charged).toBe(false);
  });

  it('never charges the same profit twice', () => {
    const first = share(0, 100, 0);
    // A second sell with zero extra profit beyond the HWM is not charged.
    const again = share(first.realizedPnlAfterUsd, 0.0001, first.highWaterMarkAfterUsd, { minFeeUsd: 0 });
    expect(again.profitBaseUsd).toBeCloseTo(0.0001);
    // And total charged base across both equals total profit, not more.
    expect(first.profitBaseUsd + again.profitBaseUsd).toBeCloseTo(100.0001);
  });

  it('requires losses to be recovered before charging again', () => {
    const a = share(0, 100, 0); // +100, charged, HWM 100
    const b = share(a.realizedPnlAfterUsd, -60, a.highWaterMarkAfterUsd); // 40, below HWM
    expect(b.charged).toBe(false);
    expect(b.highWaterMarkAfterUsd).toBe(100);
    const c = share(b.realizedPnlAfterUsd, 50, b.highWaterMarkAfterUsd); // 90, still below HWM
    expect(c.charged).toBe(false);
    const d = share(c.realizedPnlAfterUsd, 30, c.highWaterMarkAfterUsd); // 120, 20 above HWM
    expect(d.charged).toBe(true);
    expect(d.profitBaseUsd).toBeCloseTo(20);
    expect(d.creatorFeeUsd).toBeCloseTo(0.14);
    expect(d.platformFeeUsd).toBeCloseTo(0.06);
  });

  it('leaves dust uncharged without moving the HWM, so it is charged once later', () => {
    const tiny = share(0, 0.5, 0); // fee 0.005 < 0.01
    expect(tiny.charged).toBe(false);
    expect(tiny.highWaterMarkAfterUsd).toBe(0);
    const next = share(tiny.realizedPnlAfterUsd, 2, tiny.highWaterMarkAfterUsd);
    expect(next.charged).toBe(true);
    expect(next.profitBaseUsd).toBeCloseTo(2.5);
  });

  it('only charges the part above the HWM when a trade crosses it', () => {
    const s = share(-30, 50, 0); // cumulative goes from -30 to +20
    expect(s.profitBaseUsd).toBeCloseTo(20);
  });

  it('rejects invalid input', () => {
    expect(() => share(Number.NaN, 1, 0)).toThrow();
    expect(() => share(0, 1, 0, { creatorBps: 9000, platformBps: 2000 })).toThrow();
  });

  it('the sum of all fees over a sequence never exceeds 1% of peak realized profit', () => {
    const trades = [40, -10, 25, -50, 80, 5, -5, 30];
    let pnl = 0;
    let hwm = 0;
    let fees = 0;
    let peak = 0;
    for (const t of trades) {
      const s = share(pnl, t, hwm, { minFeeUsd: 0 });
      fees += s.totalFeeUsd;
      pnl = s.realizedPnlAfterUsd;
      hwm = s.highWaterMarkAfterUsd;
      peak = Math.max(peak, pnl);
    }
    expect(fees).toBeCloseTo(peak * 0.01);
  });
});

describe('usdToRaw', () => {
  it('rounds down', () => {
    expect(usdToRaw(0.7, 1, 6)).toBe(700000n);
    expect(usdToRaw(1, 3, 6)).toBe(333333n);
    expect(usdToRaw(0, 1, 6)).toBe(0n);
    expect(usdToRaw(1, 0, 6)).toBe(0n);
  });
});

describe('average-cost positions', () => {
  it('releases cost pro-rata and books realized PnL', () => {
    let p = applyBuy(EMPTY_POSITION, 1000n, 100);
    p = applyBuy(p, 1000n, 300); // avg cost 0.2 per unit
    const s = applySell(p, 500n, 150);
    expect(s.costReleasedUsd).toBeCloseTo(100);
    expect(s.pnlUsd).toBeCloseTo(50);
    expect(s.position.quantity).toBe(1500n);
    expect(s.position.costBasisUsd).toBeCloseTo(300);
  });

  it('clamps sells beyond the tracked quantity and never invents profit', () => {
    const p = applyBuy(EMPTY_POSITION, 100n, 10);
    const s = applySell(p, 200n, 40); // half of the sold qty is untracked
    expect(s.position.quantity).toBe(0n);
    expect(s.pnlUsd).toBeCloseTo(10); // 20 tracked proceeds - 10 cost
    expect(applySell(EMPTY_POSITION, 10n, 5).pnlUsd).toBe(0);
  });
});
