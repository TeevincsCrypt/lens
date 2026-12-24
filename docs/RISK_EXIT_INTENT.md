# LENS Risk, Exit & Intent — audit and integration plan

Status: implemented on top of the existing pipeline (assisted signing). Read with
`ARCHITECTURE.md`, `EXECUTION.md` and `BUSINESS.md`.

## 1. What already existed (audit, Dec 2026)

| Area | Where | Reused for |
|---|---|---|
| Wallet connection + Sign-In With Solana (JWT cookie) | `components/wallet/*`, `server/auth/*` | All three features: every API is session-scoped |
| Token metadata, support flags, liquidity (Jupiter Tokens API) | `server/indexer/tokens.ts`, `tokens` table | Liquidity checks, token picker, symbols |
| Current prices (Jupiter Price v3), SOL history (Pyth) | `server/solana/jupiter.ts`, `server/indexer/prices.ts` | Exit/intent trigger prices, risk marks |
| Per-follow risk rules (pure) | `packages/core/src/risk.ts`, `risk_settings` | Kept as Mirror-specific limits; account rules added beside them |
| Sizing, average-cost positions, profit share | `packages/core/src/{sizing,fees}.ts` | Exit sells of mirrored positions still pay the 0.7% / 0.3% share |
| Execution pipeline: `copy_executions` → Jupiter quote → swap-instructions → simulate → unsigned v0 tx → signed-plan check → send → confirm → book | `server/copy/{build,submit}.ts` | **The single execution engine for Mirror, Exit, Intent and manual closes** |
| Positions per follow, daily PnL per follow, fee ledger, audit log, notifications table | `follower_positions`, `follow_daily_pnl`, `fee_ledger`, `audit_log`, `notifications` | Ledger targets, auditable execution log |
| Dashboard (tabs: overview, strategies, positions, activity, earnings, settings), Review & sign card | `components/dashboard.tsx`, `components/pending-copies.tsx` | Restructured into routed sections with one shared signing queue |
| Schema hooks reserved for this: `signal_source ('copy','exit_rule','intent')`, `execution_authorizations` | `0001_init.sql` | Signal sources; authorizations stay unused (no delegated signing yet) |

What was missing: account-level risk, a market/schedule monitor, positions that
don't belong to a follow, executions without a follow, exit rules, intents, risk
events, and a notification surface.

## 2. Architecture

```
                 ┌──────────── LENS Risk (account rules + trading status) ────────────┐
 Mirror signal ─►│                                                                     │
 Exit trigger  ─►│ create execution (source, trigger_key) ─► awaiting_signature        │
 Intent trigger─►│   │                                         │ user: Review & sign   │
 Manual close  ─►│   └─ pre-check: evaluateAccountRisk ◄───────┤ build: quote, impact, │
                 │                                             │ final risk check,     │
                 │                                             │ simulate              │
                 │                                             ▼                       │
                 │                    submit (signed == plan) ─► confirm ─► finalize    │
                 │                    finalize: ledger (follow or own position),       │
                 │                    user daily PnL, fee ledger, audit, notify        │
                 │                    settle: exit rule / intent state machine         │
                 └─────────────────────────────────────────────────────────────────────┘
```

* **One execution table** (`copy_executions`, kept for compatibility) with `source`
  (`mirror | exit | intent | manual`), `user_id`, optional `follow_id`,
  `exit_rule_id`, `intent_id`, `trigger_key`, `trigger_price_usd`, `settled_at`.
* **Ledger target**: an execution with `follow_id` books to that follow's position
  (Mirror profit share applies to its profitable sells, including Exit sells). Without
  one it books to `own_positions` — positions bought through Intents or imported with
  an entry price the user enters. No fee is charged on own positions.
* **Monitor** (`server/automation/monitor.ts`): one pass loads active exit rules and
  due intents, fetches prices in one Jupiter call, evaluates pure rules from
  `@lens/core` (`exits.ts`, `intents.ts`), and creates executions. It runs:
  every 15 s for the signed-in user while the dashboard is open; from
  `GET /api/cron/monitor` (CRON_SECRET) on whatever schedule is configured — Supabase
  `pg_cron` every minute is documented in the README; and from the daily Vercel cron.
* **Idempotency**: unique `(exit_rule_id, trigger_key)` / `(intent_id, trigger_key)`
  and at most one awaiting/submitted execution per rule or intent (partial unique
  indexes), plus row locks while triggering and settling. A sell is always capped at
  the wallet's real balance when it is built, and a position can't have two
  executions confirming at once.
