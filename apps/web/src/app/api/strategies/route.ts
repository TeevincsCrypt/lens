import { z } from 'zod';
import { dataMode } from '@/lib/config';
import { getRepository } from '@/server/data';
import { currentSession, isSameOrigin, json } from '@/server/auth/request';

export async function GET() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  return json({ mode: repo.mode, strategies });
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
  const session = await currentSession();
  if (!session) return json({ error: 'sign_in_required' }, 401);
  if (dataMode() !== 'live' || !session.userId) {
    return json({ error: 'demo_mode', message: 'Creating strategies requires a database (live mode).' }, 409);
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request', issues: parsed.error.issues }, 400);

  const { getSql, createStrategy, SlugTakenError, WalletAlreadyListedError } = await import('@lens/db');
  try {
    // v1: a strategy mirrors the wallet that signed in — ownership is proven by that signature.
    const created = await createStrategy(getSql(), {
      creatorId: session.userId,
      walletAddress: session.wallet,
      ...parsed.data,
    });
    return json(created, 201);
  } catch (err) {
    if (err instanceof SlugTakenError) return json({ error: 'slug_taken' }, 409);
    if (err instanceof WalletAlreadyListedError) return json({ error: 'wallet_already_listed' }, 409);
    throw err;
  }
}
