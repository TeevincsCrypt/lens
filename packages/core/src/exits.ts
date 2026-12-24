/**
 * LENS Exit: pure evaluation of exit rules against a price. The monitor calls this; a
 * returned action becomes an execution that still has to be signed, sent and confirmed —
 * a triggered rule is never treated as an exit that happened.
 */

/** Absolute USD price, or a fraction relative to the average entry price (0.5 = 50%). */
export type PriceTrigger = { type: 'price'; value: number } | { type: 'pct'; value: number };

export type ExitConfig =
  | { kind: 'take_profit'; trigger: PriceTrigger; sellPct: number }
  | { kind: 'stop_loss'; trigger: PriceTrigger; sellPct: number }
  /** Trails the highest price seen; activates once price reaches activationPrice (if set). */
  | { kind: 'trailing_stop'; trailPct: number; activationPrice: number | null; sellPct: number }
  /** Partial take profit: each leg sells sellPct of the position size when the rule was created. */
  | { kind: 'ladder'; legs: Array<{ gainPct: number; sellPct: number }> }
  /** Gradual exit: sell totalPct of the position in equal slices, one every intervalMinutes. */
  | { kind: 'gradual'; slices: number; intervalMinutes: number; totalPct: number };

export type ExitKind = ExitConfig['kind'];

export interface ExitState {
  /** Position size (raw) when the rule was created; base for ladder and gradual slices. */
  baseQty?: string;
  legsDone?: number[];
  slicesDone?: number;
  /** Highest price observed since a trailing stop activated. */
  peakPrice?: number;
}

export interface ExitInput {
  price: number;
  /** Average entry price per whole token; null when unknown. */
  entryPrice: number | null;
  /** Current position size (raw units). */
  positionQty: bigint;
  now: number;
  /** For gradual exits: when the next slice is due. */
  nextRunAt: number | null;
}

export interface ExitAction {
  key: string;
  sellQty: bigint;
  reason: string;
  leg?: number;
  slice?: number;
}

export interface ExitEvaluation {
  state: ExitState;
  action: ExitAction | null;
}

const FULL = 0.999_999;

function portion(qty: bigint, pct: number): bigint {
  if (pct >= FULL) return qty;
  const p = BigInt(Math.floor(pct * 1_000_000));
  return (qty * p) / 1_000_000n;
}

export function validateExitConfig(c: ExitConfig): string | null {
  const okPct = (p: number) => Number.isFinite(p) && p > 0 && p <= 1;
  switch (c.kind) {
    case 'take_profit':
    case 'stop_loss': {
      if (!okPct(c.sellPct)) return 'Sell amount must be between 0% and 100%.';
      const v = c.trigger.value;
      if (!Number.isFinite(v) || v <= 0) return 'Trigger must be a positive number.';
      if (c.trigger.type === 'pct' && c.kind === 'stop_loss' && v >= 1) return 'A stop loss percentage must be below 100%.';
      if (c.trigger.type === 'pct' && v > 100) return 'Trigger percentage is too large.';
      return null;
    }
    case 'trailing_stop':
      if (!okPct(c.sellPct)) return 'Sell amount must be between 0% and 100%.';
      if (!(c.trailPct > 0 && c.trailPct < 1)) return 'Trail must be between 0% and 100%.';
      if (c.activationPrice !== null && !(c.activationPrice > 0)) return 'Activation price must be positive.';
      return null;
    case 'ladder': {
      if (c.legs.length < 1 || c.legs.length > 10) return 'Use between 1 and 10 targets.';
      let total = 0;
      let last = 0;
      for (const l of c.legs) {
        if (!(l.gainPct > 0) || l.gainPct > 100) return 'Each target needs a positive gain.';
        if (l.gainPct <= last) return 'Targets must increase.';
        if (!okPct(l.sellPct)) return 'Each target sells between 0% and 100%.';
        last = l.gainPct;
        total += l.sellPct;
      }
      if (total > 1 + 1e-9) return 'Targets can sell at most 100% in total.';
      return null;
    }
    case 'gradual':
      if (!Number.isInteger(c.slices) || c.slices < 2 || c.slices > 48) return 'Use between 2 and 48 slices.';
      if (!Number.isInteger(c.intervalMinutes) || c.intervalMinutes < 5 || c.intervalMinutes > 60 * 24 * 7) return 'Interval must be 5 minutes to 7 days.';
      if (!okPct(c.totalPct)) return 'Total must be between 0% and 100%.';
      return null;
  }
}

