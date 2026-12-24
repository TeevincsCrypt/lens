import { json } from '@/server/auth/request';
import { currentPrices } from '@/server/market';

/** Current USD prices for up to 20 mints (Jupiter Price v3). Missing prices are omitted, never estimated. */
export async function GET(req: Request) {
  const mints = (new URL(req.url).searchParams.get('mints') ?? '').split(',').filter((m) => /^(SOL|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(m)).slice(0, 20);
  const prices = await currentPrices(mints);
  return json({ prices: Object.fromEntries(prices), at: Date.now() });
}
