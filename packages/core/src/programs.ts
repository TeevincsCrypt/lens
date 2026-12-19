/**
 * Known swap programs (classifier v1).
 *
 * A balance-delta "swap" only counts if at least one of these programs was invoked
 * (top-level or inner instruction). Program IDs must be re-verified against each
 * venue's official documentation before mainnet launch; adding a venue requires a
 * classifier version bump so historical data can be re-derived consistently.
 */
export const CLASSIFIER_VERSION = 1;

export const SWAP_PROGRAMS: Readonly<Record<string, string>> = {
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'jupiter',
  JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB: 'jupiter',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'raydium',
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'raydium',
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: 'raydium',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'orca',
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'meteora',
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: 'meteora',
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: 'meteora',
  PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY: 'phoenix',
  '2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c': 'lifinity',
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': 'pumpfun',
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: 'pumpswap',
  opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb: 'openbook',
};

/** Aggregators win venue attribution when present (the route's entry point). */
const AGGREGATORS = new Set(['jupiter']);

export function venueFor(programIds: Iterable<string>): string | null {
  let first: string | null = null;
  for (const id of programIds) {
    const venue = SWAP_PROGRAMS[id];
    if (!venue) continue;
    if (AGGREGATORS.has(venue)) return venue;
    first ??= venue;
  }
  return first;
}
