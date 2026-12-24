# Roadmap & Milestone Status

Legend: ✅ done and tested · 🟡 partial / prototype · ⬜ not started

## M1 — Foundation — ✅

Docs, monorepo, schema and migrations, `@lens/core` domain engine, wallet
connection, Sign-In With Solana, landing, marketplace, strategy profile,
creator onboarding. Demo data has been **removed**: every view reads real
indexed data or shows an empty state.

## M2 — Data & verification — ✅ (pending mainnet validation)

| Item | Status | Notes |
|---|---|---|
| Backfill via `getSignaturesForAddress` + `getTransaction` | ✅ | Time-boxed, resumable chunks; lease lock; caps 3,000 txs / 365 days (`server/indexer/run.ts`) |
| Live ingestion | ✅ | Helius raw webhook (payload only a hint, re-fetched from RPC), dashboard-driven sync, daily cron |
| Classifier → `indexed_transactions` / `swaps` | ✅ | Idempotent per (signature, wallet) |
| Pricing | ✅ | Stable leg exact; SOL leg via Pyth 1-minute candles; unpriced otherwise (counted, not estimated) |
| Analytics → metrics, equity, positions, verification label | ✅ | `server/indexer/analytics.ts` |
| Token metadata and support flags | ✅ | Jupiter Tokens API: liquidity ≥ $10k and no freeze authority |
| Validation against real mainnet wallets | ⬜ | Code paths tested with a fake chain; run against mainnet before inviting users |

## M3 — Copy execution, assisted mode — ✅ (unaudited)

| Item | Status | Notes |
|---|---|---|
| Follows + risk settings API, pause / resume / stop | ✅ | `POST /api/follows`, `PATCH /api/follows/[id]` |
| Signal fan-out with sizing and risk rules | ✅ | Follower balances read on-chain; skips carry reasons |
| Jupiter quote + swap instructions, simulate, unsigned v0 tx | ✅ | Price-impact cap = follower slippage limit |
| Profit share 0.7% creator / 0.3% LENS above HWM | ✅ | See `BUSINESS.md` |
| Signed-tx verification, broadcast, confirm, booking, fee ledger | ✅ | Integration test: `apps/web/test/pipeline.test.ts` |
| Dashboard: pending copies (Review & sign), activity, positions, creator earnings | ✅ | |
| Anchor program / automated mode | ⬜ | Only after an external audit |

Known limitations:
* Copies need a signature within 5 minutes; without `HELIUS_API_KEY`, new swaps are only
  detected while a follower has the dashboard open or at the daily cron.
* Token→token creator swaps are not copied (only buys/sells against SOL, USDC, USDT).
* Wallets that add their own non-compute-budget instructions before signing (e.g. transaction
  guards) are refused as a plan mismatch.
* The drawdown auto-pause uses realized copy losses as a share of allocation.
* No rate limiting on API routes yet (add Vercel firewall rules before a public launch).
* CSP uses `'unsafe-inline'` for scripts; move to nonce-based CSP.

## M4 — Private beta (Weeks 7–8)

Risk controls live, pause/stop/revoke, notifications, monitoring/alerting, failure handling, security testing, capped beta (assisted mode).

## M5 — LENS RISK & EXIT (Weeks 9–10)

Advanced risk, take-profit / stop / trailing / gradual exits as a new signal source into the same executor.

## M6 — LENS INTENT & public release (Weeks 11–12)

Scheduled/conditional spot orders, docs, creator onboarding, fee disclosures, support workflow, **external audit**, staged launch. Automated mode on mainnet only after audit.

## Explicitly not planned

Perps, margin, leverage, lending, prediction markets, cross-chain, proprietary DEX, pooled vaults, a LENS token.
