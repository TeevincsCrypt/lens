import { describe, expect, it } from 'vitest';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { buildSiwsMessage, isValidSolanaAddress, verifySignature } from '@/server/auth/siws';
import { signChallenge, signSession, verifyChallenge, verifySession } from '@/server/auth/session';

const kp = nacl.sign.keyPair();
const address = bs58.encode(kp.publicKey);
const fields = {
  domain: 'lens.example',
  address,
  uri: 'https://lens.example',
  nonce: 'abc123',
  issuedAt: '2026-12-19T00:00:00.000Z',
  expirationTime: '2026-12-19T00:05:00.000Z',
  chainId: 'mainnet',
};

describe('SIWS', () => {
  it('verifies a genuine signature and rejects tampering', () => {
    const msg = buildSiwsMessage(fields);
    const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(msg), kp.secretKey));
    expect(verifySignature(msg, sig, address)).toBe(true);
    expect(verifySignature(msg.replace('abc123', 'abc124'), sig, address)).toBe(false);
    const other = bs58.encode(nacl.sign.keyPair().publicKey);
    expect(verifySignature(msg, sig, other)).toBe(false);
    expect(verifySignature(msg, 'not-base58-!!', address)).toBe(false);
  });

  it('states that signing creates no transaction', () => {
    expect(buildSiwsMessage(fields)).toMatch(/does not create a transaction/);
  });

  it('validates addresses', () => {
    expect(isValidSolanaAddress(address)).toBe(true);
    expect(isValidSolanaAddress('Demo123')).toBe(false);
  });
});

describe('session tokens', () => {
  it('round-trips sessions and refuses challenge tokens as sessions', async () => {
    const s = await signSession({ wallet: address, userId: null });
    expect(await verifySession(s)).toEqual({ wallet: address, userId: null });
    const c = await signChallenge({ address, nonce: 'n', issuedAt: 'a', expirationTime: 'b', domain: 'd', uri: 'u' });
    expect(await verifySession(c)).toBeNull();
    expect(await verifyChallenge(s)).toBeNull();
    expect((await verifyChallenge(c))?.nonce).toBe('n');
    expect(await verifySession(s.slice(0, -2) + 'xx')).toBeNull();
  });
});
