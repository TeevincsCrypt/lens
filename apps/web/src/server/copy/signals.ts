import 'server-only';
import { STABLE_MINTS, evaluateRisk, sizeBuy, sizeSell, type RiskSettings, type SizingModel } from '@lens/core';
import type { Sql } from '@lens/db';
import { COPY_SIGNING_WINDOW_SECONDS } from '@/lib/config';
import type { NewSwap } from '../indexer/process';
import { refreshTokens } from '../indexer/tokens';
import { getPrices } from '../solana/jupiter';
import { assetBalance, walletValueUsd } from './wallet';
import { checkAccountRisk, riskSnapshot } from '../risk/service';

/** Swaps older than this when detected never become copy signals (we don't chase). */
const MAX_SIGNAL_LAG_MS = 10 * 60_000;
/** SOL kept back for network fees and token-account rent when a buy is paid in SOL. */
const SOL_RESERVE_LAMPORTS = 15_000_000n;

const ui = (raw: bigint | string, decimals: number) => Number(raw) / 10 ** decimals;

/** Turn a creator's new swap into a copy signal and fan it out to active followers. */
export async function onNewSwap(sql: Sql, strategyId: string, swap: NewSwap): Promise<string | null> {
  if (swap.side === 'swap') return null; // token→token and quote→quote trades are not copied in v1
  if (Date.now() - swap.blockTime.getTime() > MAX_SIGNAL_LAG_MS) return null;
  const creatorPortfolio = swap.side === 'buy' ? await walletValueUsd(swap.wallet) : null;
  const sellFraction =
    swap.side === 'sell' && swap.inputBalanceBefore > 0n ? Math.min(1, Number(swap.inputAmount) / Number(swap.inputBalanceBefore)) : null;
  const rows = await sql<{ id: string }[]>`
    insert into copy_signals (source, strategy_id, swap_id, side, input_mint, output_mint, creator_trade_usd, creator_portfolio_usd, creator_sell_fraction, chain_time)
    values ('copy', ${strategyId}, ${swap.id}, ${swap.side}::trade_side, ${swap.inputMint}, ${swap.outputMint}, ${swap.usdValue},
            ${creatorPortfolio}, ${sellFraction}, ${swap.blockTime})
    on conflict (source, swap_id) do nothing returning id`;
  if (rows.length === 0) return null;
  await fanOut(sql, rows[0]!.id);
  return rows[0]!.id;
}

interface FollowCtx {
  id: string;
  status: 'pending_authorization' | 'active' | 'paused' | 'stopped';
  allocation_usd: string;
  sizing: 'proportional' | 'fixed_amount' | 'fixed_pct';
  sizing_param: string | null;
  realized_pnl_usd: string;
  follower_id: string;
  follower_wallet: string;
  max_trade_usd: string;
  min_trade_usd: string;
  max_daily_loss_usd: string | null;
  max_token_exposure_pct: string;
  max_slippage_bps: number;
  min_liquidity_usd: string;
  max_drawdown_pct: string | null;
  max_signal_age_seconds: number;
  token_allowlist: string[] | null;
  token_denylist: string[];
}

export function riskSettingsOf(f: FollowCtx): RiskSettings {
  return {
    maxTradeUsd: Number(f.max_trade_usd),
    minTradeUsd: Number(f.min_trade_usd),
    maxDailyLossUsd: f.max_daily_loss_usd === null ? null : Number(f.max_daily_loss_usd),
    maxTokenExposurePct: Number(f.max_token_exposure_pct),
    maxSlippageBps: f.max_slippage_bps,
    minLiquidityUsd: Number(f.min_liquidity_usd),
    maxDrawdownPct: f.max_drawdown_pct === null ? null : Number(f.max_drawdown_pct),
    maxSignalAgeSeconds: f.max_signal_age_seconds,
    tokenAllowlist: f.token_allowlist,
    tokenDenylist: f.token_denylist,
  };
}

const SKIP_TEXT: Record<string, string> = {
  creator_portfolio_unknown: 'creator_portfolio_unknown',
  insufficient_balance: 'insufficient_balance',
  exposure_limit_reached: 'exposure_limit_reached',
  below_minimum: 'below_minimum',
  no_position: 'no_position',
  invalid_signal: 'invalid_signal',
  invalid_settings: 'invalid_settings',
};

