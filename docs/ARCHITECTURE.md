# LENS — System Architecture

> Discover strategies. Follow traders. Stay in control.

This document is the source of truth for how LENS is structured. It is written
to be honest about what runs where: **a Solana program cannot watch wallets**,
so detection, sizing, quoting and simulation run off-chain. The on-chain
program exists to make the follower's permissions *enforceable* — it is the
thing that guarantees an executor can only swap inside limits the follower set,
and can never move funds anywhere except back to the follower.

---

## 1. Scope (v1)

| In scope | Out of scope (do not build) |
|---|---|
| Solana **spot** token swaps via existing liquidity (Jupiter routing) | Perps, futures, margin, leverage |
| Strategy discovery, profiles, verification labels | Lending / borrowing |
| Follow, allocate, per-follower risk limits | Prediction markets, cross-chain |
| Off-chain detection + sizing + simulated execution | Proprietary DEX / AMM |
| Per-follower, segregated, follower-withdrawable copy accounts | Pooled funds / vaults (LENS VAULTS is a separate future design) |
| Pause / resume / stop / revoke | A LENS token |

---

## 2. System overview

```
                         ┌───────────────────────────────────────────┐
                         │               apps/web (Next.js)          │
   Browser + wallet ───▶ │  Landing · Marketplace · Profiles ·       │
   (Wallet Standard)     │  Dashboard · Creator onboarding · Follow  │
                         │  Route handlers: SIWS auth, read APIs     │
                         └───────────────┬───────────────────────────┘
                                         │ SQL (read-mostly)
                                         ▼
 ┌──────────────┐  webhooks / gRPC   ┌──────────────────────┐      ┌───────────────────┐
 │ RPC/indexing │ ─────────────────▶ │ services/indexer     │ ───▶ │   PostgreSQL       │
 │ provider     │ ◀── backfill ───── │ ingest → classify →  │      │ (Supabase-        │
 │ (Helius /    │    getSignatures   │ price → analytics    │      │  compatible)      │
 │  Triton)     │    getTransaction  └─────────┬────────────┘      │                   │
 └──────▲───────┘                              │ copy_signals      │  jobs (SKIP LOCKED)│
        │                                      ▼                   │                   │
        │                            ┌──────────────────────┐      │                   │
        │  simulate / send           │ services/executor    │ ◀──▶ │                   │
        └─────────────────────────── │ fan-out → size →     │      └───────────────────┘
                                     │ risk → quote (Jupiter)│
                                     │ → simulate → submit  │
                                     └─────────┬────────────┘
                                               │ execute_swap (executor key)
                                               ▼
                                     ┌──────────────────────┐
                                     │ programs/lens (Anchor)│  enforces limits,
                                     │ Config · Strategy ·   │  allow-listed CPI,
                                     │ CopyAccount           │  follower-only withdraw
                                     └──────────────────────┘
```

### Components

| Component | Runtime | Responsibility | Milestone |
|---|---|---|---|
| `packages/core` | Pure TypeScript, no I/O | Domain types, swap classification from balance deltas, FIFO PnL engine, performance metrics (TWR, drawdown, win rate, hold time), risk indicator, consistency score, trade sizing, pre-trade risk checks. Shared by web, indexer and executor so every number is computed by one tested implementation. | M1 |
| `packages/db` | SQL + TS | Versioned SQL migrations, migration runner, typed query helpers. | M1 |
| `apps/web` | Next.js (App Router) on Vercel | UI, Sign-In-With-Solana, read APIs. **Holds no trading keys.** | M1 |
| `services/indexer` | Node worker on Railway | Subscribes to opted-in creator wallets, backfills history, classifies swaps, prices them, recomputes analytics, emits copy signals. | M2 |
| `services/executor` | Node worker on Railway, isolated | Consumes signals, sizes per follower, enforces risk, quotes, simulates, submits. Only service with an executor key (in KMS/HSM, never in env files in production). | M3 |
| `programs/lens` | Anchor program | Strategy registry, copy accounts, enforceable limits, executor permissions, fee accounting. | M3 (devnet), audited before mainnet |

### Why these choices

* **Next.js + Vercel** — as requested; App Router server components let the
  marketplace render from the DB with no client-side waterfalls.
* **PostgreSQL** (Supabase-compatible, plain SQL migrations) — trading data is
  relational and needs transactions and unique constraints for idempotency.
  We use plain SQL rather than an ORM so the schema is portable to Supabase,
  Neon, Railway Postgres or RDS without lock-in.
* **Postgres as the job queue (MVP)** — instead of adding Redis/BullMQ, the
  indexer→executor hand-off uses `copy_signals` / `copy_executions` rows
  claimed with `FOR UPDATE SKIP LOCKED`. One fewer moving part, and the queue
  is transactionally consistent with the data it describes (a signal can't be
  "enqueued" without its swap existing). Revisit if throughput exceeds a few
  hundred executions/second.
* **Balance-delta swap classification** — instead of decoding every DEX's
  instruction layout, LENS derives what the wallet actually gave and received
  from `preTokenBalances/postTokenBalances` + lamport deltas. It is
  venue-agnostic and robust to new routes. Program IDs are used only to *tag*
  the venue and to require that a known swap program was invoked.
