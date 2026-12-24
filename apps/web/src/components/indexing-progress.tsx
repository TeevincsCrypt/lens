'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BACKFILL_LIMITS } from '@/lib/limits';
import { buttonPrimary, cx } from './ui';

interface Progress {
  processed: number;
  complete: boolean;
  verification?: string;
  live?: string;
}

/** Drives the creator's backfill chunk by chunk and shows honest progress. */
export function IndexingProgress({ slug, onDone }: { slug: string; onDone?: () => void }) {
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    let failures = 0;
    async function loop() {
      while (!stopped.current) {
        try {
          const res = await fetch(`/api/strategies/${slug}/index`, { method: 'POST' });
          const body = (await res.json()) as Progress & { error?: string; message?: string };
          if (!res.ok) throw new Error(body.message ?? body.error ?? 'Indexing failed');
          failures = 0;
          setP(body);
          setError(null);
          if (body.complete) {
            onDone?.();
            return;
          }
        } catch (e) {
          failures++;
          setError(e instanceof Error ? e.message : 'Indexing failed');
          if (failures >= 3) return;
          await new Promise((r) => setTimeout(r, 3000 * failures));
        }
      }
    }
    void loop();
    return () => {
      stopped.current = true;
    };
  }, [slug, attempt, onDone]);

  const share = p ? Math.min(1, p.processed / BACKFILL_LIMITS.maxTxs) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{p?.complete ? 'History indexed' : 'Indexing on-chain history…'}</span>
        <span className="num text-muted">{p ? `${p.processed.toLocaleString('en-US')} transactions` : 'starting'}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={cx('h-full rounded-full bg-brand transition-[width] duration-700', !p?.complete && 'animate-pulse')}
          style={{ width: `${p?.complete ? 100 : Math.max(4, share * 100)}%` }}
        />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-faint">
        LENS reads up to {BACKFILL_LIMITS.maxTxs.toLocaleString('en-US')} transactions from the last {BACKFILL_LIMITS.maxDays} days,
        classifies each one, and prices swaps at the minute they happened. Keep this page open; it continues where it left off if you leave.
      </p>
      {error && (
        <p className="mt-3 text-sm text-down">
          {error}{' '}
          <button className="underline underline-offset-4" onClick={() => setAttempt((a) => a + 1)}>Retry</button>
        </p>
      )}
      {p?.complete && (
        <div className="mt-5 flex items-center gap-4">
          <Link href={`/strategies/${slug}`} className={buttonPrimary}>View your profile</Link>
          <span className="text-xs text-muted">Verification: {p.verification?.replace('_', ' ') ?? '—'}</span>
        </div>
      )}
    </div>
  );
}
