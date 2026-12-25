-- Bumped by every confirmed trade on a follow. A prepared sell records the value its profit
-- share was computed from; submit refuses the sell if it changed (same profit charged twice).
alter table follows add column if not exists basis_version bigint not null default 0;
