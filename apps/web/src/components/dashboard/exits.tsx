'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { ExitConfig } from '@lens/core';
import type { ExitRuleView, ExitsView, PositionRow } from '@/server/data/trading-types';
import { pct, price, qty, reasonLabel, signClass, usd } from '@/lib/format';
import { Ago, LocalTime } from '../time';
import { ActivityTable } from '../dashboard';
import { Field, NumberInput, Segmented, Select, StatusDot, send } from '../forms';
import { Card, SectionTitle, buttonPrimary, buttonSecondary, cx } from '../ui';

type Kind = ExitConfig['kind'];
const KIND_LABEL: Record<Kind, string> = {
  take_profit: 'Take profit',
  stop_loss: 'Stop loss',
  trailing_stop: 'Trailing stop',
  ladder: 'Partial take profit',
  gradual: 'Gradual exit',
};
const KIND_HELP: Record<Kind, string> = {
  take_profit: 'Sell when the price rises to a target.',
  stop_loss: 'Sell when the price falls to a floor.',
  trailing_stop: 'Follow the price up; sell when it drops a set percentage from its high.',
  ladder: 'Sell in steps as the price reaches successive gains.',
  gradual: 'Sell in equal slices on a fixed interval, regardless of price.',
};
const OUTPUTS = [
  { value: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', label: 'USDC' },
  { value: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', label: 'USDT' },
  { value: 'SOL', label: 'SOL' },
];

export function describeExit(c: ExitConfig): string {
  const sell = (p: number) => (p >= 0.999 ? 'sell all' : `sell ${pct(p, 0)}`);
  switch (c.kind) {
    case 'take_profit':
      return `${c.trigger.type === 'pct' ? `At +${pct(c.trigger.value, 0)} from entry` : `At ${price(c.trigger.value)}`}, ${sell(c.sellPct)}`;
    case 'stop_loss':
      return `${c.trigger.type === 'pct' ? `At −${pct(c.trigger.value, 0)} from entry` : `At ${price(c.trigger.value)}`}, ${sell(c.sellPct)}`;
    case 'trailing_stop':
      return `${pct(c.trailPct, 0)} below the high${c.activationPrice ? `, active from ${price(c.activationPrice)}` : ''}, ${sell(c.sellPct)}`;
    case 'ladder':
      return c.legs.map((l) => `+${pct(l.gainPct, 0)} → ${pct(l.sellPct, 0)}`).join(' · ');
    case 'gradual':
      return `${pct(c.totalPct, 0)} in ${c.slices} slices, every ${c.intervalMinutes >= 60 ? `${+(c.intervalMinutes / 60).toFixed(1)}h` : `${c.intervalMinutes}m`}`;
  }
}

interface Draft {
  kind: Kind;
  trigType: 'pct' | 'price';
  trigValue: number | null;
  sellPct: number | null;
  trailPct: number | null;
  activation: number | null;
  legs: Array<{ gain: number | null; sell: number | null }>;
  slices: number | null;
  interval: number | null;
  totalPct: number | null;
}

function draftFrom(c?: ExitConfig): Draft {
  const d: Draft = { kind: 'take_profit', trigType: 'pct', trigValue: 50, sellPct: 100, trailPct: 15, activation: null, legs: [{ gain: 50, sell: 25 }, { gain: 100, sell: 25 }], slices: 4, interval: 60, totalPct: 100 };
  if (!c) return d;
  d.kind = c.kind;
  if (c.kind === 'take_profit' || c.kind === 'stop_loss') {
    d.trigType = c.trigger.type;
    d.trigValue = c.trigger.type === 'pct' ? +(c.trigger.value * 100).toFixed(2) : c.trigger.value;
    d.sellPct = +(c.sellPct * 100).toFixed(2);
  } else if (c.kind === 'trailing_stop') {
    d.trailPct = +(c.trailPct * 100).toFixed(2);
    d.activation = c.activationPrice;
    d.sellPct = +(c.sellPct * 100).toFixed(2);
  } else if (c.kind === 'ladder') {
    d.legs = c.legs.map((l) => ({ gain: +(l.gainPct * 100).toFixed(2), sell: +(l.sellPct * 100).toFixed(2) }));
  } else {
    d.slices = c.slices;
    d.interval = c.intervalMinutes;
    d.totalPct = +(c.totalPct * 100).toFixed(2);
  }
  return d;
}

function configFrom(d: Draft): ExitConfig | string {
  const f = (n: number | null) => (n === null || !Number.isFinite(n) ? NaN : n);
  switch (d.kind) {
    case 'take_profit':
    case 'stop_loss': {
      const v = f(d.trigValue);
      if (!(v > 0)) return 'Enter a trigger.';
      if (!(f(d.sellPct) > 0 && f(d.sellPct) <= 100)) return 'Sell amount must be between 1% and 100%.';
      if (d.kind === 'stop_loss' && d.trigType === 'pct' && v >= 100) return 'A stop loss below entry must be under 100%.';
      return { kind: d.kind, trigger: d.trigType === 'pct' ? { type: 'pct', value: v / 100 } : { type: 'price', value: v }, sellPct: f(d.sellPct) / 100 };
    }
    case 'trailing_stop':
      if (!(f(d.trailPct) > 0 && f(d.trailPct) < 100)) return 'Trail must be between 0% and 100%.';
      if (!(f(d.sellPct) > 0 && f(d.sellPct) <= 100)) return 'Sell amount must be between 1% and 100%.';
      return { kind: 'trailing_stop', trailPct: f(d.trailPct) / 100, activationPrice: d.activation && d.activation > 0 ? d.activation : null, sellPct: f(d.sellPct) / 100 };
    case 'ladder': {
      if (d.legs.some((l) => !(f(l.gain) > 0) || !(f(l.sell) > 0))) return 'Every step needs a gain and a sell amount.';
      const total = d.legs.reduce((s, l) => s + f(l.sell), 0);
      if (total > 100.0001) return `Steps sell ${total.toFixed(0)}% in total; keep it at or under 100%.`;
      return { kind: 'ladder', legs: [...d.legs].sort((a, b) => f(a.gain) - f(b.gain)).map((l) => ({ gainPct: f(l.gain) / 100, sellPct: f(l.sell) / 100 })) };
    }
    case 'gradual':
      if (!(Number.isInteger(d.slices) && f(d.slices) >= 2 && f(d.slices) <= 48)) return 'Use 2 to 48 slices.';
      if (!(Number.isInteger(d.interval) && f(d.interval) >= 5)) return 'The interval must be at least 5 minutes.';
      if (!(f(d.totalPct) > 0 && f(d.totalPct) <= 100)) return 'Total must be between 1% and 100%.';
      return { kind: 'gradual', slices: f(d.slices), intervalMinutes: f(d.interval), totalPct: f(d.totalPct) / 100 };
  }
}

function Preview({ config, p }: { config: ExitConfig; p: PositionRow }) {
  const e = p.entryPrice;
  const rows: Array<{ label: string; trigger: number | null; sell: number }> = [];
  if (config.kind === 'take_profit' || config.kind === 'stop_loss') {
    const t = config.trigger.type === 'price' ? config.trigger.value : e === null ? null : e * (config.kind === 'take_profit' ? 1 + config.trigger.value : 1 - config.trigger.value);
    rows.push({ label: KIND_LABEL[config.kind], trigger: t, sell: config.sellPct });
  } else if (config.kind === 'ladder') {
    config.legs.forEach((l, i) => rows.push({ label: `Step ${i + 1}`, trigger: e === null ? null : e * (1 + l.gainPct), sell: l.sellPct }));
  } else if (config.kind === 'trailing_stop') {
    const start = Math.max(p.price ?? 0, config.activationPrice ?? 0);
    rows.push({ label: config.activationPrice && (p.price ?? 0) < config.activationPrice ? 'If the high were the activation price' : 'At today’s price as the high', trigger: start > 0 ? start * (1 - config.trailPct) : null, sell: config.sellPct });
  }
  const warn =
    (config.kind === 'take_profit' && rows[0]?.trigger !== null && p.price !== null && rows[0]!.trigger! <= p.price) ||
    (config.kind === 'stop_loss' && rows[0]?.trigger !== null && p.price !== null && rows[0]!.trigger! >= p.price);
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
      <div className="mb-2 text-xs font-medium text-muted">Preview · {p.token.symbol} at {price(p.price)} · entry {price(e)}</div>
      {config.kind === 'gradual' ? (
        <p className="text-muted">
          {config.slices} sells of about {qty((p.quantity * config.totalPct) / config.slices)} {p.token.symbol}
          {p.price !== null && <> (≈ {usd((p.quantity * config.totalPct * p.price) / config.slices)} each at today&apos;s price)</>}, the first at the next check, then every {config.intervalMinutes} minutes.
        </p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-faint"><tr><th className="py-1 text-left font-normal">Step</th><th className="text-right font-normal">Trigger price</th><th className="text-right font-normal">Sells</th><th className="text-right font-normal">Est. proceeds</th><th className="text-right font-normal">Est. PnL</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const q = p.quantity * r.sell;
              return (
                <tr key={r.label} className="border-t border-line/60">
                  <td className="py-1.5">{r.label}</td>
                  <td className="num text-right">{price(r.trigger)}</td>
                  <td className="num text-right">{qty(q)}</td>
                  <td className="num text-right">{r.trigger === null ? '—' : usd(q * r.trigger)}</td>
                  <td className={cx('num text-right', r.trigger !== null && e !== null ? signClass((r.trigger - e) * q) : '')}>{r.trigger === null || e === null ? '—' : usd((r.trigger - e) * q, { signed: true })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {warn && <p className="mt-2 text-xs text-warn">The trigger is already met at today&apos;s price, so this would trigger at the next check.</p>}
      <p className="mt-2 text-xs text-faint">
        Estimates use the trigger price before slippage and fees. Fast moves and thin liquidity can fill well past a trigger,
        and every exit still needs your signature, so a stop loss doesn&apos;t guarantee the exit price.
      </p>
    </div>
  );
}

function RuleForm({ positions, initialKey, rule, onDone }: { positions: PositionRow[]; initialKey?: string; rule?: ExitRuleView; onDone: () => void }) {
  const router = useRouter();
  const [key, setKey] = useState(rule?.positionKey ?? initialKey ?? positions[0]?.key ?? '');
  const [d, setD] = useState<Draft>(() => draftFrom(rule?.config));
  const [output, setOutput] = useState(rule?.output.mint ?? OUTPUTS[0]!.value);
  const [slip, setSlip] = useState<number | null>(rule?.maxSlippageBps ?? 100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = positions.find((x) => x.key === key);
  const config = useMemo(() => configFrom(d), [d]);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const needsEntry = p && p.entryPrice === null && ((d.kind === 'take_profit' || d.kind === 'stop_loss') ? d.trigType === 'pct' : d.kind === 'ladder');
  const outputs = OUTPUTS.filter((o) => o.value !== p?.token.mint && !(p?.token.mint === 'SOL' && o.value === 'SOL'));

  async function save() {
    if (!p) return setError('Choose a position.');
    if (typeof config === 'string') return setError(config);
    setBusy(true);
    setError(null);
    const r = rule
      ? await send(`/api/exits/${rule.id}`, 'PATCH', { action: 'enable', config })
      : await send('/api/exits', 'POST', { followId: p.followId, mint: p.token.mint, config, outputMint: output, maxSlippageBps: slip });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    router.refresh();
  }

  if (positions.length === 0) {
    return <p className="text-sm text-muted">Exit rules manage open positions. Open one through Mirror or an intent, or track a token you hold on the Positions page.</p>;
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Position">
          <Select
            value={key}
            onChange={setKey}
            options={positions.map((x) => ({ value: x.key, label: `${x.token.symbol} · ${qty(x.quantity)} · ${x.strategyName ?? 'own'}` }))}
          />
        </Field>
        <div>
          <span className="text-sm">Rule type</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                disabled={!!rule && rule.kind !== k}
                onClick={() => set({ kind: k })}
                aria-pressed={d.kind === k}
                className={cx('rounded-lg border px-2.5 py-1.5 text-xs disabled:opacity-40', d.kind === k ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg')}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-faint">{KIND_HELP[d.kind]}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {(d.kind === 'take_profit' || d.kind === 'stop_loss') && (
          <>
            <div>
              <span className="text-sm">Trigger</span>
              <div className="mt-1.5">
                <Segmented
                  label="Trigger type"
                  value={d.trigType}
                  onChange={(v) => set({ trigType: v, trigValue: v === 'price' ? (p?.price ? +(p.price * (d.kind === 'take_profit' ? 1.5 : 0.8)).toPrecision(4) : null) : d.kind === 'take_profit' ? 50 : 20 })}
                  options={[{ value: 'pct', label: d.kind === 'take_profit' ? 'Gain from entry' : 'Loss from entry' }, { value: 'price', label: 'Price' }]}
                />
              </div>
            </div>
            <Field label={d.trigType === 'pct' ? (d.kind === 'take_profit' ? 'Gain' : 'Loss') : 'Trigger price'}>
              <NumberInput value={d.trigValue} onChange={(v) => set({ trigValue: v })} prefix={d.trigType === 'price' ? '$' : d.kind === 'take_profit' ? '+' : '−'} suffix={d.trigType === 'pct' ? '%' : undefined} min={0} />
            </Field>
            <Field label="Sell"><NumberInput value={d.sellPct} onChange={(v) => set({ sellPct: v })} suffix="% of position" min={1} max={100} /></Field>
          </>
        )}
        {d.kind === 'trailing_stop' && (
          <>
            <Field label="Trail" help="Distance below the highest price seen"><NumberInput value={d.trailPct} onChange={(v) => set({ trailPct: v })} suffix="%" min={1} max={99} /></Field>
            <Field label="Activate at (optional)" help="Start trailing only once price reaches this"><NumberInput value={d.activation} onChange={(v) => set({ activation: v })} prefix="$" placeholder="Immediately" /></Field>
            <Field label="Sell" help="Share of the position when it triggers"><NumberInput value={d.sellPct} onChange={(v) => set({ sellPct: v })} suffix="%" min={1} max={100} /></Field>
          </>
        )}
        {d.kind === 'gradual' && (
          <>
            <Field label="Total to sell"><NumberInput value={d.totalPct} onChange={(v) => set({ totalPct: v })} suffix="% of position" min={1} max={100} /></Field>
            <Field label="Slices"><NumberInput value={d.slices} onChange={(v) => set({ slices: v })} min={2} max={48} step={1} /></Field>
            <Field label="Every"><NumberInput value={d.interval} onChange={(v) => set({ interval: v })} suffix="minutes" min={5} step={5} /></Field>
          </>
        )}
      </div>
      {d.kind === 'ladder' && (
        <div className="space-y-2">
          <span className="text-sm">Steps</span>
          <p className="text-xs text-faint">Each step sells a share of the position size when the rule is created.</p>
          {d.legs.map((l, i) => (
            <div key={i} className="flex items-end gap-3">
              <span className="pb-2.5 text-xs text-faint">{i + 1}</span>
              <div className="w-40"><span className="text-xs text-muted">At gain</span><NumberInput value={l.gain} onChange={(v) => set({ legs: d.legs.map((x, j) => (j === i ? { ...x, gain: v } : x)) })} prefix="+" suffix="%" /></div>
              <div className="w-40"><span className="text-xs text-muted">Sell</span><NumberInput value={l.sell} onChange={(v) => set({ legs: d.legs.map((x, j) => (j === i ? { ...x, sell: v } : x)) })} suffix="%" /></div>
              <button type="button" disabled={d.legs.length <= 1} onClick={() => set({ legs: d.legs.filter((_, j) => j !== i) })} className="pb-2.5 text-xs text-muted hover:text-down disabled:opacity-30">Remove</button>
            </div>
          ))}
          {d.legs.length < 10 && (
            <button type="button" onClick={() => set({ legs: [...d.legs, { gain: (d.legs.at(-1)?.gain ?? 0) + 50, sell: 25 }] })} className="text-xs text-muted underline underline-offset-4 hover:text-fg">Add step</button>
          )}
        </div>
      )}

      {!rule && (
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Receive"><Select value={output} onChange={setOutput} options={outputs} /></Field>
          <Field label="Max slippage" help="Your risk profile's limit applies if it is stricter"><NumberInput value={slip} onChange={setSlip} suffix="bps" min={1} max={5000} step={1} /></Field>
        </div>
      )}

      {needsEntry && <p className="text-sm text-warn">This position has no known entry price. Use a price trigger, or track it with your entry price on the Positions page.</p>}
      {p && typeof config !== 'string' && !needsEntry && <Preview config={config} p={p} />}

      <div className="flex flex-wrap items-center gap-2">
        <button className={buttonPrimary} disabled={busy || !p} onClick={() => void save()}>{busy ? 'Saving…' : rule ? 'Save and enable' : 'Create exit rule'}</button>
        <button className={buttonSecondary} disabled={busy} onClick={onDone}>Cancel</button>
        <span className="text-xs text-faint">When it triggers, the sell is prepared and waits for your signature for 5 minutes.</span>
      </div>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

const STATUS_TONE = { active: 'up', triggered: 'accent', completed: 'muted', cancelled: 'muted', disabled: 'warn', failed: 'down' } as const;

function RuleRow({ r, positions }: { r: ExitRuleView; positions: PositionRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = ['active', 'triggered', 'disabled', 'failed'].includes(r.status);

  async function act(action: 'disable' | 'enable' | 'cancel') {
    if (action === 'cancel' && !window.confirm('Cancel this exit rule? Your position is not affected.')) return;
    setBusy(true);
    setError(null);
    const res = await send(`/api/exits/${r.id}`, 'PATCH', { action });
    setBusy(false);
    if (!res.ok) setError(res.message);
    else router.refresh();
  }

  const progress =
    r.config.kind === 'ladder'
      ? `${r.state.legsDone?.length ?? 0}/${r.config.legs.length} steps done`
      : r.config.kind === 'gradual'
        ? <>{r.state.slicesDone ?? 0}/{r.config.slices} slices done{r.nextRunAt && r.status === 'active' ? <> · next <LocalTime ms={r.nextRunAt} /></> : null}</>
        : r.config.kind === 'trailing_stop'
          ? r.state.peakPrice !== undefined ? `high ${price(r.state.peakPrice)}` : r.config.activationPrice ? 'waiting for activation' : 'tracking from next check'
          : null;

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start gap-4 text-sm">
        <div className="min-w-[200px] flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">{r.token.symbol}</span>
            <span className="text-faint">· {KIND_LABEL[r.kind]}</span>
            <StatusDot tone={STATUS_TONE[r.status]}>{r.status === 'triggered' ? 'awaiting signature' : r.status}</StatusDot>
          </div>
          <div className="mt-0.5 text-xs text-muted">{describeExit(r.config)} → {r.output.symbol}</div>
          <div className="mt-0.5 text-xs text-faint">
            {r.strategyName ? `Mirror · ${r.strategyName}` : 'Own position'}
            {progress && <> · {progress}</>}
            {r.lastCheckedAt && live && <> · checked <Ago ms={r.lastCheckedAt} /></>}
          </div>
          {r.lastError && live && <div className="mt-1 text-xs text-down">{reasonLabel(r.lastError)}{r.attempts > 0 && ` · ${r.attempts}/3 attempts`}</div>}
        </div>
        {live && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
            <div><dt className="text-faint">Entry</dt><dd className="num text-sm">{price(r.entryPrice)}</dd></div>
            <div><dt className="text-faint">Current</dt><dd className="num text-sm">{price(r.price)}</dd></div>
            <div><dt className="text-faint">Next trigger</dt><dd className="num text-sm">{r.kind === 'gradual' ? 'time-based' : price(r.nextTriggerPrice)}</dd></div>
            <div><dt className="text-faint">Est. PnL at trigger</dt><dd className={cx('num text-sm', signClass(r.estPnlAtTriggerUsd))}>{usd(r.estPnlAtTriggerUsd, { signed: true })}</dd></div>
          </dl>
        )}
        {live && (
          <div className="flex gap-1.5">
            {r.status !== 'triggered' && <button disabled={busy} onClick={() => setEditing(!editing)} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Edit</button>}
            {r.status === 'active' && <button disabled={busy} onClick={() => void act('disable')} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Disable</button>}
            {(r.status === 'disabled' || r.status === 'failed') && <button disabled={busy} onClick={() => void act('enable')} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Enable</button>}
            <button disabled={busy} onClick={() => void act('cancel')} className="rounded-md border border-line px-2 py-1 text-xs text-down">Cancel</button>
          </div>
        )}
      </div>
      {editing && (
        <div className="mt-4 rounded-xl border border-line p-4">
          <RuleForm positions={positions.filter((p) => p.key === r.positionKey)} rule={r} onDone={() => setEditing(false)} />
        </div>
      )}
      {error && <p className="mt-2 text-sm text-down">{error}</p>}
    </li>
  );
}

export function ExitsSection({ view, initialKey, now }: { view: ExitsView; initialKey?: string; now: number }) {
  const [creating, setCreating] = useState(!!initialKey);
  const live = view.rules.filter((r) => ['active', 'triggered', 'disabled', 'failed'].includes(r.status));
  const done = view.rules.filter((r) => r.status === 'completed' || r.status === 'cancelled');
  const unprotected = view.positions.filter((p) => p.activeRules === 0);
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionTitle aside={!creating && view.positions.length > 0 ? <button className={cx(buttonPrimary, 'h-8 px-3 text-xs')} onClick={() => setCreating(true)}>New exit rule</button> : undefined}>
          {creating ? 'New exit rule' : 'Exit rules'}
        </SectionTitle>
        {creating ? (
          <RuleForm positions={view.positions} initialKey={initialKey} onDone={() => setCreating(false)} />
        ) : live.length === 0 ? (
          <p className="text-sm text-muted">
            {view.positions.length === 0
              ? 'No open positions to protect yet. Exit rules work on mirrored positions, intent buys and tokens you track.'
              : 'No exit rules yet. Add a take profit, stop loss, trailing stop, partial take profit or gradual exit to any open position.'}
          </p>
        ) : (
          <ul className="divide-y divide-line/60">{live.map((r) => <RuleRow key={r.id} r={r} positions={view.positions} />)}</ul>
        )}
        {!creating && unprotected.length > 0 && live.length > 0 && (
          <p className="mt-3 text-xs text-faint">{unprotected.length} open position{unprotected.length > 1 ? 's have' : ' has'} no exit rule: {unprotected.slice(0, 5).map((p) => p.token.symbol).join(', ')}.</p>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle>How exits run</SectionTitle>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>Rules are checked against Jupiter prices about every 15 seconds while your dashboard is open, and by the LENS monitor when it is scheduled. A rule never fires on a missing or stale price.</li>
          <li>A triggered rule prepares one sell and waits for your signature. If you miss it, it expires after 5 minutes and re-arms; three failed attempts disable the rule.</li>
          <li>Each trigger runs once: the same step can&apos;t create two sells. When a position closes, its remaining rules are cancelled.</li>
          <li>Exits on mirrored positions settle the same profit share as any mirrored sell. Your own positions carry no LENS fee.</li>
        </ul>
      </Card>

      {done.length > 0 && (
        <Card className="p-5">
          <SectionTitle>Completed and cancelled rules</SectionTitle>
          <ul className="divide-y divide-line/60">
            {done.slice(0, 30).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="font-medium">{r.token.symbol}</span>
                <span className="text-muted">{KIND_LABEL[r.kind]} · {describeExit(r.config)}</span>
                <span className="ml-auto"><StatusDot tone="muted">{r.status}</StatusDot></span>
                <span className="text-xs text-faint"><LocalTime ms={r.createdAt} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div>
        <h2 className="mb-3 text-[15px] font-medium">Exit history</h2>
        <ActivityTable activity={view.history} now={now} sources={false} />
      </div>
    </div>
  );
}
