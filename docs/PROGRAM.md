# `programs/lens` — Anchor Program Design

Status: **design (M3).** Not yet implemented; this repository's sandbox has no
Solana/Anchor toolchain. Will be built and tested on localnet → devnet. **Not
for mainnet before an external audit.**

## Principles

* Minimal: only what must be enforceable on-chain lives here. Detection,
  sizing, quoting and analytics stay off-chain (see `ARCHITECTURE.md`).
* Per-follower segregation: one `CopyAccount` PDA per (follower, strategy).
  No pooled funds.
* Exit is unconditional: `withdraw` and `close` never check `Config.paused`.

## Accounts

| Account | Seeds | Fields |
|---|---|---|
| `Config` | `["config"]` | `admin` (multisig), `fee_bps` (≤ 50), `fee_treasury`, `paused`, `allowed_swap_programs: [Pubkey; 4]`, `executors: [Pubkey; 4]`, `global_deposit_cap`, `version` |
| `Strategy` | `["strategy", creator, strategy_id]` | `creator`, `source_wallet`, `status`, `created_at`, `bump` |
| `CopyAccount` | `["copy", follower, strategy]` | `follower`, `strategy`, `executor: Option<Pubkey>`, `status` (Active/Paused), `limits: Limits`, `day_start: i64`, `day_volume: u64`, `bump` |
| `Limits` (struct, versioned) | — | `max_trade_amount` (quote base units), `max_daily_volume`, `max_slippage_bps`, `allow_mints: [Pubkey; 8]` (empty = any), `deny_mints: [Pubkey; 8]` |

Token accounts are ATAs owned by the `CopyAccount` PDA.

## Instructions

| Instruction | Signer | Effect |
|---|---|---|
| `initialize_config` | admin | Create `Config`. |
| `update_config` | admin | Fees (bounded), allow-lists, pause. |
| `register_strategy` | creator **and** source wallet | Proves the creator controls the mirrored wallet. |
| `open_copy_account(limits, executor?)` | follower | Create PDA + ATAs. |
| `set_limits(limits)` / `set_executor(Option)` | follower | Update / revoke (None) executor. |
| `pause` / `resume` | follower | Toggle execution. |
| `withdraw(mint, amount)` | follower | Transfer from PDA ATA to follower. **Ignores pause flags.** |
| `close` | follower | Drain all ATAs to follower, close accounts, refund rent. |
| `execute_swap(in_amount, min_out, quote_out)` + remaining accounts | executor listed in `Config` **and** set on the CopyAccount | Checks status, caps, daily window, mint lists, CPI target ∈ allow-list, `min_out ≥ quote_out × (1 − max_slippage_bps)`; snapshots every PDA token balance, CPIs with PDA signer seeds, re-reads balances: input Δ ≤ `in_amount`, output Δ ≥ `min_out`, no other PDA balance decreased; transfers fee; emits `SwapExecuted`. |

## Tests required before devnet

* Unit/integration (anchor test, bankrun/litesvm): every instruction's happy
  path and each constraint violation.
* Adversarial: executor routes to a malicious program; route that drains a
  third PDA account; withdraw while paused; replay with stale daily window;
  arithmetic overflow at u64 bounds.
* Fuzzing of `execute_swap` limit logic.
