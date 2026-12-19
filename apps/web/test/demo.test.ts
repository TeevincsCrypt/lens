import { describe, expect, it } from 'vitest';
import { demoRepository } from '@/server/data/demo';

describe('demo repository (synthetic data through real analytics)', () => {
  it('produces labelled, finite metrics for every strategy', async () => {
    const list = await demoRepository.listStrategies();
    expect(list.length).toBeGreaterThan(8);
    for (const s of list) {
      expect(s.isDemo).toBe(true);
      expect(s.walletAddress.startsWith('Demo')).toBe(true);
      if (!s.metrics) continue;
      for (const v of [s.metrics.totalReturn, s.metrics.maxDrawdown, s.metrics.realizedPnlUsd, s.metrics.consistencyScore]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(s.metrics.maxDrawdown).toBeGreaterThanOrEqual(0);
      expect(s.metrics.maxDrawdown).toBeLessThan(1);
    }
    if (process.env.PRINT_DEMO) {
      console.table(list.map((s) => ({
        slug: s.slug, v: s.verification, ret: s.metrics?.totalReturn.toFixed(3), dd: s.metrics?.maxDrawdown.toFixed(3),
        win: s.metrics?.winRate?.toFixed(2), n: s.metrics?.tradeCount, risk: s.metrics?.riskLevel, score: s.metrics?.consistencyScore,
        hold: Math.round((s.metrics?.avgHoldSeconds ?? 0) / 3600),
      })));
    }
  });

  it('hides metrics while indexing and flags partial data', async () => {
    const list = await demoRepository.listStrategies();
    expect(list.find((s) => s.slug === 'first-light')).toMatchObject({ verification: 'indexing', metrics: null });
    expect(list.find((s) => s.slug === 'harbor-lp-mixed')?.verification).toBe('partial');
  });

  it('simulates a follower through the sizing engine', async () => {
    const d = await demoRepository.getDashboard(null);
    expect(d?.isDemo).toBe(true);
    expect(d!.follows).toHaveLength(3);
    expect(d!.activity.some((a) => a.status === 'confirmed')).toBe(true);
    expect(d!.activity.every((a) => a.status !== 'confirmed' || (a.usdValue ?? 0) <= 300 + 1e-6 || a.side === 'sell')).toBe(true);
    if (process.env.PRINT_DEMO) console.log(d!.totals, d!.follows.map((f) => [f.strategy.slug, f.copiedTrades, f.skippedTrades, f.valueUsd.toFixed(0)]));
  });
});
