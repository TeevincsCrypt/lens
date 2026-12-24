'use client';

import type { ReactNode } from 'react';
import { cx } from './ui';

export const fieldBox = 'mt-1.5 flex h-10 items-center rounded-lg border border-line bg-surface-2 px-3 focus-within:border-line-strong';

export function Field({ label, help, children, className }: { label: string; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="text-sm">{label}</span>
      {help && <span className="mt-0.5 block text-xs text-faint">{help}</span>}
      {children}
    </label>
  );
}

export function NumberInput(props: {
  value: number | null; onChange: (n: number | null) => void; prefix?: string; suffix?: string; min?: number; max?: number; step?: number; placeholder?: string; disabled?: boolean;
}) {
  return (
    <span className={cx(fieldBox, props.disabled && 'opacity-50')}>
      {props.prefix && <span className="mr-1 text-muted">{props.prefix}</span>}
      <input
        type="number"
        inputMode="decimal"
        disabled={props.disabled}
        placeholder={props.placeholder}
        className="num w-full min-w-0 bg-transparent outline-none placeholder:text-faint"
        value={props.value === null || !Number.isFinite(props.value) ? '' : props.value}
        min={props.min}
        max={props.max}
        step={props.step ?? 'any'}
        onChange={(e) => props.onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
      {props.suffix && <span className="ml-1 shrink-0 text-muted">{props.suffix}</span>}
    </span>
  );
}

export function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }> }) {
  return (
    <span className={fieldBox}>
      <select className="w-full bg-transparent text-sm outline-none" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </span>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-brand' : 'bg-line-strong')}
    >
      <span className={cx('inline-block size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

/** POST/PATCH JSON helper that surfaces the API's message. */
export async function send(url: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; message: string }> {
  try {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const issues = Array.isArray(data.issues) ? (data.issues as Array<{ message?: string; path?: unknown[] }>).map((i) => `${(i.path ?? []).join('.')}: ${i.message}`).join('; ') : '';
      return { ok: false, message: String(data.message ?? 'Request failed.') + (issues ? ` ${issues}` : '') };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, message: 'Network error. Nothing was changed.' };
  }
}

export function StatusDot({ tone, children }: { tone: 'up' | 'warn' | 'down' | 'muted' | 'accent'; children: ReactNode }) {
  const c = { up: 'text-up', warn: 'text-warn', down: 'text-down', muted: 'text-muted', accent: 'text-accent' }[tone];
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-xs font-medium capitalize', c)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}