/** The price that fires the rule's next action, for display; null when not price-based or unknown. */
export function nextTriggerPrice(c: ExitConfig, s: ExitState, entryPrice: number | null): number | null {
  switch (c.kind) {
    case 'take_profit':
      return c.trigger.type === 'price' ? c.trigger.value : entryPrice === null ? null : entryPrice * (1 + c.trigger.value);
    case 'stop_loss':
      return c.trigger.type === 'price' ? c.trigger.value : entryPrice === null ? null : entryPrice * (1 - c.trigger.value);
    case 'trailing_stop':
      return s.peakPrice === undefined ? null : s.peakPrice * (1 - c.trailPct);
    case 'ladder': {
      const i = c.legs.findIndex((_, idx) => !(s.legsDone ?? []).includes(idx));
      return i < 0 || entryPrice === null ? null : entryPrice * (1 + c.legs[i]!.gainPct);
    }
    case 'gradual':
      return null;
  }
}

export function evaluateExit(c: ExitConfig, s: ExitState, input: ExitInput): ExitEvaluation {
  const state: ExitState = { ...s };
  const { price, entryPrice, positionQty } = input;
  const none = { state, action: null };
  if (positionQty <= 0n || !(price > 0)) return none;
  const base = state.baseQty ? BigInt(state.baseQty) : positionQty;

  switch (c.kind) {
    case 'take_profit': {
      const target = nextTriggerPrice(c, state, entryPrice);
      if (target === null || price < target) return none;
      return { state, action: { key: 'tp', sellQty: portion(positionQty, c.sellPct), reason: `price ${price} ≥ take profit ${target}` } };
    }
    case 'stop_loss': {
      const target = nextTriggerPrice(c, state, entryPrice);
      if (target === null || price > target) return none;
      return { state, action: { key: 'sl', sellQty: portion(positionQty, c.sellPct), reason: `price ${price} ≤ stop loss ${target}` } };
    }
    case 'trailing_stop': {
      const active = state.peakPrice !== undefined || c.activationPrice === null || price >= c.activationPrice;
      if (!active) return none;
      state.peakPrice = Math.max(state.peakPrice ?? price, price);
      const stop = state.peakPrice * (1 - c.trailPct);
      if (price > stop) return none;
      return { state, action: { key: 'trail', sellQty: portion(positionQty, c.sellPct), reason: `price ${price} ≤ trailing stop ${stop}` } };
    }
    case 'ladder': {
      if (entryPrice === null) return none;
      const done = state.legsDone ?? [];
      const i = c.legs.findIndex((_, idx) => !done.includes(idx));
      if (i < 0) return none;
      const leg = c.legs[i]!;
      const target = entryPrice * (1 + leg.gainPct);
      if (price < target) return none;
      const isLastAndFull = i === c.legs.length - 1 && c.legs.reduce((t, l) => t + l.sellPct, 0) >= FULL;
      let qty = isLastAndFull ? positionQty : portion(base, leg.sellPct);
      if (qty > positionQty) qty = positionQty;
      return { state, action: { key: `leg${i}`, leg: i, sellQty: qty, reason: `price ${price} ≥ target ${i + 1} (${target})` } };
    }
    case 'gradual': {
      const n = state.slicesDone ?? 0;
      if (n >= c.slices) return none;
      if (input.nextRunAt !== null && input.now < input.nextRunAt) return none;
      const total = portion(base, c.totalPct);
      const per = total / BigInt(c.slices);
      let qty = n === c.slices - 1 ? total - per * BigInt(c.slices - 1) : per;
      if (c.totalPct >= FULL && n === c.slices - 1) qty = positionQty;
      if (qty > positionQty) qty = positionQty;
      return { state, action: { key: `slice${n}`, slice: n, sellQty: qty, reason: `slice ${n + 1} of ${c.slices}` } };
    }
  }
}

/** State after a confirmed exit execution, and whether the rule is finished. */
export function afterConfirmedExit(c: ExitConfig, s: ExitState, action: { leg?: number; slice?: number }, positionQtyAfter: bigint) {
  const state: ExitState = { ...s };
  let done = positionQtyAfter <= 0n;
  switch (c.kind) {
    case 'take_profit':
    case 'stop_loss':
    case 'trailing_stop':
      done = true;
      break;
    case 'ladder':
      if (action.leg !== undefined) state.legsDone = [...new Set([...(state.legsDone ?? []), action.leg])].sort((a, b) => a - b);
      if ((state.legsDone ?? []).length >= c.legs.length) done = true;
      break;
    case 'gradual':
      state.slicesDone = Math.max(state.slicesDone ?? 0, (action.slice ?? -1) + 1);
      if (state.slicesDone >= c.slices) done = true;
      break;
  }
  return { state, done };
}

/** Parse the leg/slice index back out of a trigger key ("leg2#a1" → leg 2). */
export function parseExitKey(key: string): { leg?: number; slice?: number } {
  const base = key.split('#')[0] ?? key;
  const leg = /^leg(\d+)$/.exec(base);
  if (leg) return { leg: Number(leg[1]) };
  const slice = /^slice(\d+)$/.exec(base);
  if (slice) return { slice: Number(slice[1]) };
  return {};
}
