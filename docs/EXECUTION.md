# Copy Execution, Authorization & Sizing

Status: **sizing model + pre-trade risk rules implemented and tested in
`@lens/core` (M1). Execution service and on-chain program are M3.**

## 1. Authorization model (least privilege)

LENS never holds seed phrases or private keys. Two execution modes:

### Assisted mode (ships first)

The follower's own wallet signs every copied trade. LENS detects, sizes,
quotes, simulates and delivers an unsigned transaction (in-app + push). If
the follower does not sign before `max_signal_age_seconds`, the execution
expires. **No delegated authority exists.** This is what the private beta
uses while the program is built and audited.

### Automated mode — per-follower Copy Account

| Option considered | Verdict |
|---|---|
| Ask for the user's private key / session key with full authority | Rejected: custody of user keys. |
| SPL `approve` a delegate on the follower's token accounts | Rejected: the delegate can `transfer` approved tokens **anywhere**; one delegate per token account; does not cover the swap output account. |
| Smart-wallet spending limits (e.g. multisig spending-limit features) | Rejected for v1: limits cover transfers, not swap semantics. |
| **Program-owned, per-follower Copy Account with constrained `execute_swap`** | **Chosen.** |

How it works:

* `open_copy_account(strategy, limits, executor)` — follower signs; creates
  PDA `["copy", follower, strategy]`. One account per follower per strategy.
  Funds are **never commingled** between followers.
* `deposit` — follower moves allocation into token accounts owned by the PDA.
* `execute_swap(in_amount, min_out, route_accounts…)` — callable **only** by
  the authorised executor key. The program:
  1. rejects if account or protocol is paused, or executor revoked;
  2. checks `in_amount ≤ max_trade_amount` and rolling 24 h volume ≤
     `max_daily_volume`;
  3. checks input/output mints against the follower's allow/deny list;
  4. checks the CPI target is an allow-listed swap program;
  5. snapshots PDA token balances, CPIs the route with the PDA as signer,
     re-reads balances, and requires: input decreased by ≤ `in_amount`, output
     increased by ≥ `min_out`, **no other PDA token account decreased**;
  6. charges the execution fee (bps of input, capped) to the fee treasury;
  7. emits an event.
* `withdraw(mint, amount)` — follower only. **Always allowed**, including when
  the account or the whole protocol is paused.
* `set_limits`, `pause`, `resume` — follower only.
* `revoke_executor` / `close` — follower only; `close` drains every token
  account back to the follower and closes the PDA (rent refunded).

Residual trust (documented, not hidden): the program can bound *how much* and
*where*, but it cannot know the fair price of a long-tail token without an
oracle. A malicious or compromised executor could therefore choose a poor
`min_out` within the follower's slippage tolerance. Mitigations: executor
keys in KMS with per-key rate limits, `min_out` derived from an independent
quote and logged, realised-vs-quoted slippage monitoring with automatic
executor suspension, oracle price bands for tokens that have Pyth feeds (M4),
and follower-set `max_slippage_bps` enforced on-chain relative to the
quote attached to the transaction.

## 2. Pipeline

```
copy_signal (from indexer)
  └─ fan-out: one copy_execution row per ACTIVE follow  (unique signal_id+follow_id)
       └─ worker claims row  (FOR UPDATE SKIP LOCKED, lease 30 s)
            1. freshness        signal age ≤ follower.max_signal_age_seconds      → else skipped:stale_signal
            2. token checks     supported, allow/deny list, liquidity ≥ min       → else skipped:<rule>
            3. sizing           core.sizeTrade(...)                               → else skipped:below_minimum …
            4. risk rules       core.evaluateRisk(...) (daily loss, exposure,
                                drawdown auto-pause, balance)                     → else skipped / follow auto-paused
            5. quote            Jupiter /quote (slippageBps = follower max)
            6. price impact     quote.priceImpact ≤ max_slippage                  → else skipped:price_impact
            7. build tx         assisted: follower as signer
                                automated: execute_swap with PDA + route
            8. simulate         simulateTransaction; parse logs               → else failed:simulation
            9. submit           automated: send + confirm (priority fee,
                                blockhash expiry); assisted: awaiting_signature
           10. record           actual in/out from confirmed tx balance deltas,
                                realized slippage, fees; update follower_positions
           11. notify           notifications row (+ push/email per preferences)
```

