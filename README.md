# LENS

**Every trade, in plain sight.**

LENS is a social trading protocol on Solana. Traders with real on-chain histories publish
strategies. Followers review the full record and mirror eligible **spot** trades from their
own wallet, with their own sizing and their own risk limits.

[Website](https://lenstrade.vercel.app) · [Whitepaper](https://lenstrade.vercel.app/whitepaper) · [Methodology](https://lenstrade.vercel.app/methodology) · [Roadmap](docs/ROADMAP.md)

> **Status: pre-launch, not audited.** Assisted copy trading works end to end: creator
> wallets are indexed from the chain, records are verified, copies are sized to each
> follower's limits, and followers sign their own Jupiter swaps. The copy and fee logic runs
> off-chain and has **not been audited**. It has not yet been validated against real mainnet
> wallets at scale. There is no demo data: every page shows real data or an empty state.

---

## Contents

- [What LENS does](#what-lens-does)
- [How a copy trade works](#how-a-copy-trade-works)
- [Principles](#principles)
- [Repository layout](#repository-layout)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Tests](#tests)
- [Deployment](#deployment)
- [Documentation](#documentation)

---

## What LENS does

| Feature | What it does |
|---|---|
| **Verified records** | Indexes a creator's wallet from Solana and computes PnL, return, drawdown, win rate, hold time and concentration. Incomplete data is labelled, never hidden. |
| **Marketplace** | Ranks strategies by a consistency score, never by total profit alone. Every strategy has a risk label. |
| **Mirror** | Copies a creator's spot trades into the follower's wallet, sized to their allocation and checked against their limits. |
| **LENS Risk** | Caps trade size, daily loss, allocation, per-token exposure, slippage, liquidity and drawdown. **Pause trading**, **Stop all** and **Resume** controls sit on every dashboard page. Lists and revokes token approvals other apps hold. |
| **LENS Exit** | Take profit, stop loss, trailing stop, laddered take profit and gradual exits. Works on mirrored positions, intent buys or the user's own holdings. |
| **LENS Intent** | Buys or sells when a price is reached, at a set time, or on a daily, weekly or monthly schedule. Optional price and liquidity conditions. |
| **Creator earnings** | Creators see their followers, how those followers are doing, and how followers and earnings change over time. |
| **Admin dashboard** | A private `/admin` page for the wallets in `ADMIN_WALLETS`: users, strategies, volume, revenue and execution health. |

### Fees

When a follower sells a copied position at a profit, the profit share is paid inside the
same transaction they sign:

- **0.7%** of realized profit goes to the creator.
- **0.3%** of realized profit goes to LENS.

Nothing is charged on losses. A **high-water mark** per follow means past losses must be
recovered before anything is charged again, and the same profit is never charged twice.
Details: [`docs/BUSINESS.md`](docs/BUSINESS.md).

### Execution is assisted

Every trade waits for the user's signature in their own wallet. A copy, triggered exit or
intent prepares one swap, which expires after 5 minutes if it isn't signed. Nothing runs
unattended. Automated execution is not built, and will only ship with a scoped, revocable
permission and after an external audit.

---

## How a copy trade works

1. **Listing.** A creator signs in with their wallet and lists it. LENS backfills up to
   3,000 transactions or 365 days. It classifies each one and prices swaps at trade time,
   using the stablecoin leg or SOL via Pyth. Then it computes the metrics. Performance stays
   hidden until indexing finishes.
2. **Detection.** New creator swaps arrive through a Helius webhook, the dashboard poll or
   the daily cron. Each signature is re-fetched from LENS's own RPC before it is recorded.
3. **Sizing.** Each active follow gets a copy sized by the `@lens/core` rules and the
   follower's on-chain balances. If it can't run, it's recorded as a skip with the reason.
4. **Review & sign.** LENS gets a Jupiter quote within the follower's slippage limit and
   adds the profit-share transfers for profitable sells. It simulates the swap and returns
   an unsigned v0 transaction.
5. **Settlement.** The signed transaction is accepted only if it matches the prepared plan
   (compute-budget changes excepted). It is then broadcast, confirmed and booked: position,
   realized PnL, high-water mark and fee ledger.

---

## Principles

- LENS never asks for seed phrases or private keys.
- Funds stay in the user's wallet. No vaults and no pooled funds.
- Solana spot tokens only. No leverage, perps, margin, lending or prediction markets.
- Performance comes from on-chain data only. Nothing is estimated or invented.
- Off-chain components are described as off-chain.
- There is no LENS token.

---

## Repository layout

```
apps/web         Next.js app: marketplace, strategy pages, follow flow, dashboard,
                 creator tools, admin, whitepaper, Sign-In With Solana, API routes
packages/core    Pure TypeScript domain engine: swap classification, FIFO PnL,
                 time-weighted return, sizing, risk rules, exits, intents, scoring
packages/db      PostgreSQL schema (SQL migrations), migration runner, query helpers
docs             Architecture, indexing, execution, metrics, security, business model
brand            Logo files and social assets
```

**Stack:** pnpm workspaces · Next.js 16 (App Router) · React 19 · Tailwind CSS v4 ·
PostgreSQL (Supabase in production) · Solana web3.js and Wallet Adapter · Jupiter · Pyth ·
Helius · Vitest.

---

## Run it locally

**Requirements:** Node.js 20.18 or newer, pnpm 10, and a PostgreSQL database.

```bash
pnpm install
cp .env.example apps/web/.env.local   # then fill in the required variables below
pnpm db:migrate                        # reads DATABASE_URL_DIRECT, or DATABASE_URL
pnpm dev                               # http://localhost:3000
```

Without a `DATABASE_URL`, the app still runs, and every page shows a "not configured"
empty state.

---

## Environment variables

All variables are documented in [`.env.example`](.env.example), including where to get each
value. Only variables starting with `NEXT_PUBLIC_` reach the browser. Never commit real values.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection. On Supabase, use the transaction pooler (port 6543). |
| `DATABASE_URL_DIRECT` | For migrations | Session connection (port 5432) used to run migrations. |
| `SESSION_SECRET` | Yes | Signs session cookies and sign-in challenges. At least 32 characters. |
| `LENS_TREASURY_WALLET` | Yes | Public address that receives the 0.3% LENS share. Following is disabled until it is set. |
| `SOLANA_RPC_URL` | Yes | Private server-side RPC for indexing and building transactions. |
| `CRON_SECRET` | Yes | Protects `/api/cron/sync` and `/api/cron/monitor`. |
| `ADMIN_WALLETS` | No | Comma-separated wallet addresses allowed into `/admin`. Leave empty to disable it. |
| `HELIUS_API_KEY` | Recommended | Registers creator wallets on a webhook so new swaps arrive in seconds. |
| `HELIUS_WEBHOOK_SECRET` | With Helius | Shared secret that authenticates webhook calls. |
| `JUPITER_API_URL`, `JUPITER_API_KEY` | No | Jupiter paid tier. The free tier needs neither. |
| `DATABASE_POOL_MAX` | No | Database connections per server instance. Keep it low on serverless. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | No | RPC used by the browser wallet. Visible to users. |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | No | `mainnet` or `devnet`, written into the sign-in message. |

---

## Tests

```bash
pnpm test                                   # unit tests (database tests are skipped)
TEST_DATABASE_URL=postgres://… pnpm test    # adds Postgres integration tests: copy pipeline,
                                            # fees, risk, exits, intents, admin
pnpm typecheck
pnpm build
BASE=http://localhost:3000 node apps/web/test/e2e-auth.mjs   # sign-in, listing and follow guards, against a running server
```

Integration tests run against a fake chain (`apps/web/test/fake-chain.ts`). They never touch
mainnet.

---

## Deployment

### Web: Vercel

- Set the project's root directory to `apps/web`.
- Add the environment variables from [`.env.example`](.env.example).
- Each build runs pending database migrations first, then `next build`. Migrations are
  skipped when no database is configured, for example on previews.
- `apps/web/vercel.json` schedules the daily sync (`/api/cron/sync`).

### Database: Supabase

- Use the **transaction pooler** string (port 6543) as `DATABASE_URL`.
- Use the **session pooler** string (port 5432) as `DATABASE_URL_DIRECT`.

### Minute-level monitor (optional)

Exits and intents are checked by the open dashboard (every 15 seconds) and by the daily sync.
To check them every minute while the dashboard is closed, schedule `/api/cron/monitor` from
Supabase:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('lens-monitor', '* * * * *', $$
  select net.http_get(
    url := 'https://<your-domain>/api/cron/monitor',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
  );
$$);
```

Keep the secret out of the repository. Paste it into the Supabase SQL editor, or store it in
Supabase Vault and read it with `vault.decrypted_secrets`.

---

## Documentation

| Document | Covers |
|---|---|
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System overview and how the parts fit together |
| [`INDEXING.md`](docs/INDEXING.md) | Backfill, live ingestion, classification and pricing |
| [`METRICS.md`](docs/METRICS.md) | How every metric, risk label and the consistency score is computed |
| [`EXECUTION.md`](docs/EXECUTION.md) | Copy execution and the authorization model |
| [`RISK_EXIT_INTENT.md`](docs/RISK_EXIT_INTENT.md) | Design of LENS Risk, Exit and Intent |
| [`BUSINESS.md`](docs/BUSINESS.md) | Profit share, high-water mark and fee ledger |
| [`SECURITY.md`](docs/SECURITY.md) | Threat model and security controls |
| [`DATABASE.md`](docs/DATABASE.md) | Schema notes |
| [`PROGRAM.md`](docs/PROGRAM.md) | Planned on-chain program (not built; audit required first) |
| [`ROADMAP.md`](docs/ROADMAP.md) | Milestones, current status and known limitations |

---

*LENS is software for discovering and mirroring Solana spot trades. It is not investment
advice and does not manage pooled funds. Copy trading carries substantial risk: you can lose
some or all of the capital you allocate. Past performance does not predict future results.
Risk controls reduce specific risks; they are not guarantees against loss.*
