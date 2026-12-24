import { z } from 'zod';
import { hasDatabase } from '@/lib/config';
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession, verifyChallenge } from '@/server/auth/session';
import { buildSiwsMessage, verifySignature } from '@/server/auth/siws';
import { isSameOrigin, json } from '@/server/auth/request';

const Body = z.object({ challenge: z.string().max(4096), signature: z.string().min(64).max(128) });

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  if (!hasDatabase()) return json({ error: 'not_configured', message: 'Sign-in opens once the database is configured.' }, 503);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request' }, 400);

  const c = await verifyChallenge(parsed.data.challenge);
  if (!c) return json({ error: 'challenge_expired' }, 401);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (c.domain !== host) return json({ error: 'domain_mismatch' }, 401);

  const message = buildSiwsMessage({ ...c, chainId: process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'mainnet' });
  if (!verifySignature(message, parsed.data.signature, c.address)) {
    return json({ error: 'bad_signature' }, 401);
  }

  const { getSql, consumeNonce, upsertUserByWallet } = await import('@lens/db');
  const sql = getSql();
  if (!(await consumeNonce(sql, c.nonce, c.address))) return json({ error: 'nonce_used' }, 401);
  const userId = (await upsertUserByWallet(sql, c.address)).id;

  const token = await signSession({ wallet: c.address, userId });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return json({ wallet: c.address }, 200, {
    'set-cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  });
}
