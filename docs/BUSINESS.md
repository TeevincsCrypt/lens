# Business Model & Fee Principles

The product must work — and be useful — without a token. **No LENS token is
part of this build.** A token may be considered only after real usage,
creators, copy volume and revenue exist, and only for concrete utility.

## Revenue streams (in order of introduction)

1. **Execution fee** — a small bps fee on copied trade input, charged by the
   program in automated mode and disclosed before every follow. Assisted-mode
   fee is shown in the transaction before signing.
2. **Creator subscriptions** — creators may charge a flat monthly fee to
   follow (LENS takes a share).
3. **Premium analytics** — deeper strategy analytics and comparisons.
4. **API / developer access** (LENS NETWORK).

## If performance fees are introduced

Rules that the accounting (`follows.high_water_mark_usd`, `fee_ledger`) is
designed to support:

* Charged only on **realized** profit, per follow, above a **high-water
  mark**.
* Losses must be recovered before any new performance fee (HWM never resets
  on loss).
* Withdrawals reduce the HWM pro-rata; deposits raise it by the deposit —
  so neither creates or destroys "profit".
* The same profit is never charged twice (`fee_ledger` unique per
  execution+kind; HWM monotonic).
* Fee terms are locked per follow at follow time; changes apply only to new
  follows.

LENS makes no performance guarantees, and all fee terms are shown before a
follower confirms.
