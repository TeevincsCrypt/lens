import { z } from 'zod';
import { isSameOrigin, json } from '@/server/auth/request';
import { errorResponse, requireUser } from '@/server/api';
import { submitSignedCopy } from '@/server/copy/submit';

export const maxDuration = 60;
const Body = z.object({ transaction: z.string().min(100).max(4000) });

/** Broadcast the follower-signed transaction after checking it is exactly the prepared plan. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request' }, 400);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'not_found' }, 404);
  try {
    return json(await submitSignedCopy(ctx.sql, id, ctx.wallet, parsed.data.transaction));
  } catch (err) {
    return errorResponse(err);
  }
}