* **Never "done" until confirmed**: a rule or intent is `triggered` while its execution
  is pending; it becomes `completed` (or advances a ladder leg / recurring run) only
  from a confirmed execution, and failures re-arm it with a retry limit of 3.

## 3. LENS Risk semantics

* Trading status: `active | paused | stopped`, always visible in the dashboard header.
  * **Pause** stops new automated executions from Mirror and Intent. Exit rules keep
    running unless the user turns off "keep protective exits running while paused".
  * **Stop** halts everything automated, pauses every follow and cancels unsigned
    executions. Manual closes always remain possible.
  * Resume is always manual.
* Account rules (each can be switched on or off, saved in named risk profiles, one
  active): max trade size, daily loss limit, max allocation of trading capital, max
  exposure to one token, max slippage, min liquidity, max drawdown.
  * Buys must pass all of them. Sells are risk-reducing and are checked only for
    slippage (price impact), so a stop-loss is never blocked by a size or allocation rule.
  * Daily loss and drawdown **pause** trading (and record why); the others **block**
    the one execution.
  * Account rules apply on top of each follow's own Mirror limits (the stricter wins).
* Daily PnL = realized today (all LENS sources) + change in unrealized PnL of
  LENS-tracked positions since the first check of the UTC day.
* Drawdown = fall of LENS equity (trading capital + realized + unrealized) from its peak.
* "Revoke permissions": LENS holds no signing permission (every trade is signed by the
  user). The Risk page lists SPL token approvals (delegations) on the wallet, from any
  app, and builds a revoke transaction for the user to sign.

## 4. Missing infrastructure (stated plainly)

1. **Unattended execution.** Every triggered exit or intent waits for the user's
   signature (5-minute window, 3 attempts). A stop-loss therefore protects a user only
   while they can approve it. Unattended execution needs either a vetted on-chain order
   program (e.g. Jupiter's Trigger and Recurring APIs for limit and DCA orders) or a
   LENS program with scoped, revocable delegate authority — which must be externally
   audited before mainnet. Not built.
2. **Monitor cadence.** Vercel Hobby crons run daily. With the dashboard closed,
   minute-level monitoring needs an external scheduler: the Supabase `pg_cron` + `pg_net`
   snippet in the README, or a Vercel Pro cron. It is documented but not yet scheduled
   on the production project. While a dashboard is open, it checks the user's rules
   every 15 seconds.
3. **Out-of-app notifications** (email, Telegram, push) — not built; alerts are in-app.
4. **Mainnet validation** — the whole pipeline is covered by integration tests against a
   fake chain; it has not been exercised against mainnet from this environment.

## 5. Sequence

1. Migration `0003_risk_exit_intent.sql`; pure engines in `@lens/core` with unit tests.
2. Risk: profiles, trading status, account checks in fan-out, monitor and build; events.
3. Generalize build/submit/finalize for sources and own positions.
4. Exit: rules API, monitor evaluation, settle state machine, manual close.
5. Intent: intents API, price/time/recurring triggers, conditions.
6. Dashboard sections (Overview, Mirror, Positions, Exits, Intents, Risk, Activity,
   Earnings, Settings), shared signing queue and alerts.
7. Integration tests for the cross-feature cases in the brief.

## 6. Status

All seven steps are implemented on branch `claude/wizardly-franklin-vibb1j`.

* `@lens/core`: 81 unit tests (account risk, exits, intents including DST-safe schedules).
* `apps/web`: 21 Postgres integration tests against the fake chain. Beyond the existing
  copy pipeline they cover:
  * Price intent → own position.
  * Duplicate and concurrent monitor runs that don't double-trigger.
  * Stop loss → position closed and sibling rule cancelled; daily PnL booked.
  * Pause blocks intents while exits continue; stop blocks exits; manual close works while stopped; resume re-arms.
  * Failed transactions re-arm, and three strikes disable the rule.
  * Price impact above the account slippage limit → trade skipped and logged.
  * Account max trade size enforced at creation and at trigger.
  * Daily loss limit → automatic pause.
  * Recurring next run; expiry.
  * No trigger on a missing price.
  * Sell intent without a balance refused.
  * Revoke-only transaction check.
* A trigger yields at most one live-or-confirmed execution (partial unique index).
  Expired, failed and skipped attempts free it, so a rule interrupted by Stop re-arms
  on Resume.
