-- LENS initial schema
-- Conventions:
--   * Token amounts are stored as raw integer base units in NUMERIC(40,0) (never floats).
--   * USD values are NUMERIC(24,8). Prices NUMERIC(36,18).
--   * Wallet addresses / mints / signatures are base58 TEXT.
--   * Every table that the indexer or executor writes has a natural unique key so
--     that at-least-once delivery is idempotent (ON CONFLICT DO NOTHING).

create extension if not exists pgcrypto;

-- ───────────────────────────── Identity ─────────────────────────────

create table users (
  id              uuid primary key default gen_random_uuid(),
  wallet_address  text not null unique,
  display_name    text,
  avatar_url      text,
  created_at      timestamptz not null default now(),
  last_login_at   timestamptz
);

-- Single-use Sign-In-With-Solana nonces.
create table auth_nonces (
  nonce           text primary key,
  wallet_address  text not null,
  issued_at       timestamptz not null default now(),
  expires_at      timestamptz not null,
  used_at         timestamptz
);
create index auth_nonces_expires_idx on auth_nonces (expires_at);

-- ───────────────────────────── Tokens & prices ─────────────────────────────

create table tokens (
  mint            text primary key,
  symbol          text,
  name            text,
  decimals        smallint not null check (decimals between 0 and 18),
  logo_url        text,
  -- Supported for copy execution (has routable liquidity, not frozen/flagged).
  is_supported    boolean not null default false,
  risk_flags      text[] not null default '{}',   -- e.g. {mint_authority,freeze_authority,low_liquidity}
  liquidity_usd   numeric(24,8),
  updated_at      timestamptz not null default now()
);

create table price_points (
  mint            text not null references tokens(mint),
  ts              timestamptz not null,
  price_usd       numeric(36,18) not null check (price_usd >= 0),
  source          text not null,                  -- 'swap_implied' | 'jupiter_price' | 'pyth' | ...
  primary key (mint, ts, source)
);

-- ───────────────────────────── Strategies ─────────────────────────────

create type strategy_status as enum ('draft', 'active', 'paused', 'archived');
create type verification_level as enum (
  'unverified',          -- ownership not proven (never listed publicly)
  'ownership_verified',  -- creator signed with the wallet; history not yet fully indexed
  'partial',             -- indexed, but some trades unpriced/unclassified beyond threshold
  'verified'             -- ownership proven and history fully indexed & priced
);
create type trading_style as enum ('scalper', 'swing', 'position', 'momentum', 'rotation', 'algorithmic', 'other');

