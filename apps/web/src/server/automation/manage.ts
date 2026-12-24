import 'server-only';
import {
  QUOTE_MINTS,
  STABLE_MINTS,
  firstRunAt,
  validateExitConfig,
  validateIntent,
  type ExitConfig,
  type IntentConditions,
  type IntentTrigger,
} from '@lens/core';
import type { Sql } from '@lens/db';
import { CopyError } from '../copy/build';
import { assetBalance } from '../copy/wallet';
import { currentPrices, tokenMeta } from '../market';
import { getActiveProfile } from '../risk/service';
import { createTriggeredExecution } from './monitor';

const MAX_RULES_PER_POSITION = 10;
const MAX_ACTIVE_INTENTS = 50;

async function positionOf(sql: Sql, userId: string, followId: string | null, mint: string) {
  if (followId) {
    const [p] = await sql<{ quantity: string; cost_basis_usd: string }[]>`
      select p.quantity, p.cost_basis_usd from follower_positions p join follows f on f.id = p.follow_id
      where p.follow_id = ${followId} and f.follower_id = ${userId} and p.mint = ${mint}`;
    return p ? { quantity: BigInt(p.quantity), cost: Number(p.cost_basis_usd) } : null;
  }
  const [p] = await sql<{ quantity: string; cost_basis_usd: string }[]>`
    select quantity, cost_basis_usd from own_positions where user_id = ${userId} and mint = ${mint}`;
  return p ? { quantity: BigInt(p.quantity), cost: Number(p.cost_basis_usd) } : null;
}

const usesEntry = (c: ExitConfig) =>
  c.kind === 'ladder' || ((c.kind === 'take_profit' || c.kind === 'stop_loss') && c.trigger.type === 'pct');

export async function createExitRule(
  sql: Sql,
  userId: string,
  b: { followId: string | null; mint: string; config: ExitConfig; outputMint: string; maxSlippageBps: number | null },
): Promise<string> {
  const invalid = validateExitConfig(b.config);
  if (invalid) throw new CopyError('invalid_rule', invalid, 400);
  if (!QUOTE_MINTS.has(b.outputMint) || b.outputMint === b.mint) throw new CopyError('invalid_output', 'Exits sell into SOL, USDC or USDT.', 400);
  const pos = await positionOf(sql, userId, b.followId, b.mint);
  if (!pos || pos.quantity <= 0n) {
    throw new CopyError('no_position', b.followId ? 'There is no open mirrored position in this token.' : 'Track this holding first: add it with your entry price.', 409);
  }
  if (usesEntry(b.config) && !(pos.cost > 0)) throw new CopyError('no_entry', 'This position has no entry price, so percentage targets cannot be used.', 409);
  const n = (await sql<{ n: number }[]>`
    select count(*)::int as n from exit_rules where user_id = ${userId} and mint = ${b.mint}
      and follow_id is not distinct from ${b.followId} and status in ('active', 'triggered', 'disabled')`)[0]?.n ?? 0;
  if (n >= MAX_RULES_PER_POSITION) throw new CopyError('too_many_rules', `A position can have at most ${MAX_RULES_PER_POSITION} exit rules.`, 409);
  const state = { baseQty: pos.quantity.toString() };
  const [row] = await sql<{ id: string }[]>`
    insert into exit_rules (user_id, follow_id, mint, kind, config, state, output_mint, max_slippage_bps, next_run_at)
    values (${userId}, ${b.followId}, ${b.mint}, ${b.config.kind}::exit_kind, ${sql.json(b.config as never)}, ${sql.json(state as never)},
            ${b.outputMint}, ${b.maxSlippageBps}, ${b.config.kind === 'gradual' ? new Date() : null})
    returning id`;
  await sql`insert into audit_log (actor_id, action, entity, entity_id, detail)
            values (${userId}, 'exit.created', 'exit_rule', ${row!.id}, ${sql.json({ ...b } as never)})`;
  return row!.id;
}

