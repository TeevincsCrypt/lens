import bs58 from 'bs58';
import nacl from 'tweetnacl';

/**
 * Sign-In With Solana message (CAIP-122 / SIWS-style). The message is human-readable
 * and states that signing does not create a transaction. Signing a message can never
 * move funds.
 */
export interface SiwsFields {
  domain: string;
  address: string;
  uri: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  chainId: string;
}

export const SIWS_STATEMENT =
  'Sign in to LENS. This signature proves you own this wallet. It does not create a transaction, cost fees, or grant any trading permission.';

export function buildSiwsMessage(f: SiwsFields): string {
  return [
    `${f.domain} wants you to sign in with your Solana account:`,
    f.address,
    '',
    SIWS_STATEMENT,
    '',
    `URI: ${f.uri}`,
    'Version: 1',
    `Chain ID: ${f.chainId}`,
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt}`,
    `Expiration Time: ${f.expirationTime}`,
  ].join('\n');
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    return bs58.decode(address).length === 32;
  } catch {
    return false;
  }
}

/** Verifies an ed25519 signature (base58) by `address` over `message`. */
export function verifySignature(message: string, signatureB58: string, address: string): boolean {
  try {
    const pk = bs58.decode(address);
    const sig = bs58.decode(signatureB58);
    if (pk.length !== 32 || sig.length !== 64) return false;
    return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, pk);
  } catch {
    return false;
  }
}

export function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bs58.encode(bytes);
}
