'use client';

import { buttonSecondary } from './ui';

export function PrintButton({ label = 'Download PDF' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`${buttonSecondary} print:hidden`}>
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
        <path d="M8 2v8m0 0 3-3m-3 3L5 7M3 12.5h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </button>
  );
}