export async function updateExitRule(sql: Sql, userId: string, id: string, action: 'disable' | 'enable' | 'cancel', config?: ExitConfig) {
  if (config) {
    const invalid = validateExitConfig(config);
    if (invalid) throw new CopyError('invalid_rule', invalid, 400);
    const rows = await sql`update exit_rules set config = ${sql.json(config as never)}, attempts = 0, last_error = null, updated_at = now()
                           where id = ${id} and user_id = ${userId} and kind = ${config.kind}::exit_kind and status in ('active', 'disabled', 'failed')
                           returning id`;
    if (rows.length === 0) throw new CopyError('not_editable', 'This rule can’t be edited while its exit is in progress.', 409);
  }
  const next = { disable: 'disabled', enable: 'active', cancel: 'cancelled' }[action];
  const from = action === 'enable' ? ['disabled', 'failed'] : action === 'disable' ? ['active'] : ['active', 'disabled', 'failed', 'triggered'];
  const rows = await sql`update exit_rules set status = ${next}, attempts = case when ${action} = 'enable' then 0 else attempts end,
                           last_error = case when ${action} = 'enable' then null else last_error end, updated_at = now()
                         where id = ${id} and user_id = ${userId} and status = any(${from}) returning id`;
  if (rows.length === 0 && !config) throw new CopyError('not_applicable', 'That change doesn’t apply to this rule right now.', 409);
  if (action === 'cancel' || action === 'disable') {
    await sql`update copy_executions set status = 'expired', error_code = 'cancelled', updated_at = now()
              where exit_rule_id = ${id} and status = 'awaiting_signature'`;
  }
  await sql`insert into audit_log (actor_id, action, entity, entity_id) values (${userId}, ${'exit.' + action}, 'exit_rule', ${id})`;
}

export interface IntentInput {
  side: 'buy' | 'sell';
  mint: string;
  quoteMint: string;
  amountUsd: number | null;
  sellPct: number | null;
  trigger: IntentTrigger;
  conditions: IntentConditions;
  maxSlippageBps: number;
  maxRuns: number | null;
  expiresAt: string | null;
}

async function checkIntent(sql: Sql, userId: string, wallet: string, b: IntentInput) {
  const invalid = validateIntent({ side: b.side, trigger: b.trigger, conditions: b.conditions, amountUsd: b.amountUsd, sellPct: b.sellPct, maxRuns: b.maxRuns });
  if (invalid) throw new CopyError('invalid_intent', invalid, 400);
  if (!QUOTE_MINTS.has(b.quoteMint) || b.quoteMint === b.mint) throw new CopyError('invalid_quote', 'Pay with or receive SOL, USDC or USDT.', 400);
  if (b.mint === 'SOL' && !STABLE_MINTS.has(b.quoteMint)) throw new CopyError('invalid_quote', 'Trade SOL against USDC or USDT.', 400);
  const meta = (await tokenMeta(sql, [b.mint])).get(b.mint);
  if (!meta) throw new CopyError('unknown_token', 'LENS could not find this token.', 400);
  if (b.side === 'buy' && (!meta.supported || meta.riskFlags.includes('freeze_authority'))) {
    throw new CopyError('unsupported_token', 'This token is not supported for buys (too little liquidity, or its issuer can freeze accounts).', 400);
  }
  if (b.side === 'sell' && (await assetBalance(wallet, b.mint).catch(() => 0n)) <= 0n) {
    throw new CopyError('no_balance', 'Your wallet doesn’t hold this token.', 400);
  }
  if (b.side === 'buy') {
    const profile = await getActiveProfile(sql, userId);
    if (profile?.rules.maxTradeUsd.enabled && b.amountUsd! > profile.rules.maxTradeUsd.value) {
      throw new CopyError('account_max_trade', `$${b.amountUsd} is above your LENS Risk max trade size of $${profile.rules.maxTradeUsd.value}.`, 400);
    }
  }
  const now = Date.now();
  const first = firstRunAt(b.trigger, now);
  if (b.trigger.type === 'time' && first !== null && first <= now) throw new CopyError('in_past', 'Pick a time in the future.', 400);
  if (b.expiresAt && Date.parse(b.expiresAt) <= now) throw new CopyError('in_past', 'The expiry must be in the future.', 400);
  return first;
}

