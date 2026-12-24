'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { useState } from 'react';
import { shortAddress } from '@/lib/format';
import { ConnectButton } from './wallet/connect-button';
import { IndexingProgress } from './indexing-progress';
import { PROFIT_SHARE } from '@/lib/limits';
import { useSession } from './wallet/session';
import { Card, buttonPrimary, cx } from './ui';

const STYLES = [
  ['swing', 'Swing'], ['position', 'Position'], ['momentum', 'Momentum'], ['rotation', 'Rotation'],
  ['scalper', 'Scalper'], ['algorithmic', 'Algorithmic'], ['other', 'Mixed'],
] as const;

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function CreateStrategy({ configured }: { configured: boolean }) {
  const { publicKey } = useWallet();
  const { sessionWallet, signIn, signingIn, error: authError } = useSession();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [style, setStyle] = useState<string>('swing');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const step = created ? 3 : !publicKey ? 0 : !sessionWallet ? 1 : 2;
  const effectiveSlug = slugTouched ? slug : slugify(name);
  const valid = name.trim().length >= 3 && /^[a-z0-9][a-z0-9-]{2,39}$/.test(effectiveSlug);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/strategies', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, slug: effectiveSlug, style, description }),
      });
      const body = await res.json();
      if (!res.ok) {
        const map: Record<string, string> = {
          slug_taken: 'That URL is taken — choose another.',
          wallet_already_listed: 'This wallet already has an active strategy.',
          not_configured: 'Listing opens once the LENS database is configured.',
          sign_in_required: 'Your session expired. Sign in again.',
        };
        throw new Error(map[body.error] ?? 'Could not create the strategy.');
      }
      setCreated(body.slug as string);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  }

  const stepCls = (i: number) => cx('flex size-6 items-center justify-center rounded-full border text-xs', step > i ? 'border-up text-up' : step === i ? 'border-fg text-fg' : 'border-line text-faint');

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <ol className="space-y-4 text-sm">
        {['Connect wallet', 'Prove ownership', 'Create profile', 'Index history'].map((s, i) => (
          <li key={s} className="flex items-center gap-3">
            <span className={stepCls(i)}>{step > i ? '✓' : i + 1}</span>
            <span className={step >= i ? 'text-fg' : 'text-faint'}>{s}</span>
          </li>
        ))}
      </ol>

      <Card className="p-6">
        {step === 0 && (
          <div>
            <h2 className="font-medium">Connect the wallet you trade from</h2>
            <p className="mt-1.5 text-sm text-muted">Your strategy mirrors this wallet&apos;s spot swaps. Use the wallet whose history you want followers to evaluate.</p>
            <div className="mt-5"><ConnectButton /></div>
          </div>
        )}
        {step === 1 && (
          <div>
            <h2 className="font-medium">Prove you own {shortAddress(publicKey!.toBase58())}</h2>
            <p className="mt-1.5 text-sm text-muted">
              Sign a message to verify ownership. Only wallets that prove ownership can be listed — nobody can list a wallet
              they don&apos;t control. Signing is free and is not a transaction.
            </p>
            <button className={cx(buttonPrimary, 'mt-5')} disabled={signingIn} onClick={() => void signIn()}>
              {signingIn ? 'Check your wallet…' : 'Sign message'}
            </button>
            {authError && <p className="mt-3 text-sm text-down">{authError}</p>}
          </div>
        )}
        {step === 2 && (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void submit();
            }}
          >
            <div>
              <h2 className="font-medium">Create your strategy profile</h2>
              <p className="mt-1 text-sm text-muted">Wallet <span className="num">{shortAddress(sessionWallet!)}</span> verified.</p>
            </div>
            <label className="block">
              <span className="text-sm">Strategy name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required className="mt-1.5 h-10 w-full rounded-lg border border-line bg-surface-2 px-3 text-sm outline-none focus:border-line-strong" />
            </label>
            <label className="block">
              <span className="text-sm">Profile URL</span>
              <span className="mt-1.5 flex h-10 items-center rounded-lg border border-line bg-surface-2 px-3 text-sm focus-within:border-line-strong">
                <span className="text-faint">lens/strategies/</span>
                <input value={effectiveSlug} onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value)); }} className="w-full bg-transparent outline-none" />
              </span>
            </label>
            <fieldset>
              <legend className="text-sm">Trading style</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {STYLES.map(([id, label]) => (
                  <button type="button" key={id} onClick={() => setStyle(id)} aria-pressed={style === id} className={cx('rounded-lg border px-3 py-1.5 text-sm', style === id ? 'border-fg' : 'border-line text-muted hover:text-fg')}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className="text-sm">Description</span>
              <span className="mt-0.5 block text-xs text-faint">What you trade, how you size, how long you hold. Don&apos;t promise returns.</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={5} className="mt-1.5 w-full rounded-lg border border-line bg-surface-2 p-3 text-sm outline-none focus:border-line-strong" />
            </label>
            <div className="rounded-lg border border-line bg-surface-2 p-4 text-xs leading-relaxed text-muted">
              After you create the profile, LENS indexes this wallet&apos;s on-chain history. Performance stays hidden until
              indexing completes. Only identifiable spot swaps count; transfers in and out don&apos;t affect returns.
            </div>
            <div className="rounded-lg border border-brand/30 bg-brand/5 p-4 text-xs leading-relaxed text-muted">
              <span className="font-medium text-fg">You earn {PROFIT_SHARE.creatorBps / 100}% of followers&apos; realized profit.</span>{' '}
              When a follower closes a copied position at a profit above their high-water mark, {PROFIT_SHARE.creatorBps / 100}% of
              that profit is paid to this wallet inside the follower&apos;s own signed transaction ({PROFIT_SHARE.platformBps / 100}% goes to LENS).
              Nothing is charged on losses or on profit that was already charged.
            </div>
            {!configured && <p className="text-sm text-warn">Listing opens once the LENS database is configured.</p>}
            {error && <p className="text-sm text-down">{error}</p>}
            <button type="submit" className={buttonPrimary} disabled={!valid || submitting || !configured}>
              {submitting ? 'Creating…' : 'Create strategy'}
            </button>
          </form>
        )}
        {step === 3 && created && <IndexingProgress slug={created} />}
      </Card>
    </div>
  );
}