* **Jupiter** for quoting/routing — best aggregated Solana spot liquidity; we
  do not build a DEX.
* **Wallet Standard** via `@solana/wallet-adapter-react` with an empty adapter
  list: every Wallet-Standard wallet (Phantom, Solflare, Backpack, …) is
  auto-discovered, no per-wallet adapters to maintain.

---

## 3. Monorepo layout

```
lens/
├── apps/web/                 Next.js app (UI + route handlers)
├── packages/core/            Pure domain logic + unit tests (vitest)
├── packages/db/              SQL migrations, runner, query helpers
├── services/indexer/         (M2) ingestion + analytics worker
├── services/executor/        (M3) copy execution worker
├── programs/lens/            (M3) Anchor program
└── docs/                     This documentation
```

pnpm workspaces; TypeScript project references are not used — each package
type-checks independently to keep tooling simple.

---

## 4. Data modes: demo vs live

LENS never shows fabricated performance as real.

* `LENS_DATA_MODE=demo` (default when no `DATABASE_URL`): the web app reads a
  **synthetic** dataset. The synthetic traders' swap histories are generated
  deterministically and then pushed through the *real* `@lens/core` analytics
  pipeline, so the UI exercises production code paths. Every page shows a
  persistent "Demo data" banner and every demo strategy carries a `DEMO`
  badge. Demo wallets are not real addresses.
* `LENS_DATA_MODE=live`: reads Postgres. Only opted-in creators appear. Metrics
  carry verification and data-completeness labels (see `METRICS.md`).

The repository interface (`apps/web/src/server/data`) is identical in both
modes, so moving a page from demo to live is a config change, not a rewrite.

---

## 5. Authentication

Sign-In With Solana (SIWS-style message):

1. Client requests a nonce (`POST /api/auth/nonce`) — server stores it with a
   5-minute expiry.
2. Wallet signs a human-readable message containing domain, address, nonce,
   issued-at and expiry. **Signing a message cannot move funds**, and we never
   ask for a transaction signature to log in.
3. Server verifies the ed25519 signature, marks the nonce used (single use),
   and sets an `HttpOnly; Secure; SameSite=Lax` session cookie (HS256 JWT,
   `SESSION_SECRET`, 7-day expiry).

LENS never requests, receives, or stores seed phrases or private keys.

---

## 6. Copy execution model (summary)

Full design: [`EXECUTION.md`](./EXECUTION.md). Two modes, shipped in order:

1. **Assisted mode** (private beta first): LENS detects the creator's trade,
   sizes it for the follower, quotes and simulates it, and presents a
   ready-to-sign transaction. The follower's wallet signs. Zero delegated
   authority; safe to run before the program is audited.
2. **Automated mode**: the follower opens a **Copy Account** — a PDA owned by
   the LENS program, one per (follower, strategy), never pooled. The follower
   deposits the allocation, sets limits, and authorises an executor. The
   executor may call exactly one privileged instruction, `execute_swap`, which
   the program constrains:
   * only allow-listed swap programs may be CPI'd (Jupiter);
   * input amount ≤ per-trade cap, rolling daily volume ≤ daily cap;
   * both source and destination token accounts must be owned by the Copy
     Account PDA (funds cannot leave to a third party);
   * output must be ≥ the follower-signed slippage floor computed by the
     executor's quote (see residual-trust note in `SECURITY.md`);
   * mint must pass the follower's allow/deny list;
   * paused/revoked accounts reject execution.
   The follower can `withdraw`, `pause`, `set_limits` or `close` (revoke +
   drain) at any time; **withdrawals are never blocked**, including when the
   protocol is paused.

---

## 7. Module expansion path

The domain is split so later modules plug in without rewrites:

| Module | Plugs in at |
|---|---|
| LENS RISK | `core/risk` (pre-trade checks are a list of pure rule functions); `risk_settings` table is a superset; program limits struct is versioned. |
| LENS EXIT | New signal *source* (`signal_source = 'exit_rule'`) feeding the same executor pipeline; exit rules table keyed by follower position. |
| LENS INTENT | Another signal source (`'intent'`) with schedule/condition evaluator; same sizing → risk → quote → simulate → submit path. |
| LENS REPUTATION | `core/scoring` is versioned (`score_version`); metrics snapshots store inputs so scores are recomputable. |
| LENS NETWORK | Read APIs are already repository-backed; a public API is a thin authenticated layer over the same repositories, plus webhooks off `copy_executions`. |
| LENS VAULTS | Explicitly **not** built. Requires separate custody, security and regulatory design. |

The executor is therefore generic: *signal in → per-follower order out*. Copy
trading is the first signal source, not a special case.

---

## 8. Environments & deployment

| Piece | Host | Notes |
|---|---|---|
| Web | Vercel | `DATABASE_URL` (pooled), `SESSION_SECRET`, `NEXT_PUBLIC_SOLANA_RPC_URL` (public, rate-limited key only) |
| DB | Supabase / Railway Postgres | Run `pnpm db:migrate` on deploy |
| Indexer | Railway | Private RPC key, webhook secret |
| Executor | Railway (separate service, separate secrets) | Executor key via KMS; no inbound HTTP |
| Program | localnet → devnet | Mainnet only after external audit |

See `.env.example` for every variable and where to obtain it.
