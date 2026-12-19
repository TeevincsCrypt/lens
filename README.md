# LENS

**Discover strategies. Follow traders. Stay in control.**

LENS is a social trading protocol on Solana. Traders with verifiable on-chain
histories publish strategy profiles; followers evaluate them and mirror
eligible **spot** swaps with their own capital, sized to their allocation and
bounded by their own risk limits.

> Status: **Milestone 1 (Foundation)**. Copy execution is not live. See
> [`docs/ROADMAP.md`](docs/ROADMAP.md) for exactly what is done, partial and pending.

## Repository

| Path | What |
|---|---|
| `apps/web` | Next.js app: landing, marketplace, strategy profiles, follow flow, dashboard, creator onboarding, Sign-In With Solana |
| `packages/core` | Pure TypeScript domain engine: swap classification, FIFO PnL, time-weighted return, sizing, risk rules, scoring, verification |
| `packages/db` | PostgreSQL schema (SQL migrations), migration runner, query helpers |
| `docs` | Architecture, schema notes, indexing, execution & authorization, metrics, security, program design, business model, roadmap |

## Quick start (demo mode — no database)

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

With no `DATABASE_URL`, the app runs in **demo mode**: synthetic traders and
tokens, processed by the real analytics engine, labelled “Demo data” on every
page. Nothing in demo mode is a real trading record.

## Live mode (PostgreSQL)

```bash
cp .env.example apps/web/.env.local     # then fill DATABASE_URL and SESSION_SECRET
DATABASE_URL=postgres://… pnpm db:migrate
pnpm dev
```

In live mode only creators who proved wallet ownership appear, and their
metrics stay hidden ("Indexing") until the indexer (Milestone 2) processes
their history.

## Tests

```bash
pnpm test                                             # unit tests (core, web, db skipped without DB)
TEST_DATABASE_URL=postgres://… pnpm test              # + Postgres integration tests
pnpm typecheck && pnpm build
# End-to-end sign-in check against a running server:
BASE=http://localhost:3000 node apps/web/test/e2e-auth.mjs          # demo mode
BASE=http://localhost:3000 LIVE=1 node apps/web/test/e2e-auth.mjs   # live mode
```

## Deployment

* **Web → Vercel.** Root directory `apps/web`, framework Next.js, install
  command `pnpm install` (run from repo root). Env: `SESSION_SECRET`,
  `DATABASE_URL` (pooled), `NEXT_PUBLIC_SOLANA_RPC_URL`,
  `NEXT_PUBLIC_SOLANA_CLUSTER`.
* **Database → Supabase or Railway Postgres.** Run `pnpm db:migrate` with the
  direct connection string on each deploy.
* **Indexer / executor → Railway** (Milestones 2–3), as separate services with
  separate secrets.

See [`.env.example`](.env.example) for every variable and where it comes from.

## Principles

* LENS never asks for seed phrases or private keys.
* Spot only. No leverage, perps, lending, pooled funds or token.
* Performance is computed from on-chain data; incomplete data is labelled,
  never hidden; demo data is always labelled.
* Off-chain components are described as off-chain.

Not investment advice. Copy trading can lose money.
