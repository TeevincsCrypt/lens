import { isSameOrigin, json } from '@/server/auth/request';
import { errorResponse, requireUser } from '@/server/api';
import { buildCopyTransaction } from '@/server/copy/build';

export const maxDuration = 30;

/** Build the unsigned copy transaction (swap + any profit-share transfers) for review and signing. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'not_found' }, 404);
  try {
    const { transaction, plan } = await buildCopyTransaction(ctx.sql, id, ctx.wallet);
    const { messageB64: _m, ...summary } = plan;
    return json({ transaction, plan: summary });
  } catch (err) {
    return errorResponse(err);
  }
}
