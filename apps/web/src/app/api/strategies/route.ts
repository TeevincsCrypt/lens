import { z } from 'zod';
import { getRepository } from '@/server/data';
import { isSameOrigin, json } from '@/server/auth/request';
import { requireUser } from '@/server/api';
import { watchWallet } from '@/server/solana/helius';

export async function GET() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  return json({ strategies });
}

const STYLES = ['scalper', 'swing', 'position', 'momentum', 'rotation', 'algorithmic', 'other'] as const;
const Body = z.object({
  name: z.string().trim().min(3).max(60),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/),
  style: z.enum(STYLES),
  description: z.string().trim().max(2000).default(''),
});

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request', issues: parsed.error.issues }, 400);

  const { createStrategy, SlugTakenError, WalletAlreadyListedError } = await import('@lens/db');
  try {
    // v1: a strategy mirrors the wallet that signed in — ownership is proven by that signature.
    const created = await createStrategy(ctx.sql, {
      creatorId: ctx.userId,
      walletAddress: ctx.wallet,
      ...parsed.data,
    });
    // Real-time ingestion is best-effort; the scheduled sync covers it otherwise.
    await watchWallet(ctx.wallet).catch((e) => console.error('helius watch failed', e));
    return json(created, 201);
  } catch (err) {
    if (err instanceof SlugTakenError) return json({ error: 'slug_taken' }, 409);
    if (err instanceof WalletAlreadyListedError) return json({ error: 'wallet_already_listed' }, 409);
    throw err;
  }
}
