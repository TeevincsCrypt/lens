-- LENS Risk, Exit & Intent. One execution pipeline for every source (see docs/RISK_EXIT_INTENT.md).

-- ── Executions: no longer only copies ──
alter table copy_executions alter column signal_id drop not null;
alter table copy_executions alter column follow_id drop not null;
alter table copy_executions add column if not exists user_id uuid references users(id);
update copy_executions e set user_id = f.follower_id from follows f where f.id = e.follow_id and e.user_id is null;
alter table copy_executions alter column user_id set not null;
-- Backward compatible with the previous release, which inserts copies without user_id
-- (it keeps serving while a deploy's build runs this migration).
create or replace function copy_exec_fill_user() returns trigger language plpgsql as $$
begin
  if new.user_id is null and new.follow_id is not null then
    select follower_id into new.user_id from follows where id = new.follow_id;
  end if;
  return new;
end $$;
drop trigger if exists copy_exec_fill_user_trg on copy_executions;
create trigger copy_exec_fill_user_trg before insert on copy_executions
  for each row execute function copy_exec_fill_user();
alter table copy_executions add column if not exists source text not null default 'mirror'
  check (source in ('mirror', 'exit', 'intent', 'manual'));
alter table copy_executions add column if not exists exit_rule_id uuid;
alter table copy_executions add column if not exists intent_id uuid;
-- Idempotency key of the trigger that created it (ladder leg, recurring run, attempt).
alter table copy_executions add column if not exists trigger_key text;
alter table copy_executions add column if not exists trigger_price_usd numeric(36,18);
-- Set once the rule/intent that created it has been updated from its final status.
alter table copy_executions add column if not exists settled_at timestamptz;
alter table copy_executions drop constraint if exists copy_exec_mirror_ck;
alter table copy_executions add constraint copy_exec_mirror_ck
  check (source <> 'mirror' or (follow_id is not null and signal_id is not null));
create index if not exists copy_exec_user_idx on copy_executions (user_id, created_at desc);
create index if not exists copy_exec_unsettled_idx on copy_executions (created_at)
  where settled_at is null and source in ('exit', 'intent');

-- ── Positions outside Mirror (bought through Intents, or imported with a user-entered entry price) ──
create table if not exists own_positions (
  user_id           uuid not null references users(id) on delete cascade,
  mint              text not null,
  quantity          numeric(40,0) not null check (quantity >= 0),
  cost_basis_usd    numeric(24,8) not null default 0,
  realized_pnl_usd  numeric(24,8) not null default 0,
  -- 'lens': cost from confirmed LENS executions; 'manual': entry price entered by the user.
  cost_source       text not null default 'lens' check (cost_source in ('lens', 'manual')),
  opened_at         timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (user_id, mint)
);

-- Realized PnL per user per UTC day across every source (drives the account daily-loss rule).
create table if not exists user_daily_pnl (
  user_id           uuid not null references users(id) on delete cascade,
  day               date not null,
  realized_pnl_usd  numeric(24,8) not null default 0,
  volume_usd        numeric(24,8) not null default 0,
  primary key (user_id, day)
);
insert into user_daily_pnl (user_id, day, realized_pnl_usd, volume_usd)
select f.follower_id, d.day, sum(d.realized_pnl_usd), sum(d.volume_usd)
from follow_daily_pnl d join follows f on f.id = d.follow_id
group by f.follower_id, d.day
on conflict (user_id, day) do nothing;

-- ── LENS Risk ──
create table if not exists risk_profiles (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references users(id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 40),
  trading_capital_usd  numeric(24,8) not null check (trading_capital_usd > 0),
  rules                jsonb not null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists trading_controls (
  user_id                  uuid primary key references users(id) on delete cascade,
  status                   text not null default 'active' check (status in ('active', 'paused', 'stopped')),
  status_reason            text,
  status_changed_at        timestamptz not null default now(),
  -- While paused, exit rules (risk-reducing sells) keep running unless this is false.
  exits_when_paused        boolean not null default true,
  active_profile_id        uuid references risk_profiles(id) on delete set null,
  peak_equity_usd          numeric(24,8),
  day                      date,
  day_unrealized_start_usd numeric(24,8),
  last_monitor_at          timestamptz
);

create table if not exists risk_events (
  id          bigserial primary key,
  user_id     uuid not null references users(id) on delete cascade,
  rule        text not null,
  action      text not null check (action in ('blocked', 'paused', 'stopped', 'resumed', 'alert')),
  source      text,
  ref_id      text,
  detail      text,
  created_at  timestamptz not null default now()
);
create index if not exists risk_events_user_idx on risk_events (user_id, created_at desc);

-- ── LENS Exit ──
do $$ begin
  create type exit_kind as enum ('take_profit', 'stop_loss', 'trailing_stop', 'ladder', 'gradual');
exception when duplicate_object then null; end $$;

create table if not exists exit_rules (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id) on delete cascade,
  -- Set for a mirrored position (sells settle to the follow, profit share applies); null for own positions.
  follow_id        uuid references follows(id) on delete cascade,
  mint             text not null,
  kind             exit_kind not null,
  config           jsonb not null,
  state            jsonb not null default '{}',
  output_mint      text not null default 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  max_slippage_bps integer check (max_slippage_bps between 1 and 5000),
  status           text not null default 'active'
                   check (status in ('active', 'triggered', 'completed', 'cancelled', 'disabled', 'failed')),
  attempts         smallint not null default 0,
  last_error       text,
  last_price_usd   numeric(36,18),
  last_checked_at  timestamptz,
  next_run_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  completed_at     timestamptz
);
create index if not exists exit_rules_live_idx on exit_rules (status) where status in ('active', 'triggered');
create index if not exists exit_rules_user_idx on exit_rules (user_id, created_at desc);

-- ── LENS Intent ──
create table if not exists intents (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id) on delete cascade,
  side             text not null check (side in ('buy', 'sell')),
  mint             text not null,
  quote_mint       text not null,
  amount_usd       numeric(24,8) check (amount_usd > 0),
  sell_pct         numeric(7,6) check (sell_pct > 0 and sell_pct <= 1),
  trigger          jsonb not null,
  conditions       jsonb not null default '{}',
  max_slippage_bps integer not null default 100 check (max_slippage_bps between 1 and 5000),
  status           text not null default 'active'
                   check (status in ('active', 'triggered', 'completed', 'expired', 'cancelled', 'failed')),
  runs_done        integer not null default 0,
  max_runs         integer check (max_runs > 0),
  next_run_at      timestamptz,
  expires_at       timestamptz,
  attempts         smallint not null default 0,
  last_error       text,
  last_price_usd   numeric(36,18),
  last_checked_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  completed_at     timestamptz,
  check ((side = 'buy' and amount_usd is not null) or (side = 'sell' and sell_pct is not null)),
  check (mint <> quote_mint)
);
create index if not exists intents_live_idx on intents (status, next_run_at) where status in ('active', 'triggered');
create index if not exists intents_user_idx on intents (user_id, created_at desc);

