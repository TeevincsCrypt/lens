import { describe, expect, it } from 'vitest';
import { evaluateIntent, firstRunAt, nextRunAfter, validateIntent, zonedTimeToUtc, type IntentShape } from '../src';

const buyDip: IntentShape = { side: 'buy', trigger: { type: 'price', op: 'lte', value: 120 }, conditions: {} };

describe('intents', () => {
  it('conditional buy fires only at or below the target', () => {
    expect(evaluateIntent(buyDip, { price: 121, liquidityUsd: 1e6, now: 0, nextRunAt: null })).toEqual({ fire: false, reason: 'not_yet' });
    expect(evaluateIntent(buyDip, { price: 120, liquidityUsd: 1e6, now: 0, nextRunAt: null }).fire).toBe(true);
    expect(evaluateIntent(buyDip, { price: null, liquidityUsd: 1e6, now: 0, nextRunAt: null })).toEqual({ fire: false, reason: 'no_price' });
  });
  it('conditional sell at or above, combined with a liquidity condition', () => {
    const i: IntentShape = { side: 'sell', trigger: { type: 'price', op: 'gte', value: 200 }, conditions: { minLiquidityUsd: 100_000 } };
    expect(evaluateIntent(i, { price: 201, liquidityUsd: 50_000, now: 0, nextRunAt: null })).toEqual({ fire: false, reason: 'condition_liquidity' });
    expect(evaluateIntent(i, { price: 201, liquidityUsd: 150_000, now: 0, nextRunAt: null }).fire).toBe(true);
  });
  it('scheduled orders fire once due and respect a price cap', () => {
    const i: IntentShape = { side: 'buy', trigger: { type: 'time', at: '2027-01-04T09:00:00Z' }, conditions: { maxPriceUsd: 150 } };
    const due = Date.parse('2027-01-04T09:00:00Z');
    expect(firstRunAt(i.trigger, 0)).toBe(due);
    expect(evaluateIntent(i, { price: 100, liquidityUsd: null, now: due - 1, nextRunAt: due }).fire).toBe(false);
    expect(evaluateIntent(i, { price: 160, liquidityUsd: null, now: due, nextRunAt: due })).toEqual({ fire: false, reason: 'condition_price' });
    expect(evaluateIntent(i, { price: 140, liquidityUsd: null, now: due, nextRunAt: due }).fire).toBe(true);
  });
  it('weekly recurrence lands on the right weekday and local time', () => {
    const t = { type: 'recurring' as const, every: 'week' as const, weekday: 1, time: '09:00', timeZone: 'America/New_York' };
    // Thu 2027-01-07 12:00Z → next Monday 2027-01-11 09:00 New York (14:00Z, EST)
    const n = nextRunAfter(t, Date.parse('2027-01-07T12:00:00Z'));
    expect(new Date(n).toISOString()).toBe('2027-01-11T14:00:00.000Z');
    // Following run is exactly a week later
    expect(new Date(nextRunAfter(t, n)).toISOString()).toBe('2027-01-18T14:00:00.000Z');
  });
  it('handles DST changes and daily / monthly recurrences', () => {
    const daily = { type: 'recurring' as const, every: 'day' as const, time: '09:00', timeZone: 'America/New_York' };
    // DST starts 2027-03-14: before → 14:00Z, after → 13:00Z
    expect(new Date(nextRunAfter(daily, Date.parse('2027-03-13T15:00:00Z'))).toISOString()).toBe('2027-03-14T13:00:00.000Z');
    const monthly = { type: 'recurring' as const, every: 'month' as const, dayOfMonth: 28, time: '00:30', timeZone: 'UTC' };
    expect(new Date(nextRunAfter(monthly, Date.parse('2027-02-28T01:00:00Z'))).toISOString()).toBe('2027-03-28T00:30:00.000Z');
    expect(zonedTimeToUtc(2027, 0, 1, 0, 0, 'Asia/Tokyo')).toBe(Date.parse('2026-12-31T15:00:00Z'));
  });
  it('validates amounts, schedules and condition sides', () => {
    expect(validateIntent({ ...buyDip, amountUsd: 0.5 })).toMatch(/Buy amount/);
    expect(validateIntent({ side: 'sell', sellPct: 0.5, trigger: { type: 'price', op: 'gte', value: 200 }, conditions: { maxPriceUsd: 1 } })).toMatch(/buys only/);
    expect(validateIntent({ side: 'buy', amountUsd: 25, trigger: { type: 'recurring', every: 'week', time: '25:00', weekday: 1, timeZone: 'UTC' }, conditions: {} })).toMatch(/time/);
    expect(validateIntent({ side: 'buy', amountUsd: 25, trigger: { type: 'recurring', every: 'week', time: '09:00', weekday: 1, timeZone: 'Mars/Base' }, conditions: {} })).toMatch(/time zone/);
    expect(validateIntent({ ...buyDip, amountUsd: 100 })).toBeNull();
  });
});
