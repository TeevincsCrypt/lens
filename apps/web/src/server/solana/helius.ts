import 'server-only';
import { appUrl } from '@/lib/config';

/**
 * Real-time ingestion via a Helius webhook. LENS keeps one webhook pointing at
 * /api/webhooks/helius and adds each listed creator wallet to it. Optional: without
 * HELIUS_API_KEY, new swaps are picked up by the scheduled sync instead.
 */
const API = 'https://api.helius.xyz/v0/webhooks';

interface Webhook {
  webhookID: string;
  webhookURL: string;
  accountAddresses: string[];
  webhookType: string;
  transactionTypes: string[];
  authHeader?: string;
}

export function heliusConfigured(): boolean {
  return Boolean(process.env.HELIUS_API_KEY && process.env.HELIUS_WEBHOOK_SECRET && appUrl());
}

export async function watchWallet(wallet: string): Promise<'added' | 'present' | 'skipped'> {
  if (!heliusConfigured()) return 'skipped';
  const key = process.env.HELIUS_API_KEY!;
  const target = `${appUrl()}/api/webhooks/helius`;
  const list = (await (await fetch(`${API}?api-key=${key}`, { cache: 'no-store' })).json()) as Webhook[];
  const existing = Array.isArray(list) ? list.find((w) => w.webhookURL === target) : undefined;
  if (existing?.accountAddresses.includes(wallet)) return 'present';
  const body = {
    webhookURL: target,
    transactionTypes: ['ANY'],
    accountAddresses: [...new Set([...(existing?.accountAddresses ?? []), wallet])],
    webhookType: 'raw',
    authHeader: process.env.HELIUS_WEBHOOK_SECRET,
    txnStatus: 'success',
  };
  const res = await fetch(existing ? `${API}/${existing.webhookID}?api-key=${key}` : `${API}?api-key=${key}`, {
    method: existing ? 'PUT' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`helius webhook ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return 'added';
}
