import type { TradeView } from '@/server/data/types';
import { qty, relativeTime, shortAddress, usd } from '@/lib/format';
import { cx } from './ui';

export function SideTag({ side }: { side: 'buy' | 'sell' | 'swap' }) {
  return (
    <span
      className={cx(
        'inline-block w-11 rounded-md py-0.5 text-center text-[11px] font-medium uppercase',
        side === 'buy' ? 'bg-up/10 text-up' : side === 'sell' ? 'bg-down/10 text-down' : 'bg-surface-3 text-muted',
      )}
    >
      {side}
    </span>
  );
}

export function TxLink({ signature }: { signature: string | null }) {
  if (!signature) return <span className="text-faint" title="Synthetic demo trade — no on-chain transaction">demo</span>;
  return (
    <a
      href={`https://solscan.io/tx/${signature}`}
      target="_blank"
      rel="noopener noreferrer"
      className="num text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
    >
      {shortAddress(signature, 4)}
    </a>
  );
}

export function TradesTable({ trades, now }: { trades: TradeView[]; now: number }) {
  if (trades.length === 0) return <p className="py-6 text-center text-sm text-faint">No swaps indexed yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="text-xs text-faint">
          <tr className="border-b border-line">
            <th className="py-2 pr-3 text-left font-normal">Side</th>
            <th className="py-2 pr-3 text-left font-normal">Swap</th>
            <th className="py-2 pr-3 text-right font-normal">Value</th>
            <th className="py-2 pr-3 text-left font-normal">Venue</th>
            <th className="py-2 pr-3 text-right font-normal">Time</th>
            <th className="py-2 text-right font-normal">Tx</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t) => (
            <tr key={t.id} className="border-b border-line/60 last:border-0">
              <td className="py-2.5 pr-3"><SideTag side={t.side} /></td>
              <td className="py-2.5 pr-3">
                <span className="num">{qty(t.input.amount)}</span> <span className="text-muted">{t.input.symbol}</span>
                <span className="px-1.5 text-faint">→</span>
                <span className="num">{qty(t.output.amount)}</span> <span className="text-muted">{t.output.symbol}</span>
              </td>
              <td className="num py-2.5 pr-3 text-right">{t.usdValue === null ? <span className="text-warn" title="Could not be priced; excluded from PnL">unpriced</span> : usd(t.usdValue)}</td>
              <td className="py-2.5 pr-3 capitalize text-muted">{t.venue ?? '—'}</td>
              <td className="py-2.5 pr-3 text-right text-muted" title={new Date(t.ts).toISOString()}>{relativeTime(t.ts, now)}</td>
              <td className="py-2.5 text-right"><TxLink signature={t.signature} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
