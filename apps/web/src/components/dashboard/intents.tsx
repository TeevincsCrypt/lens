'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { describeTrigger, firstRunAt, validateIntent, type IntentConditions, type IntentTrigger } from '@lens/core';
import type { IntentView, IntentsView, PositionRow } from '@/server/data/trading-types';
import { pct, price, qty, reasonLabel, usd } from '@/lib/format';
import { Ago, LocalTime } from '../time';
import { ActivityTable } from '../dashboard';
import { Field, NumberInput, Segmented, Select, StatusDot, fieldBox, send } from '../forms';
import { TokenPicker, type PickedToken } from '../token-picker';
import { Card, SectionTitle, buttonPrimary, buttonSecondary, cx } from '../ui';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const QUOTES = [
  { value: USDC, label: 'USDC' },
  { value: USDT, label: 'USDT' },
  { value: 'SOL', label: 'SOL' },
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type TrigType = 'price' | 'time' | 'recurring';

interface Draft {
  side: 'buy' | 'sell';
  token: PickedToken | null;
  quote: string;
  amountUsd: number | null;
  sellPct: number | null;
  trigType: TrigType;
  op: 'lte' | 'gte';
  trigPrice: number | null;
  at: string;
  every: 'day' | 'week' | 'month';
  time: string;
  weekday: number;
  dayOfMonth: number;
  timeZone: string;
  minLiquidity: number | null;
  limitPrice: number | null;
  slippage: number | null;
  maxRuns: number | null;
  expires: string;
}

const localInput = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

function draftFrom(i?: IntentView): Draft {
  const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  const d: Draft = {
    side: 'buy', token: null, quote: USDC, amountUsd: 50, sellPct: 100, trigType: 'price', op: 'lte', trigPrice: null,
    at: localInput(Date.now() + 3_600_000), every: 'week', time: '09:00', weekday: 1, dayOfMonth: 1, timeZone: tz,
    minLiquidity: null, limitPrice: null, slippage: 100, maxRuns: null, expires: '',
  };
  if (!i) return d;
  d.side = i.side;
  d.token = { mint: i.token.mint, symbol: i.token.symbol, name: null, liquidityUsd: null, verified: false, riskFlags: [] };
  d.quote = i.quote.mint;
  d.amountUsd = i.amountUsd;
  d.sellPct = i.sellPct === null ? 100 : +(i.sellPct * 100).toFixed(2);
  d.trigType = i.trigger.type;
  if (i.trigger.type === 'price') {
    d.op = i.trigger.op;
    d.trigPrice = i.trigger.value;
  } else if (i.trigger.type === 'time') d.at = localInput(Date.parse(i.trigger.at));
  else {
    d.every = i.trigger.every;
    d.time = i.trigger.time;
    d.weekday = i.trigger.weekday ?? 1;
    d.dayOfMonth = i.trigger.dayOfMonth ?? 1;
    d.timeZone = i.trigger.timeZone;
  }
  d.minLiquidity = i.conditions.minLiquidityUsd ?? null;
  d.limitPrice = (i.side === 'buy' ? i.conditions.maxPriceUsd : i.conditions.minPriceUsd) ?? null;
  d.slippage = i.maxSlippageBps;
  d.maxRuns = i.maxRuns;
  d.expires = i.expiresAt ? localInput(i.expiresAt) : '';
  return d;
}

interface Payload {
  side: 'buy' | 'sell';
  mint: string;
  quoteMint: string;
  amountUsd: number | null;
  sellPct: number | null;
  trigger: IntentTrigger;
  conditions: IntentConditions;
  maxSlippageBps: number;
  maxRuns: number | null;
  expiresAt: string | null;
}

function payloadFrom(d: Draft): Payload | string {
  if (!d.token) return 'Choose a token.';
  if (d.token.mint === d.quote) return d.side === 'buy' ? 'Pay with a different token.' : 'Receive a different token.';
  if (d.token.mint === 'SOL' && d.quote === 'SOL') return 'Trade SOL against USDC or USDT.';
  let trigger: IntentTrigger;
  if (d.trigType === 'price') {
    if (!d.trigPrice || d.trigPrice <= 0) return 'Enter a trigger price.';
    trigger = { type: 'price', op: d.op, value: d.trigPrice };
  } else if (d.trigType === 'time') {
    const ms = Date.parse(d.at);
    if (!Number.isFinite(ms)) return 'Choose a date and time.';
    if (ms < Date.now() + 60_000) return 'Choose a time at least a minute from now.';
    trigger = { type: 'time', at: new Date(ms).toISOString() };
  } else {
    trigger = { type: 'recurring', every: d.every, time: d.time, timeZone: d.timeZone, ...(d.every === 'week' ? { weekday: d.weekday } : {}), ...(d.every === 'month' ? { dayOfMonth: d.dayOfMonth } : {}) };
  }
  const conditions: IntentConditions = {};
  if (d.minLiquidity) conditions.minLiquidityUsd = d.minLiquidity;
  if (d.limitPrice) conditions[d.side === 'buy' ? 'maxPriceUsd' : 'minPriceUsd'] = d.limitPrice;
  const amountUsd = d.side === 'buy' ? d.amountUsd : null;
  const sellPct = d.side === 'sell' && d.sellPct ? d.sellPct / 100 : null;
  const maxRuns = d.trigType === 'recurring' ? d.maxRuns : null;
  const invalid = validateIntent({ side: d.side, trigger, conditions, amountUsd, sellPct, maxRuns });
  if (invalid) return invalid;
  if (!d.slippage || d.slippage < 1 || d.slippage > 5000) return 'Slippage must be between 1 and 5000 bps.';
  const expiresAt = d.expires ? new Date(d.expires).toISOString() : null;
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) return 'The expiry must be in the future.';
  return { side: d.side, mint: d.token.mint, quoteMint: d.quote, amountUsd, sellPct, trigger, conditions, maxSlippageBps: d.slippage, maxRuns, expiresAt };
}

