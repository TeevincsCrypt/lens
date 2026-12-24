-- Live pipeline: indexer bookkeeping, assisted copy execution and profit-share fees.

-- Balance deltas per indexed transaction (needed to neutralise deposits/withdrawals in TWR).
alter table indexed_transactions add column if not exists deltas jsonb not null default '[]';

-- Native SOL is tracked as the pseudo-mint 'SOL' throughout LENS.
insert into tokens (mint, symbol, name, decimals, is_supported, liquidity_usd)
values ('SOL', 'SOL', 'Solana', 9, true, null)
on conflict (mint) do nothing;
insert into tokens (mint, symbol, name, decimals, is_supported) values
  ('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC', 'USD Coin', 6, true),
  ('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USDT', 'Tether USD', 6, true)
on conflict (mint) do update set symbol = coalesce(tokens.symbol, excluded.symbol), name = coalesce(tokens.name, excluded.name);

-- Current mark for strategy positions (refreshed on each analytics run).
alter table strategy_positions add column if not exists value_usd numeric(24,8);
alter table strategy_positions add column if not exists price_usd numeric(36,18);
alter table strategy_metrics add column if not exists positive_week_share numeric(7,6);
alter table strategy_metrics add column if not exists sell_events integer not null default 0;
alter table strategy_metrics add column if not exists untracked_sells integer not null default 0;
alter table strategy_metrics add column if not exists portfolio_value_usd numeric(24,8);

-- ── Profit share, locked per follow at follow time ──
-- Basis points of realized profit above the follow's high-water mark.
alter table follows add column if not exists creator_fee_bps integer not null default 70 check (creator_fee_bps between 0 and 10000);
alter table follows add column if not exists platform_fee_bps integer not null default 30 check (platform_fee_bps between 0 and 10000);
alter table follows add column if not exists creator_payout_wallet text;
alter table follows add column if not exists platform_payout_wallet text;
-- Cumulative realized PnL (USD, gross of performance fees) of all copied trades in this follow.
alter table follows add column if not exists realized_pnl_usd numeric(24,8) not null default 0;
update follows set high_water_mark_usd = 0 where high_water_mark_usd is null;
alter table follows alter column high_water_mark_usd set default 0;
alter table follows alter column high_water_mark_usd set not null;
alter table follows add column if not exists fees_paid_usd numeric(24,8) not null default 0;

-- ── Assisted execution ──
alter table copy_executions add column if not exists side trade_side;
alter table copy_executions add column if not exists expires_at timestamptz;
alter table copy_executions add column if not exists sell_fraction numeric(12,10);
-- The exact plan the follower was shown and signed (amounts, fee breakdown, HWM before/after).
alter table copy_executions add column if not exists plan jsonb;
alter table copy_executions add column if not exists realized_pnl_usd numeric(24,8);
alter table copy_executions add column if not exists usd_value numeric(24,8);
alter table copy_executions add column if not exists confirmed_at timestamptz;
create index if not exists copy_exec_awaiting_idx on copy_executions (follow_id) where status = 'awaiting_signature';

-- ── Fee ledger: one row per recipient ──
alter table fee_ledger add column if not exists recipient text;
alter table fee_ledger add column if not exists role text check (role in ('creator', 'platform'));
alter table fee_ledger add column if not exists strategy_id uuid references strategies(id);
alter table fee_ledger add column if not exists profit_base_usd numeric(24,8);
alter table fee_ledger add column if not exists signature text;
alter table fee_ledger drop constraint if exists fee_ledger_execution_id_kind_key;
create unique index if not exists fee_ledger_exec_kind_role_uidx on fee_ledger (execution_id, kind, role);
create index if not exists fee_ledger_strategy_idx on fee_ledger (strategy_id, created_at desc);
create index if not exists fee_ledger_recipient_idx on fee_ledger (recipient, created_at desc);

-- Lease lock for indexer runs (advisory session locks don't survive a transaction-mode pooler).
alter table wallet_index_state add column if not exists locked_until timestamptz;
alter table wallet_index_state add column if not exists processed_count integer not null default 0;