-- ── Execution links + duplicate protection ──
alter table copy_executions drop constraint if exists copy_exec_exit_fk;
alter table copy_executions add constraint copy_exec_exit_fk foreign key (exit_rule_id) references exit_rules(id) on delete set null;
alter table copy_executions drop constraint if exists copy_exec_intent_fk;
alter table copy_executions add constraint copy_exec_intent_fk foreign key (intent_id) references intents(id) on delete set null;
-- A trigger (ladder leg, gradual slice, intent run) yields at most one execution that is live or confirmed.
-- Expired, failed and skipped attempts don't count, so the rule can re-arm and fire again.
create unique index if not exists copy_exec_exit_trigger_uidx on copy_executions (exit_rule_id, trigger_key)
  where exit_rule_id is not null and status in ('awaiting_signature', 'submitted', 'confirmed');
create unique index if not exists copy_exec_intent_trigger_uidx on copy_executions (intent_id, trigger_key)
  where intent_id is not null and status in ('awaiting_signature', 'submitted', 'confirmed');
-- At most one unsigned or confirming execution per rule / intent.
create unique index if not exists copy_exec_exit_live_uidx on copy_executions (exit_rule_id)
  where exit_rule_id is not null and status in ('awaiting_signature', 'submitted');
create unique index if not exists copy_exec_intent_live_uidx on copy_executions (intent_id)
  where intent_id is not null and status in ('awaiting_signature', 'submitted');
