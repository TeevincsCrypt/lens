import { z } from 'zod';
import { isSameOrigin, json } from '@/server/auth/request';
import { errorResponse, requireUser } from '@/server/api';

const Body = z.object({ action: z.enum(['pause', 'resume', 'stop']) });

/** Pause, resume or stop a follow. Stopping never sells positions. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request' }, 400);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'not_found' }, 404);
  const { sql, userId } = ctx;
  try {
    const a = parsed.data.action;
    const rows =
      a === 'pause'
        ? await sql`update follows set status = 'paused', paused_at = now(), pause_reason = 'paused_by_user'
                    where id = ${id} and follower_id = ${userId} and status = 'active' returning id`
        : a === 'resume'
          ? await sql`update follows set status = 'active', paused_at = null, pause_reason = null
                      where id = ${id} and follower_id = ${userId} and status = 'paused' returning id`
          : await sql`update follows set status = 'stopped', stopped_at = now()
                      where id = ${id} and follower_id = ${userId} and status <> 'stopped' returning id`;
    if (rows.length === 0) return json({ error: 'not_applicable' }, 409);
    if (a !== 'resume') {
      await sql`update copy_executions set status = 'expired', error_code = ${'follow_' + a}, updated_at = now()
                where follow_id = ${id} and status = 'awaiting_signature'`;
    }
    await sql`insert into audit_log (actor_id, action, entity, entity_id) values (${userId}, ${'follow.' + a}, 'follow', ${id})`;
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
