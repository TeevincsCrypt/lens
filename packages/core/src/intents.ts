/**
 * LENS Intent: conditional and scheduled spot orders. Pure trigger evaluation and
 * schedule arithmetic; executing a fired intent goes through the normal execution
 * pipeline and only counts once its transaction is confirmed.
 */

export type IntentTrigger =
  | { type: 'price'; op: 'lte' | 'gte'; value: number }
  | { type: 'time'; at: string }
  | {
      type: 'recurring';
      every: 'day' | 'week' | 'month';
      /** Local wall-clock time "HH:MM" in timeZone. */
      time: string;
      /** 0 = Sunday … 6 = Saturday (weekly). */
      weekday?: number;
      /** 1-28 (monthly; capped at 28 so every month has the day). */
      dayOfMonth?: number;
      timeZone: string;
    };

export interface IntentConditions {
  /** Only execute when the token's liquidity is at least this (USD). */
  minLiquidityUsd?: number;
  /** Buys: only execute at or below this price. */
  maxPriceUsd?: number;
  /** Sells: only execute at or above this price. */
  minPriceUsd?: number;
}

export interface IntentShape {
  side: 'buy' | 'sell';
  trigger: IntentTrigger;
  conditions: IntentConditions;
}

export function validateIntent(i: IntentShape & { amountUsd?: number | null; sellPct?: number | null; maxRuns?: number | null }): string | null {
  if (i.side === 'buy' && !(i.amountUsd && i.amountUsd >= 1 && i.amountUsd <= 1_000_000)) return 'Buy amount must be between $1 and $1,000,000.';
  if (i.side === 'sell' && !(i.sellPct && i.sellPct > 0 && i.sellPct <= 1)) return 'Sell amount must be between 0% and 100%.';
  const t = i.trigger;
  if (t.type === 'price') {
    if (!(t.value > 0) || !Number.isFinite(t.value)) return 'Target price must be positive.';
  } else if (t.type === 'time') {
    const at = Date.parse(t.at);
    if (!Number.isFinite(at)) return 'Pick a valid date and time.';
  } else {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)) return 'Pick a valid time.';
    if (!isValidTimeZone(t.timeZone)) return 'Unknown time zone.';
    if (t.every === 'week' && !(Number.isInteger(t.weekday) && t.weekday! >= 0 && t.weekday! <= 6)) return 'Pick a weekday.';
    if (t.every === 'month' && !(Number.isInteger(t.dayOfMonth) && t.dayOfMonth! >= 1 && t.dayOfMonth! <= 28)) return 'Pick a day between 1 and 28.';
    if (i.maxRuns !== undefined && i.maxRuns !== null && !(Number.isInteger(i.maxRuns) && i.maxRuns >= 1 && i.maxRuns <= 1000)) return 'Number of runs must be 1-1000.';
  }
  const c = i.conditions;
  for (const k of ['minLiquidityUsd', 'maxPriceUsd', 'minPriceUsd'] as const) {
    const v = c[k];
    if (v !== undefined && !(Number.isFinite(v) && v >= 0)) return `${k} must be a positive number.`;
  }
  if (i.side === 'buy' && c.minPriceUsd !== undefined) return 'Minimum price applies to sells only.';
  if (i.side === 'sell' && c.maxPriceUsd !== undefined) return 'Maximum price applies to buys only.';
  return null;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset (ms) of a time zone from UTC at an instant: local = utc + offset. */
function tzOffset(utcMs: number, timeZone: string): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** UTC instant of a local wall-clock time in a time zone (DST-safe for existing times). */
export function zonedTimeToUtc(y: number, m: number, d: number, hh: number, mm: number, timeZone: string): number {
  const guess = Date.UTC(y, m, d, hh, mm);
  let t = guess - tzOffset(guess, timeZone);
  t = guess - tzOffset(t, timeZone);
  return t;
}

function localParts(utcMs: number, timeZone: string) {
  const local = new Date(utcMs + tzOffset(utcMs, timeZone));
  return { y: local.getUTCFullYear(), m: local.getUTCMonth(), d: local.getUTCDate(), wd: local.getUTCDay() };
}

/** First scheduled run strictly after `after` (ms). */
export function nextRunAfter(t: Extract<IntentTrigger, { type: 'recurring' }>, after: number): number {
  const [hh, mm] = t.time.split(':').map(Number) as [number, number];
  const start = localParts(after, t.timeZone);
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(start.y, start.m, start.d + i));
    const y = day.getUTCFullYear();
    const m = day.getUTCMonth();
    const d = day.getUTCDate();
    if (t.every === 'week' && day.getUTCDay() !== t.weekday) continue;
    if (t.every === 'month' && d !== t.dayOfMonth) continue;
    const at = zonedTimeToUtc(y, m, d, hh, mm, t.timeZone);
    if (at > after) return at;
  }
  throw new Error('no next run found');
}

/** When a newly created intent should first be checked/run. */
export function firstRunAt(t: IntentTrigger, now: number): number | null {
  if (t.type === 'time') return Date.parse(t.at);
  if (t.type === 'recurring') return nextRunAfter(t, now);
  return null;
}

export type IntentCheck =
  | { fire: true; reason: string }
  | { fire: false; reason: 'not_yet' | 'condition_price' | 'condition_liquidity' | 'no_price' };

/** Whether an active intent should execute now. Schedules use nextRunAt; prices use `price`. */
export function evaluateIntent(
  i: IntentShape,
  ctx: { price: number | null; liquidityUsd: number | null; now: number; nextRunAt: number | null },
): IntentCheck {
  const t = i.trigger;
  if (t.type === 'price') {
    if (ctx.price === null) return { fire: false, reason: 'no_price' };
    const hit = t.op === 'lte' ? ctx.price <= t.value : ctx.price >= t.value;
    if (!hit) return { fire: false, reason: 'not_yet' };
  } else if (ctx.nextRunAt === null || ctx.now < ctx.nextRunAt) {
    return { fire: false, reason: 'not_yet' };
  }
  const c = i.conditions;
  if ((c.maxPriceUsd !== undefined || c.minPriceUsd !== undefined) && ctx.price === null) return { fire: false, reason: 'no_price' };
  if (c.maxPriceUsd !== undefined && ctx.price! > c.maxPriceUsd) return { fire: false, reason: 'condition_price' };
  if (c.minPriceUsd !== undefined && ctx.price! < c.minPriceUsd) return { fire: false, reason: 'condition_price' };
  if (c.minLiquidityUsd !== undefined && (ctx.liquidityUsd === null || ctx.liquidityUsd < c.minLiquidityUsd)) {
    return { fire: false, reason: 'condition_liquidity' };
  }
  const why = t.type === 'price' ? `price ${ctx.price} ${t.op === 'lte' ? '≤' : '≥'} ${t.value}` : t.type === 'time' ? 'scheduled time reached' : 'scheduled run due';
  return { fire: true, reason: why };
}

/** Human summary used in lists and on the review step. */
export function describeTrigger(t: IntentTrigger): string {
  if (t.type === 'price') return `when price ${t.op === 'lte' ? 'drops to' : 'rises to'} $${t.value}`;
  if (t.type === 'time') return `at ${new Date(t.at).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (t.every === 'day') return `every day at ${t.time} (${t.timeZone})`;
  if (t.every === 'week') return `every ${days[t.weekday ?? 1]} at ${t.time} (${t.timeZone})`;
  return `on day ${t.dayOfMonth} of every month at ${t.time} (${t.timeZone})`;
}
