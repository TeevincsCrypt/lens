import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCOUNT_RULES, dailyPnl, drawdown, effectiveSlippageBps, evaluateAccountRisk, validateAccountRules, type AccountRiskContext } from '../src';

const ctx = (o: Partial<AccountRiskContext> = {}): AccountRiskContext => ({
  status: 'active', exitsWhenPaused: true, source: 'intent', side: 'buy', tradeUsd: 50, tokenLiquidityUsd: 1_000_000,
  priceImpactBps: null, tradingCapitalUsd: 1000, committedUsd: 0, tokenExposureUsd: 0, dailyPnlUsd: 0, drawdownPct: 0, ...o,
});
const R = DEFAULT_ACCOUNT_RULES;

describe('account risk', () => {
  it('allows a trade inside every limit', () => {
    expect(evaluateAccountRisk(R, ctx())).toEqual({ decision: 'ok' });
  });
  it('stopped blocks everything automated, manual closes still pass', () => {
    for (const source of ['mirror', 'exit', 'intent'] as const) {
      expect(evaluateAccountRisk(R, ctx({ status: 'stopped', source, side: 'sell' })).decision).toBe('block');
    }
    expect(evaluateAccountRisk(R, ctx({ status: 'stopped', source: 'manual', side: 'sell' })).decision).toBe('ok');
  });
  it('paused blocks mirror and intents but keeps exits running by default', () => {
    expect(evaluateAccountRisk(R, ctx({ status: 'paused', source: 'mirror' })).decision).toBe('block');
    expect(evaluateAccountRisk(R, ctx({ status: 'paused', source: 'intent' })).decision).toBe('block');
    expect(evaluateAccountRisk(R, ctx({ status: 'paused', source: 'exit', side: 'sell' })).decision).toBe('ok');
    expect(evaluateAccountRisk(R, ctx({ status: 'paused', source: 'exit', side: 'sell', exitsWhenPaused: false })).decision).toBe('block');
  });
  it('max trade, allocation and token exposure block buys', () => {
    expect(evaluateAccountRisk(R, ctx({ tradeUsd: 300 }))).toMatchObject({ decision: 'block', rule: 'account_max_trade' });
    expect(evaluateAccountRisk(R, ctx({ committedUsd: 780 }))).toMatchObject({ rule: 'account_allocation' });
    expect(evaluateAccountRisk(R, ctx({ tokenExposureUsd: 220 }))).toMatchObject({ rule: 'account_token_exposure' });
    expect(evaluateAccountRisk(R, ctx({ tradeUsd: null }))).toMatchObject({ rule: 'account_unpriced' });
  });
  it('liquidity blocks buys when low or unknown', () => {
    expect(evaluateAccountRisk(R, ctx({ tokenLiquidityUsd: 10_000 }))).toMatchObject({ rule: 'account_liquidity' });
    expect(evaluateAccountRisk(R, ctx({ tokenLiquidityUsd: null }))).toMatchObject({ rule: 'account_liquidity' });
  });
  it('daily loss and drawdown pause buys but never block sells', () => {
    expect(evaluateAccountRisk(R, ctx({ dailyPnlUsd: -100 }))).toMatchObject({ decision: 'pause', rule: 'account_daily_loss' });
    const dd = { ...R, maxDrawdownPct: { enabled: true, value: 0.2 } };
    expect(evaluateAccountRisk(dd, ctx({ drawdownPct: 0.25 }))).toMatchObject({ decision: 'pause', rule: 'account_drawdown' });
    expect(evaluateAccountRisk(dd, ctx({ side: 'sell', source: 'exit', drawdownPct: 0.5, dailyPnlUsd: -999, tradeUsd: 9999, tokenLiquidityUsd: 1 })).decision).toBe('ok');
  });
  it('slippage applies to sells too, once a quote exists', () => {
    expect(evaluateAccountRisk(R, ctx({ side: 'sell', source: 'exit', priceImpactBps: 150 }))).toMatchObject({ rule: 'account_slippage' });
    expect(evaluateAccountRisk(R, ctx({ side: 'sell', source: 'exit', priceImpactBps: 80 })).decision).toBe('ok');
  });
  it('disabled rules are ignored; no profile means status only', () => {
    const off = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, { ...v, enabled: false }])) as typeof R;
    expect(evaluateAccountRisk(off, ctx({ tradeUsd: 1e9, dailyPnlUsd: -1e9, tokenLiquidityUsd: 0 })).decision).toBe('ok');
    expect(evaluateAccountRisk(null, ctx({ tradeUsd: 1e9 })).decision).toBe('ok');
  });
  it('validates bounds and computes helpers', () => {
    expect(validateAccountRules(R)).toBeNull();
    expect(validateAccountRules({ ...R, maxAllocationPct: { enabled: true, value: 2 } })).toMatch(/maxAllocationPct/);
    expect(effectiveSlippageBps(R, 300)).toBe(100);
    expect(effectiveSlippageBps({ ...R, maxSlippageBps: { enabled: false, value: 10 } }, 300)).toBe(300);
    expect(dailyPnl(-10, 40, 60)).toBe(-30);
    expect(drawdown(800, 1000)).toBeCloseTo(0.2);
    expect(drawdown(1200, 1000)).toBe(0);
  });
});
