'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { TradingStatusView } from '@/server/data/trading-types';
import { reasonLabel } from '@/lib/format';
import { Ago } from '../time';
import { send } from '../forms';
import { cx } from '../ui';

const TONE = { active: 'border-up/30 text-up', paused: 'border-warn/40 text-warn', stopped: 'border-down/40 text-down' } as const;
const LABEL = { active: 'Trading active', paused: 'Trading paused', stopped: 'Automated trading stopped' } as const;

/** Always-visible account trading status with the emergency controls. */
export function TradingStatusControl({ status, compact = false }: { status: TradingStatusView; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: 'pause' | 'resume' | 'stop') {
    const msg = {
      pause: 'Pause trading? Mirror copies and intents stop creating new trades' + (status.exitsWhenPaused ? '; exit rules keep protecting your positions.' : ', and so do exit rules.'),
      stop: 'Stop all automated trading? Every follow is paused, exit rules and intents stop, and trades waiting for your signature are cancelled. Nothing is sold. You can still close positions manually.',
      resume: 'Resume trading with your current risk limits?',
    }[action];
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    const r = await send('/api/risk/status', 'POST', { action });
    setBusy(false);
    if (!r.ok) setError(r.message);
    else router.refresh();
  }

  return (
    <div className={cx('flex flex-col gap-2', compact ? '' : 'items-end')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx('inline-flex items-center gap-1.5 rounded-full border bg-surface px-2.5 py-1 text-xs font-medium', TONE[status.status])} role="status">
          <span className={cx('size-1.5 rounded-full bg-current', status.status === 'active' && 'animate-pulse')} aria-hidden />
          {LABEL[status.status]}
        </span>
        {status.status === 'active' ? (
          <>
            <button disabled={busy} onClick={() => void act('pause')} className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium hover:bg-surface-3 disabled:opacity-50">Pause trading</button>
            <button disabled={busy} onClick={() => void act('stop')} className="rounded-lg border border-down/40 bg-surface px-3 py-1.5 text-xs font-medium text-down hover:bg-down/5 disabled:opacity-50">Stop all</button>
          </>
        ) : (
          <>
            <button disabled={busy} onClick={() => void act('resume')} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-strong disabled:opacity-50">Resume trading</button>
            {status.status === 'paused' && (
              <button disabled={busy} onClick={() => void act('stop')} className="rounded-lg border border-down/40 bg-surface px-3 py-1.5 text-xs font-medium text-down disabled:opacity-50">Stop all</button>
            )}
          </>
        )}
      </div>
      {status.status !== 'active' && (
        <p className="text-xs text-muted">
          {status.reason ? reasonLabel(status.reason) : LABEL[status.status]} · <Ago ms={status.since} />
          {status.status === 'paused' && (status.exitsWhenPaused ? ' · exit rules still running' : ' · exit rules paused too')}
        </p>
      )}
      {error && <p className="text-xs text-down">{error}</p>}
    </div>
  );
}