function summary(p: Payload, tokenSym: string, quoteSym: string): string {
  const what = p.side === 'buy' ? `Buy ${usd(p.amountUsd)} of ${tokenSym} with ${quoteSym}` : `Sell ${pct(p.sellPct, 0)} of your ${tokenSym} for ${quoteSym}`;
  const cond = [
    p.conditions.maxPriceUsd ? `only at or below ${price(p.conditions.maxPriceUsd)}` : null,
    p.conditions.minPriceUsd ? `only at or above ${price(p.conditions.minPriceUsd)}` : null,
    p.conditions.minLiquidityUsd ? `only while liquidity is at least ${usd(p.conditions.minLiquidityUsd, { compact: true })}` : null,
  ].filter(Boolean);
  return `${what} ${describeTrigger(p.trigger)}${cond.length ? `, ${cond.join(' and ')}` : ''}.`;
}

function IntentForm({ positions, intent, onDone }: { positions: PositionRow[]; intent?: IntentView; onDone: () => void }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => draftFrom(intent));
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [current, setCurrent] = useState<number | null>(intent?.lastPriceUsd ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const holdings = positions.map((p) => ({ mint: p.token.mint, symbol: p.token.symbol, quantity: p.quantity }));
  const quotes = QUOTES.filter((q) => q.value !== d.token?.mint && !(d.token?.mint === 'SOL' && q.value === 'SOL'));
  const payload = payloadFrom(d);

  async function pick(t: PickedToken | null) {
    set({ token: t });
    setCurrent(null);
    if (t?.mint === 'SOL' && d.quote === 'SOL') set({ token: t, quote: USDC });
    if (!t) return;
    const r = await fetch(`/api/prices?mints=${encodeURIComponent(t.mint)}`).catch(() => null);
    if (r?.ok) {
      const { prices } = (await r.json()) as { prices: Record<string, number> };
      setCurrent(prices[t.mint] ?? null);
    }
  }

  async function submit() {
    if (typeof payload === 'string') return setError(payload);
    setBusy(true);
    setError(null);
    const r = intent ? await send(`/api/intents/${intent.id}`, 'PUT', payload) : await send('/api/intents', 'POST', payload);
    setBusy(false);
    if (!r.ok) {
      setStep('edit');
      return setError(r.message);
    }
    onDone();
    router.refresh();
  }

  const quoteSym = QUOTES.find((q) => q.value === d.quote)?.label ?? '';
  const tokenSym = d.token?.symbol ?? '';
  const nextRun = typeof payload !== 'string' ? firstRunAt(payload.trigger, Date.now()) : null;
  const held = d.token ? positions.find((p) => p.token.mint === d.token!.mint && p.followId === null) : undefined;

  if (step === 'review' && typeof payload !== 'string') {
    const priceMet = payload.trigger.type === 'price' && current !== null && (payload.trigger.op === 'lte' ? current <= payload.trigger.value : current >= payload.trigger.value);
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-surface-2 p-4">
          <div className="text-xs font-medium text-muted">Review</div>
          <p className="mt-1 text-[15px] leading-relaxed">{summary(payload, tokenSym, quoteSym)}</p>
          <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-3"><dt className="text-muted">Current price</dt><dd className="num">{current === null ? 'unavailable' : price(current)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Max slippage</dt><dd className="num">{payload.maxSlippageBps} bps</dd></div>
            {nextRun && <div className="flex justify-between gap-3"><dt className="text-muted">{payload.trigger.type === 'recurring' ? 'First run' : 'Runs at'}</dt><dd><LocalTime ms={nextRun} /></dd></div>}
            {payload.maxRuns && <div className="flex justify-between gap-3"><dt className="text-muted">Runs</dt><dd className="num">{payload.maxRuns}</dd></div>}
            {payload.expiresAt && <div className="flex justify-between gap-3"><dt className="text-muted">Expires</dt><dd><LocalTime ms={Date.parse(payload.expiresAt)} /></dd></div>}
            {payload.side === 'buy' && payload.trigger.type === 'recurring' && payload.maxRuns && (
              <div className="flex justify-between gap-3"><dt className="text-muted">Total if every run executes</dt><dd className="num">{usd((payload.amountUsd ?? 0) * payload.maxRuns)}</dd></div>
            )}
          </dl>
          {priceMet && <p className="mt-3 text-sm text-warn">The condition is already met at today&apos;s price, so this triggers at the next check.</p>}
        </div>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-faint">
          <li>When it triggers, LENS prepares the swap and it waits for your signature for 5 minutes. Nothing executes without it.</li>
          <li>The swap fills at the live quote, which can differ from the trigger price, within your slippage limit.</li>
          <li>Your account risk profile is checked again at execution; a blocked trade is skipped and logged.</li>
          {payload.side === 'sell' && <li>Sells are sized from your wallet balance at trigger time.</li>}
          <li>Your own trades carry no LENS fee; you pay network fees.</li>
        </ul>
        <div className="flex gap-2">
          <button className={buttonPrimary} disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : intent ? 'Save changes' : 'Create intent'}</button>
          <button className={buttonSecondary} disabled={busy} onClick={() => setStep('edit')}>Back</button>
        </div>
        {error && <p className="text-sm text-down">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <span className="text-sm">Action</span>
          <div className="mt-1.5">
            <Segmented label="Buy or sell" value={d.side} onChange={(v) => set({ side: v, limitPrice: null })} options={[{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }]} />
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <div>
          <span className="text-sm">Token</span>
          <div className="mt-1.5">
            {intent ? (
              <div className={fieldBox}><span className="text-sm font-medium">{tokenSym}</span></div>
            ) : (
              <TokenPicker value={d.token} onChange={(t) => void pick(t)} holdings={d.side === 'sell' ? holdings : undefined} />
            )}
          </div>
          {d.token && (
            <p className="mt-1.5 text-xs text-faint">
              Current price {current === null ? 'unavailable' : price(current)}
              {d.token.liquidityUsd !== null && ` · ${usd(d.token.liquidityUsd, { compact: true })} liquidity`}
              {d.side === 'sell' && (held ? ` · you hold ${qty(held.quantity)} tracked` : ' · sized from your wallet balance at trigger time')}
            </p>
          )}
        </div>
        <Field label={d.side === 'buy' ? 'Pay with' : 'Receive'}>
          <Select value={d.quote} onChange={(v) => set({ quote: v })} options={quotes} />
        </Field>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {d.side === 'buy' ? (
          <Field label="Amount" help={d.trigType === 'recurring' ? 'Per run' : undefined}><NumberInput value={d.amountUsd} onChange={(v) => set({ amountUsd: v })} prefix="$" min={1} /></Field>
        ) : (
          <Field label="Sell" help={d.trigType === 'recurring' ? 'Of the balance at each run' : 'Of your balance when it triggers'}><NumberInput value={d.sellPct} onChange={(v) => set({ sellPct: v })} suffix="%" min={1} max={100} /></Field>
        )}
        <Field label="Max slippage"><NumberInput value={d.slippage} onChange={(v) => set({ slippage: v })} suffix="bps" min={1} max={5000} step={1} /></Field>
      </div>

      <div className="space-y-3 rounded-xl border border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium">When</span>
          <Segmented
            label="Trigger type"
            value={d.trigType}
            onChange={(v) => set({ trigType: v })}
            options={[{ value: 'price', label: 'Price condition' }, { value: 'time', label: 'At a time' }, { value: 'recurring', label: 'Recurring' }]}
          />
        </div>
        {d.trigType === 'price' && (
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="When the price">
              <Select value={d.op} onChange={(v) => set({ op: v })} options={[{ value: 'lte', label: 'drops to or below' }, { value: 'gte', label: 'rises to or above' }]} />
            </Field>
            <Field label="Price"><NumberInput value={d.trigPrice} onChange={(v) => set({ trigPrice: v })} prefix="$" min={0} /></Field>
          </div>
        )}
        {d.trigType === 'time' && (
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Date and time" help="Your local time">
              <span className={fieldBox}><input type="datetime-local" className="w-full bg-transparent text-sm outline-none" value={d.at} onChange={(e) => set({ at: e.target.value })} /></span>
            </Field>
          </div>
        )}
        {d.trigType === 'recurring' && (
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Every">
              <Select value={d.every} onChange={(v) => set({ every: v })} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
            </Field>
            {d.every === 'week' && (
              <Field label="On">
                <Select value={String(d.weekday)} onChange={(v) => set({ weekday: Number(v) })} options={DAYS.map((x, i) => ({ value: String(i), label: x }))} />
              </Field>
            )}
            {d.every === 'month' && (
              <Field label="Day of month" help="1–28"><NumberInput value={d.dayOfMonth} onChange={(v) => set({ dayOfMonth: v ?? 1 })} min={1} max={28} step={1} /></Field>
            )}
            <Field label="At">
              <span className={fieldBox}><input type="time" className="w-full bg-transparent text-sm outline-none" value={d.time} onChange={(e) => set({ time: e.target.value })} /></span>
            </Field>
            <Field label="Time zone">
              <span className={fieldBox}><input className="w-full bg-transparent text-sm outline-none" value={d.timeZone} onChange={(e) => set({ timeZone: e.target.value })} /></span>
            </Field>
            <Field label="Number of runs" help="Leave empty to run until cancelled or expired"><NumberInput value={d.maxRuns} onChange={(v) => set({ maxRuns: v })} min={1} step={1} placeholder="Unlimited" /></Field>
          </div>
        )}
      </div>

      <details className="rounded-xl border border-line p-4" open={!!(d.limitPrice || d.minLiquidity || d.expires)}>
        <summary className="cursor-pointer text-sm font-medium">Extra conditions <span className="font-normal text-faint">(optional)</span></summary>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          <Field label={d.side === 'buy' ? 'Only if price is at or below' : 'Only if price is at or above'} help={d.trigType === 'price' ? 'A limit on top of the trigger' : 'Skips a run when not met'}>
            <NumberInput value={d.limitPrice} onChange={(v) => set({ limitPrice: v })} prefix="$" placeholder="No limit" />
          </Field>
          <Field label="Only if liquidity is at least" help="Jupiter-reported liquidity"><NumberInput value={d.minLiquidity} onChange={(v) => set({ minLiquidity: v })} prefix="$" placeholder="No minimum" /></Field>
          <Field label="Expires" help="Your local time">
            <span className={fieldBox}><input type="datetime-local" className="w-full bg-transparent text-sm outline-none" value={d.expires} onChange={(e) => set({ expires: e.target.value })} /></span>
          </Field>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-2">
        <button
          className={buttonPrimary}
          onClick={() => {
            if (typeof payload === 'string') return setError(payload);
            setError(null);
            setStep('review');
          }}
        >
          Review
        </button>
        <button className={buttonSecondary} onClick={onDone}>Cancel</button>
      </div>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

const STATUS_TONE = { active: 'up', triggered: 'accent', completed: 'muted', expired: 'muted', cancelled: 'muted', failed: 'down' } as const;

function IntentRow({ i, positions }: { i: IntentView; positions: PositionRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = i.status === 'active' || i.status === 'triggered';
  const payload = {
    side: i.side, mint: i.token.mint, quoteMint: i.quote.mint, amountUsd: i.amountUsd, sellPct: i.sellPct, trigger: i.trigger,
    conditions: i.conditions, maxSlippageBps: i.maxSlippageBps, maxRuns: i.maxRuns, expiresAt: null,
  };

  async function cancel() {
    if (!window.confirm('Cancel this intent? A trade waiting for your signature is cancelled too.')) return;
    setBusy(true);
    setError(null);
    const r = await send(`/api/intents/${i.id}`, 'PATCH', { action: 'cancel' });
    setBusy(false);
    if (!r.ok) setError(r.message);
    else router.refresh();
  }

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start gap-4 text-sm">
        <div className="min-w-[240px] flex-1">
          <div className="flex items-center gap-2">
            <span className={cx('text-xs font-semibold uppercase', i.side === 'buy' ? 'text-up' : 'text-down')}>{i.side}</span>
            <span className="font-medium">{i.token.symbol}</span>
            <StatusDot tone={STATUS_TONE[i.status]}>{i.status === 'triggered' ? 'awaiting signature' : i.status}</StatusDot>
          </div>
          <div className="mt-0.5 text-muted">{summary(payload, i.token.symbol, i.quote.symbol)}</div>
          <div className="mt-0.5 text-xs text-faint">
            {i.trigger.type === 'recurring' && `${i.runsDone}${i.maxRuns ? `/${i.maxRuns}` : ''} runs · `}
            {live && i.nextRunAt && i.trigger.type !== 'price' && <>next <LocalTime ms={i.nextRunAt} /> · </>}
            {live && i.trigger.type === 'price' && i.lastPriceUsd !== null && `last price ${price(i.lastPriceUsd)} · `}
            {i.expiresAt && <>expires <LocalTime ms={i.expiresAt} /> · </>}
            {i.lastCheckedAt && live ? <>checked <Ago ms={i.lastCheckedAt} /></> : <>created <LocalTime ms={i.createdAt} /></>}
          </div>
          {i.lastError && <div className="mt-1 text-xs text-down">{reasonLabel(i.lastError)}</div>}
        </div>
        {live && (
          <div className="flex gap-1.5">
            {i.status === 'active' && <button disabled={busy} onClick={() => setEditing(!editing)} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Edit</button>}
            <button disabled={busy} onClick={() => void cancel()} className="rounded-md border border-line px-2 py-1 text-xs text-down">Cancel</button>
          </div>
        )}
      </div>
      {editing && (
        <div className="mt-4 rounded-xl border border-line p-4">
          <IntentForm positions={positions} intent={i} onDone={() => setEditing(false)} />
        </div>
      )}
      {error && <p className="mt-2 text-sm text-down">{error}</p>}
    </li>
  );
}

export function IntentsSection({ view, positions, now }: { view: IntentsView; positions: PositionRow[]; now: number }) {
  const [creating, setCreating] = useState(false);
  const live = view.intents.filter((i) => i.status === 'active' || i.status === 'triggered');
  const past = view.intents.filter((i) => !(i.status === 'active' || i.status === 'triggered'));
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionTitle aside={!creating ? <button className={cx(buttonPrimary, 'h-8 px-3 text-xs')} onClick={() => setCreating(true)}>New intent</button> : undefined}>
          {creating ? 'New intent' : 'Active intents'}
        </SectionTitle>
        {creating ? (
          <IntentForm positions={positions} onDone={() => setCreating(false)} />
        ) : live.length === 0 ? (
          <p className="text-sm text-muted">
            No active intents. Buy or sell a Solana token when a price is reached, at a set time, or on a recurring schedule such as a weekly buy.
          </p>
        ) : (
          <ul className="divide-y divide-line/60">{live.map((i) => <IntentRow key={i.id} i={i} positions={positions} />)}</ul>
        )}
      </Card>

      {past.length > 0 && (
        <Card className="p-5">
          <SectionTitle>Completed, expired and cancelled</SectionTitle>
          <ul className="divide-y divide-line/60">{past.slice(0, 40).map((i) => <IntentRow key={i.id} i={i} positions={positions} />)}</ul>
        </Card>
      )}

      <div>
        <h2 className="mb-3 text-[15px] font-medium">Intent executions</h2>
        <ActivityTable activity={view.history} now={now} sources={false} />
      </div>
    </div>
  );
}
