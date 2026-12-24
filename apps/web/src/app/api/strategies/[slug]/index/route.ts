import { isSameOrigin, json } from '@/server/auth/request';
import { errorResponse, requireUser } from '@/server/api';
import { indexStrategy } from '@/server/indexer/run';
import { watchWallet } from '@/server/solana/helius';

export const maxDuration = 60;

/** Creator-driven indexing: each call advances the backfill by one time-boxed chunk. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const { slug } = await params;
  const [s] = await ctx.sql<{ id: string; wallet_address: string; creator_id: string }[]>`
    select id, wallet_address, creator_id from strategies where slug = ${slug} and status = 'active'`;
  if (!s || s.creator_id !== ctx.userId) return json({ error: 'not_found' }, 404);
  try {
    const progress = await indexStrategy(ctx.sql, s.id, 35_000);
    let live: string = 'scheduled';
    if (progress?.complete) live = await watchWallet(s.wallet_address).catch(() => 'scheduled');
    const [st] = await ctx.sql<{ verification: string }[]>`select verification from strategies where id = ${s.id}`;
    return json({ ...progress, verification: st?.verification, live });
  } catch (err) {
    return errorResponse(err);
  }
}
