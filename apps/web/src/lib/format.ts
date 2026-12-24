export function shortAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 1) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

export function pct(n: number | null | undefined, digits = 1, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const v = (n * 100).toFixed(digits);
  return `${signed && n > 0 ? '+' : ''}${v}%`;
}

export function usd(n: number | null | undefined, opts: { signed?: boolean; compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const body =
    opts.compact && abs >= 10_000
      ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(abs)
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = n < 0 ? '−' : opts.signed && n > 0 ? '+' : '';
  return `${sign}$${body}`;
}

export function qty(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n);
  if (abs >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const m = seconds / 60;
  if (m < 60) return `${Math.max(1, Math.round(m))}m`;
  const h = m / 60;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)}h`;
  return `${(h / 24).toFixed(h / 24 < 10 ? 1 : 0)}d`;
}

export function age(fromMs: number | null | undefined, nowMs = Date.now()): string {
  if (!fromMs) return '—';
  const days = Math.floor((nowMs - fromMs) / 86_400_000);
  if (days < 1) return '<1d';
  if (days < 60) return `${days}d`;
  const months = Math.floor(days / 30.4);
  if (months < 24) return `${months}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

export function relativeTime(ms: number, nowMs = Date.now()): string {
  const s = Math.round((nowMs - ms) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

export function signClass(n: number | null | undefined): string {
  if (n === null || n === undefined || n === 0 || !Number.isFinite(n)) return 'text-fg';
  return n > 0 ? 'text-up' : 'text-down';
}

const REASONS: Record<string, string> = {
  below_minimum: 'Below your minimum trade size',
  exposure_limit_reached: 'Token exposure limit reached',
  insufficient_balance: 'Insufficient balance',
  creator_portfolio_unknown: 'Creator portfolio value unknown',
  slippage_exceeded: 'Slippage exceeded — transaction reverted, no funds moved',
  stale_signal: 'Signal too old',
  invalid_signal: 'Invalid signal',
};

/** Human label for an execution skip/failure reason code. */
export function reasonLabel(code: string | null | undefined): string {
  if (!code) return '';
  return REASONS[code] ?? code.replace(/_/g, ' ');
}
