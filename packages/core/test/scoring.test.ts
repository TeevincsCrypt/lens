import { describe, expect, it } from 'vitest';
import { consistencyScore, riskLevel, verificationLabel } from '../src/scoring';

describe('riskLevel', () => {
  it('is high when any high trigger fires', () => {
    expect(riskLevel({ maxDrawdown: 0.45, largestExposure: 0.1, typicalHoldSeconds: 86_400, tradeCount: 100 }).level).toBe('high');
    expect(riskLevel({ maxDrawdown: 0.1, largestExposure: 0.1, typicalHoldSeconds: 120, tradeCount: 100 }).level).toBe('high');
  });
  it('is medium for moderate drawdown or small samples', () => {
    expect(riskLevel({ maxDrawdown: 0.25, largestExposure: 0.1, typicalHoldSeconds: 86_400, tradeCount: 100 }).level).toBe('medium');
    expect(riskLevel({ maxDrawdown: 0.05, largestExposure: 0.1, typicalHoldSeconds: 86_400, tradeCount: 10 }).level).toBe('medium');
  });
  it('is low otherwise', () => {
    expect(riskLevel({ maxDrawdown: 0.1, largestExposure: 0.2, typicalHoldSeconds: 86_400, tradeCount: 100 })).toEqual({ level: 'low', reasons: [] });
  });
});

describe('consistencyScore', () => {
  it('does not reward raw return without drawdown control', () => {
    const steady = consistencyScore({ positiveWeekShare: 0.7, totalReturn: 0.4, maxDrawdown: 0.1, ageDays: 180, tradeCount: 200 });
    const moonshot = consistencyScore({ positiveWeekShare: 0.3, totalReturn: 5, maxDrawdown: 0.8, ageDays: 30, tradeCount: 40 });
    expect(steady).toBeGreaterThan(moonshot);
    expect(steady).toBeLessThanOrEqual(100);
  });
});

describe('verificationLabel', () => {
  const ok = { ownershipProved: true, backfillComplete: true, tradeCount: 100, unpricedTrades: 1, unclassifiedTxs: 2, totalTxs: 150 };
  it('labels correctly', () => {
    expect(verificationLabel(ok)).toBe('verified');
    expect(verificationLabel({ ...ok, unpricedTrades: 3 })).toBe('partial');
    expect(verificationLabel({ ...ok, backfillComplete: false })).toBe('indexing');
    expect(verificationLabel({ ...ok, ownershipProved: false })).toBe('unverified');
  });
});
