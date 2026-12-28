<div align="center">

# LENS

**Every trade, in plain sight.**

Copy trading on Solana, built on records anyone can check.

[Website](https://lenstrade.vercel.app) · [Whitepaper](https://lenstrade.vercel.app/whitepaper) · [Methodology](https://lenstrade.vercel.app/methodology) · [Roadmap](docs/ROADMAP.md)

</div>

---

## What is LENS?

LENS lets you find Solana traders with a **real, verifiable trading history** and copy their
spot trades **from your own wallet**, with your own amounts and your own limits.

- **For followers:** see a trader's full on-chain record, including the losses, before you
  follow. Every copied trade is sized to your budget, checked against your limits, and signed
  by you.
- **For creators:** list your wallet, let your record speak for itself, and earn a share of
  the profit your followers make.

> [!IMPORTANT]
> **LENS is pre-launch and has not been audited.** Copy trading works end to end, but the
> copy and fee logic runs on LENS's servers (off-chain) and has not had a security audit or
> been tested against real wallets at scale. There is no demo data: every page shows real data
> or an empty state.

---

## How it works

```
Creator trades ─► LENS detects it ─► Copy sized for you ─► You sign ─► Recorded
```

1. **A creator lists their wallet.** LENS reads up to a year of its history from Solana and
   works out the record: profit and loss, return, worst drawdown, win rate and more.
2. **The creator makes a trade.** LENS picks it up (within seconds when real-time detection
   is switched on) and double-checks it against the chain before recording it.
3. **LENS prepares your copy.** It is sized to your allocation and checked against your risk
   limits. If a copy can't run, you're told why.
4. **You review and sign it** in your own wallet. The swap goes through Jupiter, within your
   slippage limit. Unsigned copies expire after 5 minutes.
5. **LENS records the result:** your position, your profit or loss, and any fee.

**You are always in control.** Nothing trades without your signature. Automated trading is not
built, and will only ever ship with a limited, revocable permission and after an external audit.

---

## Features

| Feature | What it does |
|---|---|
| **Verified records** | Every number comes from the trader's actual on-chain history. Incomplete data is clearly labelled. |
| **Fair rankings** | Strategies are ranked by consistency, never by total profit alone. Each one has a low, medium or high risk label. |
| **Mirror** | Copy a creator's trades automatically sized to your budget. You sign each one. |
| **Risk controls** | Set limits on trade size, daily loss, allocation, per-token exposure, slippage and drawdown. Pause or stop everything with one click. |
| **Exits** | Take profit, stop loss, trailing stop, and step-by-step exits on your positions. |
| **Intents** | Buy or sell at a target price, at a set time, or on a regular schedule. |
| **Creator dashboard** | See your followers, how they're doing, and how your followers and earnings grow over time. |
| **Admin dashboard** | A private page for the LENS team: users, strategies, volume, revenue and system health. |

---

## Fees

LENS only earns when **you** make money. When you sell a copied trade at a profit:

| Who | Share of your profit |
|---|---|
| The creator you copied | **0.7%** |
| LENS | **0.3%** |

**Example:** you buy $100 of a token and sell it for $150. Your profit is $50, so $0.35
goes to the creator and $0.15 to LENS. That is paid inside the same transaction you sign,
so you see it before approving.

- **No fee on losing trades.** No subscription.
- **Losses come first.** If you're down, you must win that back before any fee is charged
  again (a "high-water mark").
- **The same profit is never charged twice.**

Full rules: [`docs/BUSINESS.md`](docs/BUSINESS.md).

---

## Our principles

- 🔑 **LENS never asks for your seed phrase or private key.** Anyone who does is not LENS.
- 👛 **Your money stays in your wallet.** No vaults, no pooled funds.
- 🪙 **Solana spot tokens only.** No leverage, perps, margin, lending or prediction markets.
- 📊 **Real data only.** Nothing is estimated, invented or cherry-picked.
- 🔍 **Honest about what runs where.** Off-chain parts are called off-chain.
- 🚫 **There is no LENS token.** If you see one, it's a scam.

---

## For developers

<details open>
<summary><b>Project structure</b></summary>

```
apps/web         The website and API (Next.js)
packages/core    Trading logic: reading swaps, profit and loss, sizing, risk rules,
                 exits, intents, scoring. Pure TypeScript, fully unit-tested.
packages/db      Database schema, migrations and query helpers (PostgreSQL)
docs             Design documents: architecture, indexing, metrics, security, fees
brand            Logos and social images
```

**Built with:** Next.js 16 · React 19 · Tailwind CSS v4 · PostgreSQL (Supabase) ·
Solana web3.js · Jupiter · Pyth · Helius · Vitest · pnpm

</details>

<details open>
<summary><b>Run it locally</b></summary>

You need **Node.js 20.18+**, **pnpm 10** and a **PostgreSQL** database.

```bash
pnpm install
cp .env.example apps/web/.env.local    # fill in the required values (see below)
pnpm db:migrate                         # set up the database
pnpm dev                                # open http://localhost:3000
```

No database yet? The app still runs and shows a "not configured" message on each page.

</details>

<details open>
<summary><b>Environment variables</b></summary>

Every variable is explained in [`.env.example`](.env.example), including where to get it.
Never commit real values. Only variables starting with `NEXT_PUBLIC_` are visible in the browser.

**Required**

| Variable | What it's for |
|---|---|
| `DATABASE_URL` | Database connection. On Supabase, use the transaction pooler (port 6543). |
| `SESSION_SECRET` | Secures sign-in sessions. Any random string of 32+ characters. |
| `LENS_TREASURY_WALLET` | Public wallet address that receives the 0.3% LENS share. |
| `SOLANA_RPC_URL` | Private Solana connection used by the server, for example from Helius. |
| `CRON_SECRET` | Protects the scheduled background jobs. |

**Recommended or optional**

| Variable | What it's for |
|---|---|
| `DATABASE_URL_DIRECT` | Direct database connection for migrations (Supabase session pooler, port 5432). |
| `HELIUS_API_KEY` | Detects creators' new trades within seconds. Without it, checks are slower. |
| `HELIUS_WEBHOOK_SECRET` | Verifies that trade notifications really come from Helius. |
| `ADMIN_WALLETS` | Wallet addresses allowed into `/admin`, separated by commas. |
| `JUPITER_API_URL`, `JUPITER_API_KEY` | Only for Jupiter's paid tier. The free tier needs neither. |
| `DATABASE_POOL_MAX` | Maximum database connections per server instance. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Solana connection used by the browser wallet. |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `mainnet` or `devnet`. |

</details>

<details open>
<summary><b>Tests</b></summary>

```bash
pnpm test                                   # unit tests
TEST_DATABASE_URL=postgres://… pnpm test    # unit + database tests
pnpm typecheck                              # type check every package
pnpm build                                  # production build
```

The database tests cover copying, fees, risk, exits, intents and admin. They use a simulated
blockchain, so they never touch real funds.

To check sign-in and access rules against a running server:

```bash
BASE=http://localhost:3000 node apps/web/test/e2e-auth.mjs
```

</details>

<details open>
<summary><b>Deploy</b></summary>

**Website: Vercel**

1. Import the repository and set the root directory to `apps/web`.
2. Add the environment variables above.
3. Deploy. Each build updates the database automatically before building the site.

A daily background sync is already scheduled in `apps/web/vercel.json`.

**Database: Supabase**

Use the **transaction pooler** link (port 6543) for `DATABASE_URL`, and the **session pooler**
link (port 5432) for `DATABASE_URL_DIRECT`.

**Optional: check exits and intents every minute**

By default, exits and intents are checked while the dashboard is open (every 15 seconds) and
once a day. To check every minute even when nobody has the dashboard open, run this once in the
Supabase SQL editor:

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

Replace `<your-domain>` and `<CRON_SECRET>` with your own values. Never commit the secret.

</details>

<details open>
<summary><b>Documentation</b></summary>

| Document | What's inside |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | How the system fits together |
| [Indexing](docs/INDEXING.md) | How trades are read from Solana and priced |
| [Metrics](docs/METRICS.md) | How every number, risk label and ranking is calculated |
| [Execution](docs/EXECUTION.md) | How copies are sized, built and signed |
| [Risk, Exit & Intent](docs/RISK_EXIT_INTENT.md) | Design of the risk, exit and intent tools |
| [Business model](docs/BUSINESS.md) | Fees, high-water mark and the fee ledger |
| [Security](docs/SECURITY.md) | Threats and how LENS defends against them |
| [Database](docs/DATABASE.md) | Database schema notes |
| [On-chain program](docs/PROGRAM.md) | Planned on-chain program (not built yet; audit required first) |
| [Roadmap](docs/ROADMAP.md) | What's done, what's next, and known limitations |

</details>

---

<sub>LENS is software for discovering and copying Solana spot trades. It is not investment
advice and does not manage pooled funds. Copy trading is risky: you can lose some or all of the
money you allocate. Past performance does not predict future results. Risk controls reduce
specific risks; they do not guarantee against losses.</sub>
