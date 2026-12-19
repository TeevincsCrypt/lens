# Database

Schema: [`packages/db/migrations/0001_init.sql`](../packages/db/migrations/0001_init.sql)
(PostgreSQL 15+, Supabase-compatible). Apply with `pnpm db:migrate`.

## Conventions

* Raw token amounts: `NUMERIC(40,0)` base units — never floats.
* USD: `NUMERIC(24,8)`; prices `NUMERIC(36,18)`. The JS client returns NUMERIC as strings.
* Every table written by the indexer/executor has a natural unique key so
  at-least-once delivery is idempotent.

## Tables by domain

| Domain | Tables | Key constraints |
|---|---|---|
| Identity | `users`, `auth_nonces` | unique wallet; nonce single-use via `used_at` |
| Tokens & prices | `tokens`, `price_points` | `is_supported`, `risk_flags` gate copy execution |
| Strategies | `strategies`, `wallet_index_state` | slug format check; one non-archived strategy per wallet |
| Chain data | `indexed_transactions`, `swaps` | PK `(signature, wallet)`; raw tx retained for re-classification |
| Analytics | `strategy_metrics`, `strategy_equity_points`, `strategy_positions` | recomputable from swaps |
| Following | `follows`, `risk_settings`, `execution_authorizations` | one live follow per pair; risk sanity checks; one live authorization per follow |
| Copy pipeline | `copy_signals`, `copy_executions`, `follower_positions`, `follow_daily_pnl` | signal unique per `(source, swap_id)`; execution unique per `(signal_id, follow_id)` |
| Ops | `notifications`, `notification_preferences`, `audit_log`, `fee_ledger` | fee unique per `(execution_id, kind)` — never charge twice |

`signal_source` (`copy | exit_rule | intent`) lets LENS EXIT and LENS INTENT
reuse the execution pipeline without schema rewrites.

## Supabase notes

If any table is exposed through Supabase's auto-generated API, enable Row
Level Security and add policies first; the current app accesses Postgres only
from server code with a server-side connection string.
