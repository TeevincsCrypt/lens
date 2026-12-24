import { z } from 'zod';
import { hasDatabase } from '@/lib/config';
import { CHALLENGE_TTL_SECONDS, signChallenge } from '@/server/auth/session';
import { buildSiwsMessage, isValidSolanaAddress, randomNonce } from '@/server/auth/siws';
import { isSameOrigin, json } from '@/server/auth/request';

const Body = z.object({ address: z.string().min(32).max(44) });

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  if (!hasDatabase()) return json({ error: 'not_configured', message: 'Sign-in opens once the database is configured.' }, 503);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isValidSolanaAddress(parsed.data.address)) {
    return json({ error: 'invalid_address' }, 400);
  }
  const url = new URL(req.url);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host;
  const proto = req.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  const now = new Date();
  const challenge = {
    address: parsed.data.address,
    nonce: randomNonce(),
    issuedAt: now.toISOString(),
    expirationTime: new Date(now.getTime() + CHALLENGE_TTL_SECONDS * 1000).toISOString(),
    domain: host,
    uri: `${proto}://${host}`,
  };

  const { getSql, createNonce } = await import('@lens/db');
  await createNonce(getSql(), challenge.nonce, challenge.address, CHALLENGE_TTL_SECONDS);

  const message = buildSiwsMessage({ ...challenge, chainId: process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'mainnet' });
  return json({ message, challenge: await signChallenge(challenge) });
}