Failure semantics:

| Case | Handling |
|---|---|
| Duplicate signal | Unique `(source, swap_id)` on signals; unique `(signal_id, follow_id)` on executions. |
| Worker crash mid-flight | Lease expires; another worker re-claims. Before re-submitting, it checks whether the stored `signature` landed (prevents double-send). |
| Blockhash expired / not landed | Re-quote and retry up to 2 attempts while signal is still fresh; then `expired`. |
| Partial fill | Spot swaps via Jupiter are atomic: either the whole route executes or it reverts. "Partial" therefore means *we sized down* (balance, exposure cap); the recorded planned vs actual amounts make this visible. |
| Slippage exceeded | Transaction reverts on-chain (`min_out`), recorded as `failed:slippage`. |
| Insufficient balance | Size down to available balance if ≥ min trade; else `skipped:insufficient_balance`. |
| Unsupported token | `skipped:unsupported_token`. |
| Creator activity that isn't a swap | Never produces a signal (see `INDEXING.md`). |
| Delayed detection | Stale signals are skipped, never "caught up" at a worse price. |

The follower's risk settings always override the creator's activity.

## 3. Sizing model

Implemented: `packages/core/src/sizing.ts`. Applied identically for every
follower and documented in the follow flow UI.

### Buys

| Model | Raw size |
|---|---|
| `proportional` (default) | `creator_trade_usd / creator_portfolio_usd × follower_allocation_usd` |
| `fixed_amount` | `sizing_param` USD per copied buy |
| `fixed_pct` | `sizing_param × follower_allocation_usd` per copied buy |

Then, in this order:

1. `size = min(size, max_trade_usd)`
2. `size = min(size, available_quote_balance_usd)`
3. `size = min(size, max_token_exposure_pct × allocation − current_exposure_in_token)`
4. If `size < min_trade_usd` → **skip** (we never round *up* past what the
   follower allowed).

Example (from the product brief): creator portfolio $10,000 buys $1,000
(10 %). Follower allocated $500 → raw size $50. With `max_trade_usd = 40`
the follower buys $40.

If `creator_portfolio_usd` is unknown or zero the proportional model cannot
be applied safely → `skipped:creator_portfolio_unknown` (we do not guess).

### Sells

Sells mirror the **fraction of position** the creator sold, not a USD amount:

```
fraction = creator_qty_sold / creator_qty_held_before_sell     (clamped to (0, 1])
follower_sell_qty = fraction × follower_position_qty
```

* Creator exits 100 % → follower exits 100 % of their LENS-acquired position.
* If the follower holds none of the token (e.g. the buy was skipped) → skip.
* Sells are **not** subject to `min_trade_usd` when they close the position
  (otherwise dust would be stranded); partial sells below the minimum are
  skipped.
* Sells are never blocked by exposure or daily-loss rules — reducing risk is
  always allowed.

### Token→token swaps

Treated as a sell of the input token (fractional, as above) followed by a buy
of the output token sized at the proceeds. Executed as a single routed swap.

## 4. Risk rules (pre-trade)

Implemented: `packages/core/src/risk.ts`. Each rule is a pure function that
returns `ok`, `skip(reason)` or `pause(reason)`:

| Rule | Effect |
|---|---|
| Follow not active | skip |
| Signal too old | skip |
| Token on denylist / not on allowlist / unsupported | skip |
| Token liquidity < `min_liquidity_usd` | skip |
| Quote price impact > `max_slippage_bps` | skip |
| Today's realized loss ≥ `max_daily_loss_usd` (buys only) | skip |
| Follow drawdown from peak ≥ `max_drawdown_pct` | **pause follow** + notify |

Risk controls reduce exposure to specific failure modes. They are **not** a
guarantee against loss, and the UI says so wherever they are configured.
