'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DEFAULT_ACCOUNT_RULES, RULE_BOUNDS, RULE_KEYS, type AccountRiskRules } from '@lens/core';
import type { RiskProfileView, RiskView } from '@/server/data/trading-types';
import { pct, reasonLabel, signClass, usd } from '@/lib/format';
import { LocalTime } from '../time';
import { Field, NumberInput, StatusDot, Toggle, fieldBox, send } from '../forms';
import { TxLink } from '../trades-table';
import { Card, SectionTitle, Stat, buttonPrimary, buttonSecondary, cx } from '../ui';

type RuleKey = keyof AccountRiskRules;

/** UI metadata per rule. `scale` converts the stored value to what the user types (fractions shown as %). */
const RULES: Record<RuleKey, { label: string; help: string; unit: 'usd' | 'pct' | 'bps'; action: string }> = {
  maxTradeUsd: { label: 'Max trade size', help: 'Largest single buy, from any source.', unit: 'usd', action: 'Blocks the trade' },
  dailyLossUsd: { label: 'Daily loss limit', help: 'Realized plus change in unrealized PnL since 00:00 UTC.', unit: 'usd', action: 'Pauses trading' },
  maxAllocationPct: { label: 'Max portfolio allocation', help: 'Share of trading capital committed to open positions.', unit: 'pct', action: 'Blocks the trade' },
  maxTokenExposurePct: { label: 'Max exposure per token', help: 'Share of trading capital in any one token.', unit: 'pct', action: 'Blocks the trade' },
  maxSlippageBps: { label: 'Max slippage', help: 'Caps the slippage of every trade, buys and sells.', unit: 'bps', action: 'Caps or blocks' },
  minLiquidityUsd: { label: 'Min token liquidity', help: 'Jupiter-reported liquidity required to buy a token.', unit: 'usd', action: 'Blocks the trade' },
  maxDrawdownPct: { label: 'Max drawdown', help: 'Fall in LENS equity (capital + PnL) from its peak.', unit: 'pct', action: 'Pauses trading' },
};

const toInput = (k: RuleKey, v: number) => (RULES[k].unit === 'pct' ? +(v * 100).toFixed(2) : v);
const fromInput = (k: RuleKey, v: number) => (RULES[k].unit === 'pct' ? v / 100 : v);
const show = (k: RuleKey, v: number) => (RULES[k].unit === 'pct' ? pct(v, 0) : RULES[k].unit === 'bps' ? `${v} bps` : usd(v, { compact: true }));

