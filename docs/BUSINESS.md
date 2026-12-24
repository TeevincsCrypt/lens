# Business Model & Fee Principles

The product must work — and be useful — without a token. **No LENS token is
part of this build.** A token may be considered only after real usage,
creators, copy volume and revenue exist, and only for concrete utility.

## Profit share (implemented, assisted mode)

On every copied **sell** that realizes profit for a follower:

| Recipient | Share of realized profit | Paid to |
|---|---|---|
| Strategy creator | **0.7%** (70 bps) | the strategy's wallet (`follows.creator_payout_wallet`) |
| LENS | **0.3%** (30 bps) | `LENS_TREASURY_WALLET` (`follows.platform_payout_wallet`) |

Rules (`packages/core/src/fees.ts`, `apps/web/src/server/copy/build.ts`):

* **Realized profit only.** Buys, deposits, allocations and losing sells are
  never charged.
* **High-water mark per follow.** `follows.realized_pnl_usd` is the running
  total of realized copy PnL. A fee is due only on the part of that total above
  `follows.high_water_mark_usd`, which then moves up to the new total. Losses
  must be recovered before anything is charged again; the HWM never decreases,
  so the same profit is never charged twice.
* **Conservative base.** Trade profit = the quote's guaranteed minimum output
  (after the follower's slippage cap), valued at the current price, minus the
  average cost of the tokens sold. The actual fill is usually better; that
  extra profit stays above the HWM and is only charged if a later sell realizes
  profit.
* **Paid in the trade's own transaction.** The amounts are computed before
  signing and added as SOL / USDC / USDT transfers in the same transaction as
  the swap, so the follower's wallet shows them. The server refuses a signed
  transaction that drops or changes them. Only sells into SOL, USDC or USDT
  carry a fee. Fees under $0.01 in total are not charged (and don't move the HWM).
* **One prepared plan per follow** at a time, and no new plan while a previous
  copy is still confirming, so two sells can't both charge the same profit.
* **Locked terms.** Basis points and payout wallets are stored on the follow
  when it is created and can't be raised for that follow.
* **Ledger.** Each confirmed fee writes two `fee_ledger` rows (creator,
  platform) with the profit base, amount, USD value and transaction signature.

Caveats, stated wherever fees are shown:

* The calculation runs off-chain on LENS servers. It is **not enforced by an
  on-chain program and has not been externally audited.**
* When a recipient doesn't yet have a USDC/USDT account, the follower's
  transaction creates it (about 0.002 SOL of rent, paid by the follower).
* Performance-based fees on copy trading may be regulated in some
  jurisdictions; get legal advice before a public launch.

## Later revenue streams (not built)

1. **Creator subscriptions** — optional flat monthly fee to follow.
2. **Premium analytics** — deeper strategy analytics and comparisons.
3. **API / developer access** (LENS NETWORK).

LENS makes no performance guarantees, and all fee terms are shown before a
follower confirms.
