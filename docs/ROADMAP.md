# Roadmap & Milestone Status

Legend: ✅ done and tested · 🟡 partial / prototype · ⬜ not started

## M1 — Foundation (Weeks 1–2) — **current**

| Item | Status | Notes |
|---|---|---|
| Architecture, schema, indexing, execution, security docs | ✅ | `docs/` |
| Monorepo (pnpm): `apps/web`, `packages/core`, `packages/db` | ✅ | |
| PostgreSQL schema + migration runner | ✅ | Integration-tested on Postgres 16 (idempotency, uniqueness, checks) |
| Domain engine `@lens/core` | ✅ | Classifier, FIFO PnL, TWR, drawdown, sizing, risk rules, scoring, verification — 48 unit tests |
| Wallet connection (Wallet Standard) | ✅ | Auto-discovers installed wallets; custom modal |
| Sign-In With Solana + sessions | ✅ | Unit + end-to-end tests (live mode with Postgres: replay rejected, cross-origin rejected) |
| Landing page | ✅ | |
| Strategy marketplace | ✅ | Search, filters, tabs: consistent / trending / new / top return |
| Strategy profile | ✅ | KPIs, equity chart (hover, keyboard, table view), trades, exposure, positions, data quality |
| Creator onboarding | ✅ | Connect → sign → create (live mode persists; demo mode refuses honestly) |
| Follow flow | 🟡 | Allocation, limits, permissions, review with live sizing preview from the real engine. **Confirm disabled** until execution exists. |
| Dashboard foundation | 🟡 | All five sections. Demo mode: simulated follower via real sizing engine. Live mode: shows follows; positions/activity empty until M3. Pause/stop buttons disabled. |
| Demo data | ✅ | Synthetic, deterministic, labelled on every page and card |

Known limitations of M1:
* Live-mode marketplace shows only strategies created through `/create`; their metrics stay hidden ("Indexing") until the M2 indexer runs.
* Live position mark-to-market and token symbols depend on M2 (`tokens`, `price_points`).
* CSP uses `'unsafe-inline'` for scripts (Next.js bootstrap + wallet extensions); move to nonce-based CSP.
* No rate limiting on auth routes yet (add at the edge / Vercel firewall before public launch).
* Swap program IDs in `core/src/programs.ts` must be re-verified against official sources before mainnet indexing.

## M2 — Data & verification (Weeks 3–4)

| Item | Status |
|---|---|
| `services/indexer`: backfill via `getSignaturesForAddress` + `getTransaction` | ⬜ |
| Live ingestion (Helius webhook or Yellowstone gRPC) + reconcile loop | ⬜ |
| Wire `classifyTransaction` → `indexed_transactions` / `swaps` | ⬜ (classifier ✅) |
| Pricing (stable legs, SOL/USD history, token prices) | ⬜ |
| Analytics recompute → `strategy_metrics`, equity points, positions | ⬜ (engine ✅) |
| Verification label transitions (indexing → verified/partial) | ⬜ (rules ✅) |
| Classifier validation against a corpus of real mainnet transactions | ⬜ — needs RPC access |

## M3 — Copy execution (Weeks 5–6)

| Item | Status |
|---|---|
| Follow persistence (`follows`, `risk_settings`) + API | ⬜ (schema ✅) |
| `services/executor`: fan-out, claim (SKIP LOCKED), sizing, risk, Jupiter quote, simulate | ⬜ (sizing/risk ✅) |
| Assisted mode: unsigned tx delivery + follower signing | ⬜ |
| Anchor program (localnet/devnet) per `docs/PROGRAM.md` | ⬜ |
| Execution history & follower positions | ⬜ (schema ✅) |

## M4 — Private beta (Weeks 7–8)

Risk controls live, pause/stop/revoke, notifications, monitoring/alerting, failure handling, security testing, capped beta (assisted mode).

## M5 — LENS RISK & EXIT (Weeks 9–10)

Advanced risk, take-profit / stop / trailing / gradual exits as a new signal source into the same executor.

## M6 — LENS INTENT & public release (Weeks 11–12)

Scheduled/conditional spot orders, docs, creator onboarding, fee disclosures, support workflow, **external audit**, staged launch. Automated mode on mainnet only after audit.

## Explicitly not planned

Perps, margin, leverage, lending, prediction markets, cross-chain, proprietary DEX, pooled vaults, a LENS token.
