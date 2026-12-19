# Transaction Indexing & Swap Identification

Status: **design + classifier implemented in `@lens/core` (M1); ingestion service is M2.**

## 1. What gets indexed

Only wallets whose owner has **opted in** by creating a strategy and proving
ownership with a signed message. LENS does not scrape or list arbitrary
wallets.

## 2. Ingestion paths

| Path | Purpose | Mechanism |
|---|---|---|
| Live | Low-latency detection for copy signals | Provider webhook (Helius "enhanced"/raw) or Yellowstone gRPC subscription on account-include = creator wallets, commitment `confirmed` |
| Backfill | Historical performance | `getSignaturesForAddress` (paged, `before=` cursor) → `getTransaction(maxSupportedTransactionVersion: 0, jsonParsed)` |
| Reconcile | Catch gaps from dropped webhooks | Every N minutes, page signatures *after* `wallet_index_state.newest_signature` and ingest anything missing |

All three paths write through the **same** idempotent function:
`ingest(signature, wallet)` → `INSERT … ON CONFLICT (signature, wallet_address) DO NOTHING`.
Duplicate webhook deliveries, overlapping backfill pages and reconcile passes
therefore cannot double-count trades or double-emit signals (`copy_signals`
is unique on `(source, swap_id)`).

Copy signals are only emitted from the **live** and **reconcile** paths and
only if `now - block_time <= signal_max_age` (default 30 s, then per-follower
`max_signal_age_seconds` is applied again at execution time). Backfilled
trades update analytics but never trigger copies.

Commitment: signals are emitted at `confirmed`. A finalisation check runs
later; a signal whose source transaction is dropped by a fork is marked and
any still-pending executions for it are expired.

## 3. Swap classification (balance-delta method)

Implemented: `packages/core/src/classify.ts`.

Instead of decoding each DEX's instruction format, LENS computes the wallet's
**net change per asset** from the transaction metadata:

```
for each mint: delta = Σ postTokenBalances[owner=wallet] − Σ preTokenBalances[owner=wallet]
SOL delta     = (postBalances[i] − preBalances[i]) + fee (if wallet paid it)
               − rent paid for token accounts the wallet created/closed in the tx
wSOL and native SOL are merged into one "SOL" asset.
```

Rules (classifier version 1):

1. Transaction failed (`meta.err != null`) → `failed`.
2. Wallet is not a signer → never a swap (prevents someone "sending" the
   creator tokens to fake trades). Incoming value → `transfer_in`.
3. After netting dust (|Δ| below a per-asset threshold) and rent:
   * exactly **one asset decreased and one asset increased** → candidate swap;
   * only decreases → `transfer_out`; only increases → `transfer_in`;
   * anything else (2-in/1-out = LP deposit, 1-in/2-out = LP withdraw,
     multi-leg) → `unsupported` with a reason.
4. A candidate swap must have invoked at least one **known swap program**
   (Jupiter, Raydium AMM/CLMM/CPMM, Orca Whirlpool, Meteora DLMM/DAMM,
   Phoenix, Lifinity, Pump.fun AMM …). Otherwise → `unsupported`
   (`reason = 'no_known_swap_program'`). The list lives in
   `core/src/programs.ts` and is versioned with the classifier.
5. Side: if one leg is a quote asset (SOL, USDC, USDT) the trade is a `buy`
   (quote → token) or `sell` (token → quote); token→token is `swap`.

Re-classification: raw transactions are retained (`indexed_transactions.raw`)
so bumping `classifier_ver` can re-derive swaps without re-fetching.

## 4. Pricing

Each swap needs a USD value at execution time:

1. If one leg is USDC/USDT → that leg's amount (stable assumed $1; depeg
   monitoring is a TODO).
2. If one leg is SOL → SOL amount × SOL/USD at `block_time` (Pyth historical
   or provider price API).
3. Token→token → value of whichever leg has a reliable price; else
   `usd_value = null`.

Unpriced swaps are **never** silently dropped or guessed. They increment
`strategy_metrics.unpriced_trades`, which drives the `partial` verification
label.

## 5. Analytics recompute

After each ingest batch for a wallet, the indexer replays the wallet's swaps
through `@lens/core` (`computePerformance`) and upserts `strategy_metrics`,
`strategy_positions` and `strategy_equity_points`. Replay is deterministic, so
recomputation is always safe. See [`METRICS.md`](./METRICS.md).

## 6. Non-trading activity

Transfers in/out are treated as **external cash flows** — they change
portfolio value but not performance (time-weighted return neutralises them).
Staking, NFT activity, LP actions and anything unclassifiable are recorded as
`unsupported` and never copied.

## 7. Failure handling

* RPC errors: exponential backoff; `wallet_index_state.error_count/last_error`.
* Webhook auth: HMAC/secret header verified before processing.
* Provider outage: reconcile loop closes the gap when it returns; late swaps
  update analytics but are too old to emit signals.
