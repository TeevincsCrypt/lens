import Link from 'next/link';
import { cx } from './ui';

/** A segmented control made of links, so the choice lives in the URL. */
export function FilterLinks<T extends string>({
  label,
  options,
  value,
  href,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  href: (v: T) => string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <Link
          key={o.value}
          href={href(o.value)}
          scroll={false}
          role="radio"
          aria-checked={value === o.value}
          className={cx('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}