export async function fanOut(sql: Sql, signalId: string) {
  const [sig] = await sql<
    {
      id: string; strategy_id: string; side: 'buy' | 'sell'; input_mint: string; output_mint: string; chain_time: Date;
      creator_trade_usd: string | null; creator_portfolio_usd: string | null; creator_sell_fraction: string | null;
      input_amount: string; in_dec: number;
    }[]
  >`
    select c.*, s.input_amount, coalesce(t.decimals, 0) as in_dec
    from copy_signals c join swaps s on s.id = c.swap_id left join tokens t on t.mint = c.input_mint
    where c.id = ${signalId}`;
  if (!sig) return;
  const token = sig.side === 'buy' ? sig.output_mint : sig.input_mint;
  const quote = sig.side === 'buy' ? sig.input_mint : sig.output_mint;
  await refreshTokens(sql, [token]);
  const [tok] = await sql<{ is_supported: boolean; liquidity_usd: string | null; decimals: number }[]>`
    select is_supported, liquidity_usd, decimals from tokens where mint = ${token}`;
  const [qtok] = await sql<{ decimals: number }[]>`select decimals from tokens where mint = ${quote}`;
  let prices = new Map<string, number>();
  try {
    prices = await getPrices([token, quote].filter((m) => !STABLE_MINTS.has(m)));
  } catch {
    /* sizing that needs a price will skip with a reason */
  }
  const priceOf = (m: string) => (STABLE_MINTS.has(m) ? 1 : prices.get(m) ?? null);

  const follows = await sql<FollowCtx[]>`
    select f.id, f.status, f.allocation_usd, f.sizing, f.sizing_param, f.realized_pnl_usd, f.follower_id,
           u.wallet_address as follower_wallet, r.*
    from follows f join users u on u.id = f.follower_id join risk_settings r on r.follow_id = f.id
    where f.strategy_id = ${sig.strategy_id} and f.status = 'active'`;

  for (const f of follows) {
    const settings = riskSettingsOf(f);
    // LENS Risk: account-wide limits sit on top of this follow's own limits (the stricter wins).
    const snap = await riskSnapshot(sql, f.follower_id).catch(() => null);
    const acct = snap?.profile?.rules;
    if (acct?.maxTradeUsd.enabled) settings.maxTradeUsd = Math.min(settings.maxTradeUsd, acct.maxTradeUsd.value);
    if (acct?.maxSlippageBps.enabled) settings.maxSlippageBps = Math.min(settings.maxSlippageBps, acct.maxSlippageBps.value);
    if (settings.minTradeUsd > settings.maxTradeUsd) settings.minTradeUsd = settings.maxTradeUsd;
    const allocation = Number(f.allocation_usd);
    const [pos] = await sql<{ quantity: string; cost_basis_usd: string }[]>`
      select quantity, cost_basis_usd from follower_positions where follow_id = ${f.id} and mint = ${token}`;
    const [daily] = await sql<{ realized_pnl_usd: string }[]>`
      select realized_pnl_usd from follow_daily_pnl where follow_id = ${f.id} and day = current_date`;
    const realized = Number(f.realized_pnl_usd);
    const decision = evaluateRisk(settings, {
      followStatus: f.status,
      side: sig.side,
      tokenMint: token,
      tokenSupported: Boolean(tok?.is_supported),
      tokenLiquidityUsd: tok?.liquidity_usd === null || tok?.liquidity_usd === undefined ? null : Number(tok.liquidity_usd),
      signalAgeSeconds: Math.max(0, Math.round((Date.now() - sig.chain_time.getTime()) / 1000)),
      todayRealizedPnlUsd: daily ? Number(daily.realized_pnl_usd) : 0,
      // Drawdown proxy: realized loss as a share of allocation (open positions are marked on the dashboard).
      currentDrawdownPct: Math.max(0, -realized / allocation),
      priceImpactBps: null,
    });

    let status: 'awaiting_signature' | 'skipped' = 'skipped';
    let skipReason: string | null = null;
    let plannedUsd: number | null = null;
    let plannedIn: bigint | null = null;
    let sellFraction: number | null = null;

    if (decision.decision === 'pause') {
      skipReason = decision.rule;
      await sql`update follows set status = 'paused', paused_at = now(), pause_reason = ${decision.rule + ': ' + decision.detail} where id = ${f.id}`;
      await notify(sql, f.follower_id, 'auto_paused', { followId: f.id, rule: decision.rule, detail: decision.detail });
    } else if (decision.decision === 'skip') {
      skipReason = decision.rule;
    } else if (sig.side === 'buy') {
      const model: SizingModel =
        f.sizing === 'proportional' ? { kind: 'proportional' } : f.sizing === 'fixed_amount' ? { kind: 'fixed_amount', usd: Number(f.sizing_param) } : { kind: 'fixed_pct', pct: Number(f.sizing_param) };
      const qp = priceOf(quote);
      let available = 0;
      if (qp !== null) {
        let bal = await assetBalance(f.follower_wallet, quote).catch(() => 0n);
        if (quote === 'SOL') bal = bal > SOL_RESERVE_LAMPORTS ? bal - SOL_RESERVE_LAMPORTS : 0n;
        available = ui(bal, qtok?.decimals ?? 9) * qp;
      }
      const tp = priceOf(token);
      const exposure = pos ? (tp !== null ? ui(pos.quantity, tok?.decimals ?? 0) * tp : Number(pos.cost_basis_usd)) : 0;
      const r = sizeBuy(
        { creatorTradeUsd: sig.creator_trade_usd === null ? 0 : Number(sig.creator_trade_usd), creatorPortfolioUsd: sig.creator_portfolio_usd === null ? null : Number(sig.creator_portfolio_usd) },
        {
          allocationUsd: allocation,
          model,
          maxTradeUsd: settings.maxTradeUsd,
          minTradeUsd: settings.minTradeUsd,
          maxTokenExposurePct: settings.maxTokenExposurePct,
          availableQuoteUsd: available,
          currentTokenExposureUsd: exposure,
        },
      );
      if (r.action === 'buy') {
        status = 'awaiting_signature';
        plannedUsd = r.usd;
      } else skipReason = SKIP_TEXT[r.reason] ?? r.reason;
    } else {
      const followerQty = pos ? BigInt(pos.quantity) : 0n;
      const r = sizeSell(
        { creatorQtySold: Number(sig.creator_sell_fraction ?? 0), creatorQtyBefore: 1 },
        { followerQty: ui(followerQty, tok?.decimals ?? 0), priceUsd: priceOf(token), minTradeUsd: settings.minTradeUsd },
      );
      if (r.action === 'sell') {
        status = 'awaiting_signature';
        sellFraction = r.fraction;
        plannedIn = r.closesPosition ? followerQty : BigInt(Math.floor(Number(followerQty) * r.fraction));
        const tp = priceOf(token);
        plannedUsd = tp !== null ? ui(plannedIn, tok?.decimals ?? 0) * tp : null;
      } else skipReason = SKIP_TEXT[r.reason] ?? r.reason;
    }

    if (status === 'awaiting_signature' && snap) {
      const d = await checkAccountRisk(sql, f.follower_id, {
        source: 'mirror', side: sig.side, tokenMint: token, tradeUsd: plannedUsd, priceImpactBps: null, refId: sig.id,
      }, snap);
      if (d.decision !== 'ok') {
        status = 'skipped';
        skipReason = d.rule;
      }
    }

    const inserted = await sql<{ id: string }[]>`
      insert into copy_executions (user_id, source, signal_id, follow_id, status, skip_reason, input_mint, output_mint, side, planned_usd,
        planned_in_amount, sell_fraction, expires_at)
      values (${f.follower_id}, 'mirror', ${sig.id}, ${f.id}, ${status}::execution_status, ${skipReason}, ${sig.input_mint}, ${sig.output_mint},
        ${sig.side}::trade_side, ${plannedUsd}, ${plannedIn === null ? null : plannedIn.toString()}, ${sellFraction},
        ${status === 'awaiting_signature' ? new Date(Date.now() + COPY_SIGNING_WINDOW_SECONDS * 1000) : null})
      on conflict (signal_id, follow_id) do nothing returning id`;
    if (inserted[0] && status === 'awaiting_signature') {
      await notify(sql, f.follower_id, 'copy_ready', { executionId: inserted[0].id, side: sig.side, plannedUsd });
    }
  }
  await sql`update copy_signals set fanned_out_at = now() where id = ${signalId}`;
}

export async function notify(sql: Sql, userId: string, kind: string, payload: Record<string, unknown>) {
  await sql`insert into notifications (user_id, kind, payload) values (${userId}, ${kind}, ${sql.json(payload as never)})`;
}
