# Performance Metrics, Verification & Scoring

All metrics are computed by `packages/core/src/performance.ts` from a
wallet's classified swaps and external flows. The same code runs in the
indexer (live data) and in demo mode (synthetic data), so the methodology
shown to users is the methodology in production.

## Cost basis & PnL — FIFO lots

* Every buy (or the output leg of a token→token swap) opens a lot:
  `quantity`, `cost_usd`, `opened_at`.
* Every sell consumes lots oldest-first. For each consumed slice:
  `realized = proceeds_share − cost_share`, and holding time is recorded.
* **Realized PnL** = Σ realized over all sells.
* **Unrealized PnL** = Σ over open lots `(qty × current_price) − cost`.
  Open lots without a current price are excluded and reported as unpriced.
* **Total PnL** = realized + unrealized.
* Selling more than the tracked position (tokens that arrived by transfer,
  not by a recorded buy) — the untracked portion has unknown cost basis; it
  is excluded from realized PnL and counted in `untracked_sells`.

## Return — time-weighted

Wallets receive deposits and withdrawals; raw "value went up" is not
performance. LENS uses a **time-weighted return (TWR)**. The history is cut
into sub-periods at every external flow and at every UTC day end:

```
r_k   = V_before_next_cut / V_after_previous_cut − 1
index = Π (1 + r_k)                         total_return = index − 1
```

At a flow, the portfolio is valued just before the flow (closing the
sub-period) and again just after it (opening the next). Swaps are internal
and do not cut periods. `V` is the marked-to-market value of all tracked
holdings, **including SOL and stablecoins**, so total return reflects the
whole tracked portfolio (SOL price moves included), while realized/unrealized
PnL measure token trading only. Equity points
(`strategy_equity_points`) store the index at each day end.

## Other metrics

| Metric | Definition |
|---|---|
| Win rate | Share of **sell events** with realized PnL > 0 (excludes untracked sells). |
| Max drawdown | Largest peak-to-trough decline of the TWR index. |
| Avg holding time | Cost-weighted mean lot age at sale (USD cost basis as weight, so tokens with different unit scales are comparable). |
| Trading frequency | Swaps per week over strategy lifetime. |
| Token exposure | Current value share per token of tracked portfolio. |
| Strategy age | Time since first indexed swap. |

## Verification labels

| Label | Meaning | Listed publicly |
|---|---|---|
| `Verified on-chain` | Creator proved wallet ownership by signature, full history backfilled, ≥ 98 % of swaps priced. | Yes |
| `Partial data` | Ownership proved, history indexed, but > 2 % of swaps unpriced or > 10 % of signer-initiated transactions unclassifiable (`unsupported`). Metrics shown with a warning. | Yes, with warning |
| `Indexing` | Ownership proved, backfill in progress. Metrics hidden. | Yes, metrics hidden |
| `Unverified` | Ownership not proved. | **No** |

Every metric panel states its data window, number of swaps used, and number
excluded.

## Risk indicator (v1)

Deterministic, documented, and conservative — the highest triggered level
wins:

| Level | Any of |
|---|---|
| High | max drawdown ≥ 40 %, or largest single-token exposure ≥ 60 %, or typical (cost-weighted average) hold < 10 min |
| Medium | max drawdown ≥ 20 %, or largest exposure ≥ 35 %, or fewer than 30 trades |
| Low | otherwise |

## Consistency score (v1, `score_version = 1`)

Marketplace ranking is never by total profit alone. "Most consistent" uses:

```
score = 100 × ( 0.35 × positive_week_share
              + 0.25 × clamp(return / max(drawdown, 5%) / 3, 0, 1)
              + 0.20 × clamp(age_days / 180, 0, 1)
              + 0.20 × clamp(trade_count / 200, 0, 1) )
```

Inputs are stored with the snapshot so the score can be recomputed when the
formula changes (LENS REPUTATION will replace v1).

Past performance does not predict future results; the UI repeats this next
to every performance figure set.