export async function createIntent(sql: Sql, userId: string, wallet: string, b: IntentInput): Promise<string> {
  const first = await checkIntent(sql, userId, wallet, b);
  const n = (await sql<{ n: number }[]>`
    select count(*)::int as n from intents where user_id = ${userId} and status in ('active', 'triggered')`)[0]?.n ?? 0;
  if (n >= MAX_ACTIVE_INTENTS) throw new CopyError('too_many_intents', `You can have at most ${MAX_ACTIVE_INTENTS} active intents.`, 409);
  const [row] = await sql<{ id: string }[]>`
    insert into intents (user_id, side, mint, quote_mint, amount_usd, sell_pct, trigger, conditions, max_slippage_bps, max_runs, next_run_at, expires_at)
    values (${userId}, ${b.side}, ${b.mint}, ${b.quoteMint}, ${b.amountUsd}, ${b.sellPct}, ${sql.json(b.trigger as never)},
            ${sql.json(b.conditions as never)}, ${b.maxSlippageBps}, ${b.trigger.type === 'recurring' ? b.maxRuns : null},
            ${first === null ? null : new Date(first)}, ${b.expiresAt ? new Date(b.expiresAt) : null})
    returning id`;
  await sql`insert into audit_log (actor_id, action, entity, entity_id, detail) values (${userId}, 'intent.created', 'intent', ${row!.id}, ${sql.json(b as never)})`;
  return row!.id;
}

/** Edit an intent that hasn't fired (or between recurring runs). */
export async function editIntent(sql: Sql, userId: string, wallet: string, id: string, b: IntentInput) {
  const first = await checkIntent(sql, userId, wallet, b);
  const rows = await sql`
    update intents set side = ${b.side}, mint = ${b.mint}, quote_mint = ${b.quoteMint}, amount_usd = ${b.amountUsd}, sell_pct = ${b.sellPct},
      trigger = ${sql.json(b.trigger as never)}, conditions = ${sql.json(b.conditions as never)}, max_slippage_bps = ${b.maxSlippageBps},
      max_runs = ${b.trigger.type === 'recurring' ? b.maxRuns : null}, next_run_at = ${first === null ? null : new Date(first)},
      expires_at = ${b.expiresAt ? new Date(b.expiresAt) : null}, attempts = 0, last_error = null, updated_at = now()
    where id = ${id} and user_id = ${userId} and status = 'active' returning id`;
  if (rows.length === 0) throw new CopyError('not_editable', 'Only active intents that aren’t mid-execution can be edited.', 409);
  await sql`insert into audit_log (actor_id, action, entity, entity_id) values (${userId}, 'intent.edited', 'intent', ${id})`;
}

export async function cancelIntent(sql: Sql, userId: string, id: string) {
  const rows = await sql`update intents set status = 'cancelled', updated_at = now()
                         where id = ${id} and user_id = ${userId} and status in ('active', 'triggered', 'failed') returning id`;
  if (rows.length === 0) throw new CopyError('not_applicable', 'This intent can no longer be cancelled.', 409);
  await sql`update copy_executions set status = 'expired', error_code = 'cancelled', updated_at = now()
            where intent_id = ${id} and status = 'awaiting_signature'`;
  await sql`insert into audit_log (actor_id, action, entity, entity_id) values (${userId}, 'intent.cancelled', 'intent', ${id})`;
}