function ProfileEditor({ profile, onDone, first }: { profile?: RiskProfileView; onDone: () => void; first: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(profile?.name ?? (first ? 'Default' : ''));
  const [capital, setCapital] = useState<number | null>(profile?.tradingCapitalUsd ?? 1000);
  const [rules, setRules] = useState<AccountRiskRules>(profile?.rules ?? DEFAULT_ACCOUNT_RULES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRule = (k: RuleKey, patch: Partial<{ enabled: boolean; value: number }>) => setRules((r) => ({ ...r, [k]: { ...r[k], ...patch } }));

  async function save(activate: boolean) {
    if (!name.trim()) return setError('Name the profile.');
    if (!capital || capital <= 0) return setError('Enter your trading capital.');
    for (const k of RULE_KEYS) {
      const [lo, hi] = RULE_BOUNDS[k];
      if (!(rules[k].value >= lo && rules[k].value <= hi)) return setError(`${RULES[k].label} must be between ${show(k, lo)} and ${show(k, hi)}.`);
    }
    setBusy(true);
    setError(null);
    const body = { name: name.trim(), tradingCapitalUsd: capital, rules, activate };
    const r = profile ? await send(`/api/risk/profiles/${profile.id}`, 'PATCH', body) : await send('/api/risk/profiles', 'POST', body);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Profile name">
          <span className={fieldBox}><input className="w-full bg-transparent text-sm outline-none" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Conservative" /></span>
        </Field>
        <Field label="Trading capital" help="The amount these percentages are measured against.">
          <NumberInput value={capital} onChange={setCapital} prefix="$" min={1} />
        </Field>
      </div>
      <ul className="divide-y divide-line/60 rounded-xl border border-line">
        {RULE_KEYS.map((k) => (
          <li key={k} className="flex flex-wrap items-center gap-4 px-4 py-3">
            <Toggle checked={rules[k].enabled} onChange={(v) => setRule(k, { enabled: v })} label={RULES[k].label} />
            <div className="min-w-[200px] flex-1">
              <div className={cx('text-sm', !rules[k].enabled && 'text-muted')}>{RULES[k].label}</div>
              <div className="text-xs text-faint">{RULES[k].help} {RULES[k].action}.</div>
            </div>
            <div className="w-40">
              <NumberInput
                value={toInput(k, rules[k].value)}
                onChange={(v) => setRule(k, { value: v === null ? NaN : fromInput(k, v) })}
                prefix={RULES[k].unit === 'usd' ? '$' : undefined}
                suffix={RULES[k].unit === 'pct' ? '%' : RULES[k].unit === 'bps' ? 'bps' : undefined}
                disabled={!rules[k].enabled}
              />
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button className={buttonPrimary} disabled={busy} onClick={() => void save(!profile?.active)}>
          {busy ? 'Saving…' : profile ? (profile.active ? 'Save' : 'Save and activate') : 'Create and activate'}
        </button>
        {!profile && !first && <button className={buttonSecondary} disabled={busy} onClick={() => void save(false)}>Create without activating</button>}
        <button className={buttonSecondary} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
      <p className="text-xs text-faint">Changing the active profile&apos;s capital restarts drawdown tracking from current equity.</p>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

function Profiles({ view }: { view: RiskView }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(view.profiles.length === 0 ? 'new' : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(p: RiskProfileView, what: 'activate' | 'delete') {
    if (what === 'delete' && !window.confirm(`Delete “${p.name}”?${p.active ? ' Without an active profile, only per-follow and per-feature limits apply.' : ''}`)) return;
    setBusy(true);
    setError(null);
    const r = what === 'delete' ? await send(`/api/risk/profiles/${p.id}`, 'DELETE') : await send(`/api/risk/profiles/${p.id}`, 'PATCH', { activate: true });
    setBusy(false);
    if (!r.ok) setError(r.message);
    else router.refresh();
  }

  return (
    <Card className="p-5">
      <SectionTitle aside={editing === null && view.profiles.length < 10 ? <button className="hover:text-fg" onClick={() => setEditing('new')}>New profile</button> : undefined}>
        Risk profiles
      </SectionTitle>
      {editing === 'new' ? (
        <ProfileEditor first={view.profiles.length === 0} onDone={() => setEditing(null)} />
      ) : (
        <ul className="space-y-3">
          {view.profiles.map((p) => (
            <li key={p.id} className={cx('rounded-xl border p-4', p.active ? 'border-brand/40' : 'border-line')}>
              {editing === p.id ? (
                <ProfileEditor profile={p} first={false} onDone={() => setEditing(null)} />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium">{p.name}</span>
                    {p.active && <StatusDot tone="up">active</StatusDot>}
                    <span className="text-xs text-faint">capital {usd(p.tradingCapitalUsd)}</span>
                    <div className="ml-auto flex gap-1.5">
                      {!p.active && <button disabled={busy} onClick={() => void act(p, 'activate')} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Activate</button>}
                      <button disabled={busy} onClick={() => setEditing(p.id)} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">Edit</button>
                      <button disabled={busy} onClick={() => void act(p, 'delete')} className="rounded-md border border-line px-2 py-1 text-xs text-down">Delete</button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                    {RULE_KEYS.map((k) => (
                      <span key={k} className={p.rules[k].enabled ? 'text-muted' : 'text-faint line-through'}>
                        {RULES[k].label}: <span className="num">{show(k, p.rules[k].value)}</span>
                      </span>
                    ))}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-sm text-down">{error}</p>}
    </Card>
  );
}

interface Approval {
  account: string;
  mint: string;
  delegate: string;
  delegatedAmount: string;
  decimals: number;
}

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};

function Approvals() {
  const { signTransaction } = useWallet();
  const [items, setItems] = useState<Approval[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'signing'>('loading');
  const [msg, setMsg] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);

  async function load() {
    setState('loading');
    const r = await fetch('/api/wallet/approvals').catch(() => null);
    if (!r?.ok) return setState('error');
    setItems(((await r.json()) as { approvals: Approval[] }).approvals);
    setState('ready');
  }
  useEffect(() => {
    void load();
  }, []);

  async function revoke(accounts: string[]) {
    if (!signTransaction) return setMsg('This wallet cannot sign transactions.');
    if (!window.confirm(`Revoke ${accounts.length} approval${accounts.length > 1 ? 's' : ''}? You sign one transaction that only removes them.`)) return;
    setState('signing');
    setMsg(null);
    setSig(null);
    try {
      const built = await send('/api/wallet/approvals', 'POST', { accounts });
      if (!built.ok) throw new Error(built.message);
      const signed = await signTransaction(VersionedTransaction.deserialize(b64ToBytes(String(built.data.transaction))));
      const sent = await send('/api/wallet/approvals/submit', 'POST', { signed: bytesToB64(signed.serialize()) });
      if (!sent.ok) throw new Error(sent.message);
      setSig(String(sent.data.signature ?? ''));
      setMsg(sent.data.status === 'confirmed' ? 'Revoked. Confirmed on-chain.' : sent.data.status === 'failed' ? 'The revoke failed on-chain; nothing changed.' : 'Sent. Confirming…');
      await load();
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Revoke failed.';
      setMsg(/reject|declin|cancel/i.test(m) ? 'You declined the signature. Nothing changed.' : m);
      setState('ready');
    }
  }

  return (
    <Card className="p-5">
      <div id="approvals" className="scroll-mt-24" />
      <SectionTitle aside={<button className="hover:text-fg" onClick={() => void load()}>Refresh</button>}>Token approvals on your wallet</SectionTitle>
      <p className="mb-3 text-sm text-muted">
        LENS holds no approvals: every LENS trade is signed by you. Other apps may have been granted permission to move your tokens; you can remove those here.
      </p>
      {state === 'loading' && <p className="text-sm text-muted">Reading your token accounts…</p>}
      {state === 'error' && <p className="text-sm text-muted">Couldn&apos;t read approvals right now.</p>}
      {items && state !== 'loading' && (items.length === 0 ? (
        <p className="text-sm text-muted">No active token approvals on this wallet.</p>
      ) : (
        <>
          <ul className="divide-y divide-line/60">
            {items.map((a) => (
              <li key={a.account} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="font-mono text-xs">{a.mint.slice(0, 4)}…{a.mint.slice(-4)}</span>
                <span className="text-muted">delegate <span className="font-mono text-xs">{a.delegate.slice(0, 4)}…{a.delegate.slice(-4)}</span></span>
                <span className="num text-muted">{(Number(a.delegatedAmount) / 10 ** a.decimals).toLocaleString('en-US', { maximumFractionDigits: 4 })} allowed</span>
                <button disabled={state === 'signing'} onClick={() => void revoke([a.account])} className="ml-auto rounded-md border border-line px-2 py-1 text-xs text-down disabled:opacity-50">Revoke</button>
              </li>
            ))}
          </ul>
          {items.length > 1 && (
            <button disabled={state === 'signing'} onClick={() => void revoke(items.slice(0, 20).map((a) => a.account))} className={cx(buttonSecondary, 'mt-3 h-8 text-xs')}>
              Revoke all{items.length > 20 ? ' (first 20)' : ''}
            </button>
          )}
        </>
      ))}
      {msg && <p className="mt-3 text-sm text-muted">{msg} {sig && <TxLink signature={sig} />}</p>}
    </Card>
  );
}

export function RiskSection({ view }: { view: RiskView }) {
  const p = view.profile;
  const dailyLimit = p?.rules.dailyLossUsd.enabled ? p.rules.dailyLossUsd.value : null;
  const ddLimit = p?.rules.maxDrawdownPct.enabled ? p.rules.maxDrawdownPct.value : null;
  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
        <Stat label="Committed to positions" value={usd(view.committedUsd)} sub={view.allocationPct !== null ? `${pct(view.allocationPct, 0)} of capital${p?.rules.maxAllocationPct.enabled ? ` · limit ${pct(p.rules.maxAllocationPct.value, 0)}` : ''}` : 'at current prices'} />
        <Stat label="Realized today" value={usd(view.realizedTodayUsd, { signed: true })} valueClass={signClass(view.realizedTodayUsd)} sub="since 00:00 UTC" />
        <Stat label="Today's PnL" value={usd(view.dailyPnlUsd, { signed: true })} valueClass={signClass(view.dailyPnlUsd)} sub={`unrealized now ${usd(view.unrealizedUsd, { signed: true })}`} />
        <Stat
          label="Loss allowance left today"
          value={view.remainingDailyLossUsd === null ? '—' : usd(view.remainingDailyLossUsd)}
          valueClass={view.remainingDailyLossUsd !== null && dailyLimit && view.remainingDailyLossUsd < dailyLimit * 0.25 ? 'text-warn' : undefined}
          sub={dailyLimit ? `of ${usd(dailyLimit)}` : 'no daily loss limit'}
        />
        <Stat label="Drawdown" value={pct(view.drawdownPct, 1)} valueClass={ddLimit && view.drawdownPct > ddLimit * 0.75 ? 'text-warn' : undefined} sub={ddLimit ? `limit ${pct(ddLimit, 0)} · peak ${usd(view.peakEquityUsd)}` : 'drawdown limit off'} />
      </Card>
      {view.unpricedPositions > 0 && (
        <p className="text-xs text-warn">{view.unpricedPositions} position{view.unpricedPositions > 1 ? 's have' : ' has'} no reliable price; they are left out of unrealized PnL and drawdown.</p>
      )}

      {view.alerts.length > 0 && (
        <Card className="border-warn/40 p-5">
          <SectionTitle aside="last 24 hours">Alerts</SectionTitle>
          <ul className="space-y-2 text-sm">
            {view.alerts.slice(0, 5).map((e) => (
              <li key={e.id} className="flex flex-wrap gap-2">
                <StatusDot tone={e.action === 'blocked' ? 'warn' : 'down'}>{e.action}</StatusDot>
                <span>{reasonLabel(e.rule)}</span>
                {e.detail && <span className="text-muted">· {e.detail}</span>}
                <span className="ml-auto text-xs text-faint"><LocalTime ms={e.ts} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2"><Profiles view={view} /></div>
        <Card className="p-5">
          <SectionTitle>Exposure by token</SectionTitle>
          {view.exposure.length === 0 ? (
            <p className="text-sm text-muted">No open positions.</p>
          ) : (
            <ul className="space-y-2.5">
              {view.exposure.slice(0, 12).map((x) => {
                const limit = p?.rules.maxTokenExposurePct.enabled ? p.rules.maxTokenExposurePct.value : null;
                const share = x.shareOfCapital;
                return (
                  <li key={x.token.mint} className="text-sm">
                    <div className="flex justify-between gap-3">
                      <span>{x.token.symbol}</span>
                      <span className="num text-muted">{usd(x.valueUsd)}{share !== null && ` · ${pct(share, 0)}`}</span>
                    </div>
                    {share !== null && (
                      <div className="mt-1 h-1 rounded-full bg-surface-3" aria-hidden>
                        <div className={cx('h-1 rounded-full', limit && share > limit ? 'bg-down' : 'bg-fg/40')} style={{ width: `${Math.min(100, share * 100)}%` }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs text-faint">Valued at current prices (at cost when unpriced), the same measure the allocation and exposure limits use.</p>
        </Card>
      </div>

      <Card className="p-5">
        <SectionTitle>Risk log</SectionTitle>
        {view.events.length === 0 ? (
          <p className="text-sm text-muted">No risk events yet. Blocked trades, automatic pauses and manual pause, stop and resume actions are recorded here.</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {view.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <StatusDot tone={e.action === 'resumed' ? 'up' : e.action === 'blocked' || e.action === 'alert' ? 'warn' : 'down'}>{e.action}</StatusDot>
                <span>{reasonLabel(e.rule)}</span>
                {e.source && <span className="text-xs text-faint">{e.source}</span>}
                {e.detail && <span className="text-xs text-muted">{e.detail}</span>}
                <span className="ml-auto text-xs text-faint"><LocalTime ms={e.ts} /></span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Approvals />

      <p className="text-xs leading-relaxed text-faint">
        Buys must pass every enabled rule; sells are only checked for slippage, so a protective exit is never blocked by a size limit.
        These limits apply to Mirror, Exit, Intent and manual trades on top of each feature&apos;s own settings, and the stricter limit wins.
        They reduce exposure to specific failure modes and are not a guarantee against losses.
      </p>
    </div>
  );
}
