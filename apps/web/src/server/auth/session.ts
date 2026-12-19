import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'lens_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 3600;
export const CHALLENGE_TTL_SECONDS = 5 * 60;

let devSecret: Uint8Array | null = null;

function secret(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return new TextEncoder().encode(s);
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set (≥ 32 chars) in production');
  }
  // Development only: ephemeral secret — sessions reset on restart.
  if (!devSecret) {
    devSecret = new Uint8Array(32);
    crypto.getRandomValues(devSecret);
  }
  return devSecret;
}

export interface Session {
  wallet: string;
  userId: string | null;
}

export async function signSession(s: Session): Promise<string> {
  return new SignJWT({ uid: s.userId, typ: 'session' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(s.wallet)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret());
}

export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (payload.typ !== 'session' || typeof payload.sub !== 'string') return null;
    return { wallet: payload.sub, userId: typeof payload.uid === 'string' ? payload.uid : null };
  } catch {
    return null;
  }
}

/**
 * Stateless, HMAC-signed sign-in challenge. In live mode the nonce is additionally
 * stored and consumed in Postgres (single use). In demo mode there is no database, so
 * replay protection is limited to the 5-minute expiry — acceptable because demo
 * sessions guard nothing.
 */
export interface Challenge {
  address: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  domain: string;
  uri: string;
}

export async function signChallenge(c: Challenge): Promise<string> {
  return new SignJWT({ ...c, typ: 'siws' })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(`${CHALLENGE_TTL_SECONDS}s`)
    .sign(secret());
}

export async function verifyChallenge(token: string): Promise<Challenge | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (payload.typ !== 'siws') return null;
    const { address, nonce, issuedAt, expirationTime, domain, uri } = payload as Record<string, unknown>;
    if ([address, nonce, issuedAt, expirationTime, domain, uri].some((v) => typeof v !== 'string')) return null;
    return { address, nonce, issuedAt, expirationTime, domain, uri } as Challenge;
  } catch {
    return null;
  }
}
