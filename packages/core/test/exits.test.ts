import { describe, expect, it } from 'vitest';
import { afterConfirmedExit, evaluateExit, nextTriggerPrice, parseExitKey, validateExitConfig, type ExitConfig } from '../src';

const at = (price: number, qty = 1000n, entry: number | null = 1, extra: Partial<{ now: number; nextRunAt: number | null }> = {}) => ({
  price, entryPrice: entry, positionQty: qty, now: 0, nextRunAt: null, ...extra,
});

describe('exit rules', () => {
  it('take profit by price and by percentage', () => {
    const c: ExitConfig = { kind: 'take_profit', trigger: { type: 'price', value: 1.5 }, sellPct: 1 };
    expect(evaluateExit(c, {}, at(1.49)).action).toBeNull();
    expect(evaluateExit(c, {}, at(1.5)).action).toMatchObject({ key: 'tp', sellQty: 1000n });
    const p: ExitConfig = { kind: 'take_profit', trigger: { type: 'pct', value: 0.5 }, sellPct: 0.5 };
    expect(evaluateExit(p, {}, at(1.6)).action?.sellQty).toBe(500n);
    expect(evaluateExit(p, {}, at(1.6, 1000n, null)).action).toBeNull();
  });
  it('stop loss fires at or below the stop', () => {
    const c: ExitConfig = { kind: 'stop_loss', trigger: { type: 'pct', value: 0.2 }, sellPct: 1 };
    expect(nextTriggerPrice(c, {}, 1)).toBeCloseTo(0.8);
    expect(evaluateExit(c, {}, at(0.81)).action).toBeNull();
    expect(evaluateExit(c, {}, at(0.8)).action).toMatchObject({ key: 'sl', sellQty: 1000n });
  });
  it('trailing stop follows the peak and fires on the pullback', () => {
    const c: ExitConfig = { kind: 'trailing_stop', trailPct: 0.1, activationPrice: 1.2, sellPct: 1 };
    let s = evaluateExit(c, {}, at(1.1)).state;
    expect(s.peakPrice).toBeUndefined(); // not active yet
    s = evaluateExit(c, s, at(1.3)).state;
    s = evaluateExit(c, s, at(2)).state;
    expect(s.peakPrice).toBe(2);
    expect(evaluateExit(c, s, at(1.81)).action).toBeNull();
    const fired = evaluateExit(c, s, at(1.8));
    expect(fired.action?.key).toBe('trail');
    expect(fired.state.peakPrice).toBe(2);
  });
  it('ladder sells 25% at +20%, 25% at +40%, keeps the rest', () => {
    const c: ExitConfig = { kind: 'ladder', legs: [{ gainPct: 0.2, sellPct: 0.25 }, { gainPct: 0.4, sellPct: 0.25 }] };
    const s0 = { baseQty: '1000' };
    expect(evaluateExit(c, s0, at(1.19)).action).toBeNull();
    const a = evaluateExit(c, s0, at(1.5)).action!;
    expect(a).toMatchObject({ key: 'leg0', leg: 0, sellQty: 250n });
    const s1 = afterConfirmedExit(c, s0, parseExitKey('leg0#a0'), 750n);
    expect(s1).toMatchObject({ done: false, state: { legsDone: [0] } });
    const b = evaluateExit(c, s1.state, at(1.5, 750n)).action!;
    expect(b).toMatchObject({ key: 'leg1', sellQty: 250n });
    expect(afterConfirmedExit(c, s1.state, { leg: 1 }, 500n).done).toBe(true);
  });
  it('gradual exit slices on schedule and sells the remainder last', () => {
    const c: ExitConfig = { kind: 'gradual', slices: 3, intervalMinutes: 60, totalPct: 1 };
    const s0 = { baseQty: '1000' };
    expect(evaluateExit(c, s0, at(1, 1000n, 1, { now: 0, nextRunAt: 10 })).action).toBeNull();
    expect(evaluateExit(c, s0, at(1, 1000n, 1, { now: 10, nextRunAt: 10 })).action).toMatchObject({ key: 'slice0', sellQty: 333n });
    const s2 = { baseQty: '1000', slicesDone: 2 };
    expect(evaluateExit(c, s2, at(1, 340n, 1, { now: 99, nextRunAt: 99 })).action?.sellQty).toBe(340n);
    expect(afterConfirmedExit(c, s2, { slice: 2 }, 0n).done).toBe(true);
  });
  it('closing the position finishes any rule; empty positions never fire', () => {
    const c: ExitConfig = { kind: 'ladder', legs: [{ gainPct: 0.2, sellPct: 0.25 }] };
    expect(afterConfirmedExit({ kind: 'gradual', slices: 4, intervalMinutes: 60, totalPct: 1 }, {}, { slice: 0 }, 0n).done).toBe(true);
    expect(evaluateExit(c, {}, at(9, 0n)).action).toBeNull();
  });
  it('validates configs', () => {
    expect(validateExitConfig({ kind: 'stop_loss', trigger: { type: 'pct', value: 1.2 }, sellPct: 1 })).toMatch(/below 100/);
    expect(validateExitConfig({ kind: 'ladder', legs: [{ gainPct: 0.4, sellPct: 0.5 }, { gainPct: 0.2, sellPct: 0.5 }] })).toMatch(/increase/);
    expect(validateExitConfig({ kind: 'ladder', legs: [{ gainPct: 0.2, sellPct: 0.7 }, { gainPct: 0.4, sellPct: 0.5 }] })).toMatch(/100%/);
    expect(validateExitConfig({ kind: 'gradual', slices: 1, intervalMinutes: 60, totalPct: 1 })).toMatch(/slices/);
    expect(validateExitConfig({ kind: 'trailing_stop', trailPct: 0.1, activationPrice: null, sellPct: 1 })).toBeNull();
  });
});