create table strategies (
  id                  uuid primary key default gen_random_uuid(),
  creator_id          uuid not null references users(id),
  slug                text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name                text not null check (char_length(name) between 3 and 60),
  description         text not null default '' check (char_length(description) <= 2000),
  style               trading_style not null default 'other',
  -- The source wallet whose swaps are mirrored. Must equal a wallet the creator proved ownership of.
  wallet_address      text not null,
  status              strategy_status not null default 'draft',
  verification        verification_level not null default 'ownership_verified',
  ownership_proved_at timestamptz,
  indexing_started_at timestamptz,
  onchain_address     text unique,                -- Strategy PDA once registered on-chain (M3)
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index strategies_status_idx on strategies (status);
create unique index strategies_wallet_active_uidx on strategies (wallet_address) where status <> 'archived';

-- Indexing cursor per monitored wallet (backfill + live).
create table wallet_index_state (
  wallet_address       text primary key,
  backfill_complete    boolean not null default false,
  oldest_signature     text,
  newest_signature     text,
  newest_slot          bigint,
  last_live_event_at   timestamptz,
  error_count          integer not null default 0,
  last_error           text,
  updated_at           timestamptz not null default now()
);

-- ───────────────────────────── Indexed chain data ─────────────────────────────

create type tx_classification as enum ('swap', 'transfer_in', 'transfer_out', 'unsupported', 'failed', 'ignored');

-- Every transaction touching a monitored wallet. Raw payload retained for re-classification.
create table indexed_transactions (
  signature        text not null,
  wallet_address   text not null,
  slot             bigint not null,
  block_time       timestamptz not null,
  classification   tx_classification not null,
  classifier_ver   smallint not null,
  reason           text,                          -- why it was not a swap, when applicable
  fee_lamports     bigint not null default 0,
  raw              jsonb,
  ingested_at      timestamptz not null default now(),
  primary key (signature, wallet_address)
);
create index indexed_tx_wallet_time_idx on indexed_transactions (wallet_address, block_time desc);

create type trade_side as enum ('buy', 'sell', 'swap');  -- relative to the quote asset (SOL/USDC/USDT)

create table swaps (
  id               uuid primary key default gen_random_uuid(),
  signature        text not null,
  wallet_address   text not null,
  slot             bigint not null,
  block_time       timestamptz not null,
  venue            text,                          -- 'jupiter' | 'raydium' | 'orca' | 'meteora' | ...
  input_mint       text not null,
  input_amount     numeric(40,0) not null check (input_amount > 0),
  output_mint      text not null,
  output_amount    numeric(40,0) not null check (output_amount > 0),
  side             trade_side not null,
  usd_value        numeric(24,8),                 -- null => unpriced (counts against data completeness)
  price_source     text,
  detected_at      timestamptz not null default now(),
  unique (signature, wallet_address)
);
create index swaps_wallet_time_idx on swaps (wallet_address, block_time desc);

-- Derived analytics. Inputs are stored so scores can be recomputed when formulas are versioned.
create table strategy_metrics (
  strategy_id         uuid primary key references strategies(id) on delete cascade,
  as_of               timestamptz not null,
  total_return_pct    numeric(14,6),
  realized_pnl_usd    numeric(24,8),
  unrealized_pnl_usd  numeric(24,8),
  win_rate            numeric(7,6),
  max_drawdown_pct    numeric(14,6),
  trade_count         integer not null default 0,
  avg_hold_seconds    bigint,
  trades_per_week     numeric(12,4),
  first_trade_at      timestamptz,
  unpriced_trades     integer not null default 0,
  unclassified_txs    integer not null default 0,
  risk_level          text check (risk_level in ('low','medium','high')),
  consistency_score   numeric(7,4),
  score_version       smallint not null default 1,
  token_exposure      jsonb not null default '[]'
);

create table strategy_equity_points (
  strategy_id   uuid not null references strategies(id) on delete cascade,
  ts            timestamptz not null,
  equity_index  numeric(24,10) not null,          -- time-weighted index, starts at 1.0
  value_usd     numeric(24,8),
  primary key (strategy_id, ts)
);

create table strategy_positions (
  strategy_id        uuid not null references strategies(id) on delete cascade,
  mint               text not null,
  quantity           numeric(40,0) not null,
  cost_basis_usd     numeric(24,8) not null,
  realized_pnl_usd   numeric(24,8) not null default 0,
  opened_at          timestamptz,
  primary key (strategy_id, mint)
);

-- ───────────────────────────── Following ─────────────────────────────

create type follow_status as enum ('pending_authorization', 'active', 'paused', 'stopped');
create type sizing_model as enum ('proportional', 'fixed_amount', 'fixed_pct');
create type execution_mode as enum ('assisted', 'automated');

create table follows (
  id                 uuid primary key default gen_random_uuid(),
  follower_id        uuid not null references users(id),
  strategy_id        uuid not null references strategies(id),
  status             follow_status not null default 'pending_authorization',
  mode               execution_mode not null default 'assisted',
  allocation_usd     numeric(24,8) not null check (allocation_usd > 0),
  sizing             sizing_model not null default 'proportional',
  sizing_param       numeric(24,8),               -- fixed USD amount, or pct of allocation (0-1)
  copy_account       text,                        -- CopyAccount PDA in automated mode
  high_water_mark_usd numeric(24,8),              -- reserved for performance fees (see BUSINESS.md)
  created_at         timestamptz not null default now(),
  paused_at          timestamptz,
  stopped_at         timestamptz,
  pause_reason       text
);
-- One live follow per follower/strategy pair.
create unique index follows_live_uidx on follows (follower_id, strategy_id) where status <> 'stopped';
create index follows_strategy_active_idx on follows (strategy_id) where status = 'active';

create table risk_settings (
  follow_id               uuid primary key references follows(id) on delete cascade,
  max_trade_usd           numeric(24,8) not null check (max_trade_usd > 0),
  min_trade_usd           numeric(24,8) not null default 1 check (min_trade_usd >= 0),
  max_daily_loss_usd      numeric(24,8),
  max_token_exposure_pct  numeric(7,6) not null default 0.25 check (max_token_exposure_pct > 0 and max_token_exposure_pct <= 1),
  max_slippage_bps        integer not null default 100 check (max_slippage_bps between 1 and 5000),
  min_liquidity_usd       numeric(24,8) not null default 50000,
  max_drawdown_pct        numeric(7,6) check (max_drawdown_pct > 0 and max_drawdown_pct <= 1),
  max_signal_age_seconds  integer not null default 30 check (max_signal_age_seconds between 1 and 600),
  token_allowlist         text[],                 -- null => any supported token
  token_denylist          text[] not null default '{}',
  updated_at              timestamptz not null default now(),
  check (min_trade_usd <= max_trade_usd)
);

create table execution_authorizations (
  id                 uuid primary key default gen_random_uuid(),
  follow_id          uuid not null references follows(id) on delete cascade,
  mode               execution_mode not null,
  executor_pubkey    text,                        -- automated mode only
  copy_account       text,
  grant_signature    text,                        -- on-chain tx that granted it
  granted_at         timestamptz not null default now(),
  revoked_at         timestamptz,
  revoke_signature   text
);
create unique index exec_auth_live_uidx on execution_authorizations (follow_id) where revoked_at is null;

-- ───────────────────────────── Copy pipeline ─────────────────────────────

create type signal_source as enum ('copy', 'exit_rule', 'intent');

-- One signal per detected creator swap (or, later, per exit rule / intent trigger).
create table copy_signals (
  id               uuid primary key default gen_random_uuid(),
  source           signal_source not null default 'copy',
  strategy_id      uuid not null references strategies(id),
  swap_id          uuid references swaps(id),
  side             trade_side not null,
  input_mint       text not null,
  output_mint      text not null,
  -- Sizing inputs captured at detection time so fan-out is deterministic.
  creator_trade_usd      numeric(24,8),
  creator_portfolio_usd  numeric(24,8),
  creator_sell_fraction  numeric(12,10),         -- for sells: share of creator's position sold (0-1]
  chain_time       timestamptz not null,
  detected_at      timestamptz not null default now(),
  fanned_out_at    timestamptz,
  unique (source, swap_id)
);
create index copy_signals_pending_idx on copy_signals (detected_at) where fanned_out_at is null;

create type execution_status as enum (
  'pending',      -- created by fan-out, not yet claimed
  'skipped',      -- risk/sizing rule rejected it (skip_reason set) — not an error
  'quoted',
  'simulated',
  'awaiting_signature', -- assisted mode: waiting for follower to sign
  'submitted',
  'confirmed',
  'failed',
  'expired'
);

create table copy_executions (
  id                uuid primary key default gen_random_uuid(),
  signal_id         uuid not null references copy_signals(id),
  follow_id         uuid not null references follows(id),
  status            execution_status not null default 'pending',
  skip_reason       text,
  attempt           smallint not null default 0,
  input_mint        text not null,
  output_mint       text not null,
  planned_in_amount numeric(40,0),
  planned_usd       numeric(24,8),
  quoted_out_amount numeric(40,0),
  min_out_amount    numeric(40,0),
  actual_in_amount  numeric(40,0),
  actual_out_amount numeric(40,0),
  realized_slippage_bps integer,
  network_fee_lamports  bigint,
  protocol_fee_amount   numeric(40,0),
  signature         text unique,
  error_code        text,
  error_detail      text,
  locked_by         text,
  locked_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Idempotency: a signal is executed at most once per follow, regardless of retries/duplicates.
  unique (signal_id, follow_id)
);
create index copy_exec_claim_idx on copy_executions (created_at) where status = 'pending';
create index copy_exec_follow_idx on copy_executions (follow_id, created_at desc);

create table follower_positions (
  follow_id          uuid not null references follows(id) on delete cascade,
  mint               text not null,
  quantity           numeric(40,0) not null check (quantity >= 0),
  cost_basis_usd     numeric(24,8) not null,
  realized_pnl_usd   numeric(24,8) not null default 0,
  opened_at          timestamptz,
  updated_at         timestamptz not null default now(),
  primary key (follow_id, mint)
);

-- Daily realized PnL per follow, for max-daily-loss enforcement.
create table follow_daily_pnl (
  follow_id         uuid not null references follows(id) on delete cascade,
  day               date not null,
  realized_pnl_usd  numeric(24,8) not null default 0,
  volume_usd        numeric(24,8) not null default 0,
  primary key (follow_id, day)
);

-- ───────────────────────────── Notifications & audit ─────────────────────────────

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,                      -- 'execution_confirmed' | 'execution_failed' | 'auto_paused' | ...
  payload     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notifications_user_idx on notifications (user_id, created_at desc);

create table notification_preferences (
  user_id          uuid primary key references users(id) on delete cascade,
  on_execution     boolean not null default true,
  on_failure       boolean not null default true,
  on_auto_pause    boolean not null default true,
  email            text,
  telegram_chat_id text
);

-- Append-only record of security-relevant changes (risk settings, pause/stop, revocations).
create table audit_log (
  id          bigserial primary key,
  actor_id    uuid references users(id),
  actor_kind  text not null default 'user',       -- 'user' | 'system' | 'executor'
  action      text not null,
  entity      text not null,
  entity_id   text not null,
  detail      jsonb not null default '{}',
  at          timestamptz not null default now()
);
create index audit_entity_idx on audit_log (entity, entity_id, at desc);

-- ───────────────────────────── Fees (accounting only in v1) ─────────────────────────────

create table fee_ledger (
  id              bigserial primary key,
  execution_id    uuid references copy_executions(id),
  follow_id       uuid references follows(id),
  kind            text not null check (kind in ('execution', 'performance', 'subscription')),
  mint            text not null,
  amount          numeric(40,0) not null check (amount >= 0),
  usd_value       numeric(24,8),
  created_at      timestamptz not null default now(),
  unique (execution_id, kind)
);
