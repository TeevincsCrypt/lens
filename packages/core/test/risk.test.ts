import { describe, expect, it } from 'vitest';
import { DEFAULT_RISK_SETTINGS, evaluateRisk, type RiskContext, type RiskSettings } from '../src/risk';

const s: RiskSettings = { ...DEFAULT_RISK_SETTINGS, maxTradeUsd: 100, maxDailyLossUsd: 50 };
const c: RiskContext = {
  followStatus: 'active',
  side: 'buy',
  tokenMint: 'TOKEN',
  tokenSupported: true,
  tokenLiquidityUsd: 1_000_000,
  signalAgeSeconds: 3,
  todayRealizedPnlUsd: 0,
  currentDrawdownPct: 0,
  priceImpactBps: 20,
};

describe('evaluateRisk', () => {
  it('passes a healthy buy', () => expect(evaluateRisk(s, c)).toEqual({ decision: 'ok' }));

  it.each([
    [{ followStatus: 'paused' as const }, 'follow_not_active'],
    [{ signalAgeSeconds: 31 }, 'stale_signal'],
    [{ tokenSupported: false }, 'unsupported_token'],
    [{ tokenLiquidityUsd: 10_000 }, 'insufficient_liquidity'],
    [{ tokenLiquidityUsd: null }, 'insufficient_liquidity'],
    [{ todayRealizedPnlUsd: -50 }, 'daily_loss_limit'],
    [{ priceImpactBps: 101 }, 'price_impact'],
  ])('skips %o → %s', (patch, rule) => {
    expect(evaluateRisk(s, { ...c, ...patch })).toMatchObject({ decision: 'skip', rule });
  });

  it('honours deny and allow lists', () => {
    expect(evaluateRisk({ ...s, tokenDenylist: ['TOKEN'] }, c)).toMatchObject({ rule: 'token_denied' });
    expect(evaluateRisk({ ...s, tokenAllowlist: ['OTHER'] }, c)).toMatchObject({ rule: 'token_not_allowed' });
  });

  it('pauses the follow when drawdown limit is hit', () => {
    expect(evaluateRisk(s, { ...c, currentDrawdownPct: 0.3 })).toMatchObject({ decision: 'pause', rule: 'max_drawdown' });
  });

  it('never blocks de-risking sells with buy-side rules', () => {
    const sell = {
      ...c,
      side: 'sell' as const,
      currentDrawdownPct: 0.9,
      todayRealizedPnlUsd: -1_000,
      tokenLiquidityUsd: 1,
      tokenSupported: false,
    };
    expect(evaluateRisk({ ...s, tokenDenylist: ['TOKEN'] }, sell)).toEqual({ decision: 'ok' });
  });

  it('still skips stale sells (no catching up at worse prices)', () => {
    expect(evaluateRisk(s, { ...c, side: 'sell', signalAgeSeconds: 120 })).toMatchObject({ rule: 'stale_signal' });
  });
});
