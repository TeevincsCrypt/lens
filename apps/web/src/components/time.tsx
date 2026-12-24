'use client';

import { useSyncExternalStore } from 'react';
import { dateTime, relativeTime } from '@/lib/format';

const noop = () => () => {};
/** False during the server render and hydration, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/**
 * A timestamp in the viewer's own time zone. The server doesn't know it, so the first
 * render shows UTC (labelled) and switches to local time once hydrated — no mismatch.
 */
export function LocalTime({ ms }: { ms: number | null | undefined }) {
  const hydrated = useHydrated();
  if (!ms) return <>—</>;
  if (hydrated) return <time dateTime={new Date(ms).toISOString()}>{dateTime(ms)}</time>;
  const utc = new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return <time dateTime={new Date(ms).toISOString()}>{utc} UTC</time>;
}

/** "12s ago", computed on the client only (a server-rendered age would already be stale). */
export function Ago({ ms }: { ms: number }) {
  const hydrated = useHydrated();
  return <time dateTime={new Date(ms).toISOString()}>{hydrated ? relativeTime(ms) : ''}</time>;
}
