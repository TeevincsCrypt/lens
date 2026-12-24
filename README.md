# LENS

**Discover strategies. Follow traders. Stay in control.**

LENS is a social trading protocol on Solana. Traders with verifiable on-chain
histories publish strategy profiles; followers evaluate them and mirror
eligible **spot** swaps with their own capital, sized to their allocation and
bounded by their own risk limits.

> Status: **assisted copy trading is implemented**: real indexing of creator
> wallets, verified metrics, copy signals sized to each follower's limits,
> follower-signed Jupiter swaps, and an on-transaction profit share (0.7% to the
> creator, 0.3% to LENS, of realized profit above a high-water mark). There is no
> demo data. The fee and copy logic run off-chain and are **not audited**. See
> [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Repository

| Path | What |
|---|---|
| `apps/web` | Next.js app: landing, marketplace, strategy profiles, follow flow, dashboard, creator onboarding, Sign-In With Solana |
| `packages/core` | Pure TypeScript domain engine: swap classification, FIFO PnL, time-weighted return, sizing, risk rules, scoring, verification |
| `packages/db` | PostgreSQL schema (SQL migrations), migration runner, query helpers |
| `docs` | Architecture, schema notes, indexing, execution & authorization, metrics, security, program design, business model, roadmap |

## Run locally

```bash
pnpm install
cp .env.example apps/web/.env.local     # fill DATABASE_URL, SESSION_SECRET, LENS_TREASURY_WALLET, SOLANA_RPC_URL
DATABASE_URL=postgres://… pnpm db:migrate
pnpm dev                                # http://localhost:3000
```

Without `DATABASE_URL` every page renders an honest empty state ("not
configured"); nothing is invented.

## How a copy works

1. A creator signs in with their wallet and lists it. LENS backfills up to 3,000
   transactions / 365 days (`/api/strategies/[slug]/index`), classifies each one,
   prices swaps at trade time (stablecoin leg, or SOL via Pyth) and computes the
   metrics. Performance stays hidden until indexing completes.
2. New creator swaps arrive through a Helius webhook (`/api/webhooks/helius`), the
   dashboard poll (`/api/copies`) or the daily cron (`/api/cron/sync`). Every
   signature is re-fetched from our own RPC before it is recorded.
3. Each active follow gets a copy sized with `@lens/core` sizing and risk rules
   and the follower's on-chain balances, or a skip with its reason.
4. The follower presses **Review & sign**: LENS gets a Jupiter quote within their
   slippage limit, adds the profit-share transfers for profitable sells,
   simulates, and returns an unsigned v0 transaction.
5. The signed transaction is accepted only if it matches the prepared plan
   (compute-budget changes excepted), broadcast, confirmed, and booked:
   position, realized PnL, high-water mark, fee ledger.

## Risk, Exit and Intent

Three tools that share the copy pipeline's execution, positions, ledger and signing
queue, and work with or without Mirror. Design notes: [`docs/RISK_EXIT_INTENT.md`](docs/RISK_EXIT_INTENT.md).

* **LENS Risk.** Risk profiles cap trade size, daily loss, allocation, per-token exposure,
  slippage, token liquidity and drawdown across every source. The account-wide
  **Pause trading**, **Stop all** and **Resume** controls sit on every dashboard page. The
  Risk page also lists the token approvals other apps hold on the wallet and revokes them.
* **LENS Exit.** Take profit, stop loss, trailing stop, partial take profit (ladder) and
  gradual exits on mirrored positions, intent buys, or holdings tracked with the
  user's own entry price. Positions can also be closed manually.
* **LENS Intent.** Buy or sell when a price is reached, at a set time, or on a daily,
  weekly or monthly schedule, with optional price and liquidity conditions.

Execution is **assisted**. A triggered rule or intent prepares one swap that waits
5 minutes for the user's signature, and nothing runs unattended. Rules are evaluated by
`/api/cron/monitor`, by the open dashboard (every 15 s) and by the daily sync. For
minute-level checks with the dashboard closed, schedule the monitor from Supabase:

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

Keep the secret out of the repository: paste it in the Supabase SQL editor, or store it
in Supabase Vault and read it with `vault.decrypted_secrets`.

## Tests

```bash
pnpm test                                             # unit tests (DB tests skip without a DB)
TEST_DATABASE_URL=postgres://… pnpm test              # + Postgres integration tests: copy pipeline, risk, exits, intents
pnpm typecheck && pnpm build
BASE=http://localhost:3000 node apps/web/test/e2e-auth.mjs   # sign-in, listing and follow guards on a running server
```

## Deployment

* **Web → Vercel.** Root directory `apps/web`. Set the variables in
  [`.env.example`](.env.example). `apps/web/vercel.json` schedules the daily
  sync cron; schedule `/api/cron/monitor` every minute as shown above.
* **Database → Supabase.** Use the transaction pooler string (port 6543) as
  `DATABASE_URL`; run `pnpm db:migrate` with the session string
  (`DATABASE_URL_DIRECT`, port 5432) before each deploy that adds a migration.

## Principles

* LENS never asks for seed phrases or private keys.
* Spot only. No leverage, perps, lending, pooled funds or token.
* Performance is computed from on-chain data; incomplete data is labelled,
  never hidden. There is no synthetic data.
* Off-chain components are described as off-chain.

Not investment advice. Copy trading can lose money.