/** Manual close: prepares a sell of pct of a position for the user to sign. Allowed even when trading is paused or stopped. */
export async function closePosition(sql: Sql, userId: string, b: { followId: string | null; mint: string; pct: number; outputMint: string }) {
  if (!QUOTE_MINTS.has(b.outputMint) || b.outputMint === b.mint) throw new CopyError('invalid_output', 'Sell into SOL, USDC or USDT.', 400);
  if (!(b.pct > 0 && b.pct <= 1)) throw new CopyError('invalid_amount', 'Choose between 1% and 100%.', 400);
  const pos = await positionOf(sql, userId, b.followId, b.mint);
  if (!pos || pos.quantity <= 0n) throw new CopyError('no_position', 'There is no open position to close.', 409);
  const [existing] = await sql<{ id: string }[]>`
    select id from copy_executions where user_id = ${userId} and source = 'manual' and input_mint = ${b.mint}
      and follow_id is not distinct from ${b.followId} and status in ('awaiting_signature', 'submitted') limit 1`;
  if (existing) return existing.id;
  const qty = b.pct >= 0.999_999 ? pos.quantity : (pos.quantity * BigInt(Math.floor(b.pct * 1_000_000))) / 1_000_000n;
  const meta = (await tokenMeta(sql, [b.mint])).get(b.mint);
  const price = (await currentPrices([b.mint])).get(b.mint) ?? null;
  const usd = price === null ? null : (Number(qty) / 10 ** (meta?.decimals ?? 0)) * price;
  const id = await createTriggeredExecution(sql, {
    userId, source: 'manual', followId: b.followId, triggerKey: null, side: 'sell', inputMint: b.mint, outputMint: b.outputMint,
    plannedUsd: usd, plannedIn: qty, triggerPrice: price, label: `manual close ${Math.round(b.pct * 100)}%`,
  });
  if (!id) throw new CopyError('busy', 'A close for this position is already waiting.', 409);
  return id;
}

/** Track a wallet holding LENS didn't buy, so exit rules can manage it. The entry price is the user's own figure. */
export async function importHolding(sql: Sql, userId: string, wallet: string, b: { mint: string; entryPriceUsd: number }) {
  if (QUOTE_MINTS.has(b.mint) && b.mint !== 'SOL') throw new CopyError('invalid_token', 'Stablecoins have nothing to exit.', 400);
  if (!(b.entryPriceUsd > 0)) throw new CopyError('invalid_price', 'Enter your average entry price.', 400);
  const bal = await assetBalance(wallet, b.mint).catch(() => 0n);
  if (bal <= 0n) throw new CopyError('no_balance', 'Your wallet doesn’t hold this token.', 400);
  const meta = (await tokenMeta(sql, [b.mint])).get(b.mint);
  if (!meta) throw new CopyError('unknown_token', 'LENS could not find this token.', 400);
  const [existing] = await sql<{ quantity: string }[]>`select quantity from own_positions where user_id = ${userId} and mint = ${b.mint}`;
  if (existing && BigInt(existing.quantity) > 0n) throw new CopyError('already_tracked', 'LENS already tracks this position.', 409);
  const cost = (Number(bal) / 10 ** meta.decimals) * b.entryPriceUsd;
  await sql`
    insert into own_positions (user_id, mint, quantity, cost_basis_usd, realized_pnl_usd, cost_source, opened_at, updated_at)
    values (${userId}, ${b.mint}, ${bal.toString()}, ${cost}, 0, 'manual', now(), now())
    on conflict (user_id, mint) do update set quantity = excluded.quantity, cost_basis_usd = excluded.cost_basis_usd,
      cost_source = 'manual', opened_at = now(), updated_at = now()`;
  await sql`insert into audit_log (actor_id, action, entity, entity_id, detail)
            values (${userId}, 'position.imported', 'own_position', ${b.mint}, ${sql.json({ qty: bal.toString(), entry: b.entryPriceUsd } as never)})`;
}
