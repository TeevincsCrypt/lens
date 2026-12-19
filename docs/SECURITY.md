# Security Model & Threat Analysis

## Principles

1. **Never custody keys.** No seed phrases, no private keys, no "import
   wallet". Login is a message signature that cannot move funds.
2. **Least privilege.** The executor can only do one thing (constrained
   swap inside a follower's own Copy Account); the web app holds no signing
   keys at all.
3. **Exit is always open.** Follower withdraw/close never depends on LENS
   infrastructure being up or the protocol being unpaused.
4. **Honest labelling.** Demo data is labelled; unverified data is labelled;
   off-chain features are not described as on-chain.

## Threat model

| # | Threat | Impact | Mitigation | Status |
|---|---|---|---|---|
| T1 | Executor key compromised | Attacker trades follower funds | On-chain caps (per-trade, daily), output must stay in follower PDA, allow-listed CPI targets, follower can revoke; key in KMS; anomaly-based auto-suspend of executor via `Config.paused_executors` | Design (M3) |
| T2 | Executor sets bad `min_out` (sandwich / price manipulation) | Value leak within slippage tolerance | Follower `max_slippage_bps` enforced on-chain vs attached quote; independent quote check; oracle bands for majors; realised-slippage monitoring | Design (M3/M4) |
| T3 | Malicious CPI route drains other PDA accounts | Loss of follower funds | Post-CPI balance check on **all** PDA token accounts, not just in/out | Design (M3) |
| T4 | Creator front-runs followers (buy → followers pump → creator sells) | Followers buy higher | Signal age limit, price-impact limit, min liquidity, disclosure; detection of creator-sells-into-followers pattern feeds reputation | Partial (rules in core) |
| T5 | Fake performance via self-transfers / wash trades | Misleading marketplace | Only signer-initiated swaps through known programs count; transfers are flows (TWR-neutral); wash-trade heuristics (M2) | Classifier implemented |
| T6 | Someone lists a wallet they don't own | Impersonation | Strategy creation requires a SIWS signature from that wallet | Implemented (auth) |
| T7 | SIWS replay | Session hijack | Single-use nonce, 5 min expiry, domain bound in message | Implemented |
| T8 | Session theft (XSS/CSRF) | Account actions as user | HttpOnly+Secure+SameSite cookie; no `dangerouslySetInnerHTML`; state-changing routes POST-only with origin check; CSP headers | Implemented (cookie, origin check, headers) |
| T9 | Duplicate/delayed events cause double trades | Over-exposure | DB uniqueness on signals and executions; landed-signature check before resubmit; stale signal skip | Schema implemented |
| T10 | Secrets leak | Varies | `.env*` git-ignored; only `NEXT_PUBLIC_*` reach the browser; executor secrets isolated in their own service | Implemented |
| T11 | Malicious token (freeze authority, transfer hooks, honeypot) | Follower can't sell | Token supported-list with risk flags; Token-2022 extensions with transfer hooks unsupported in v1; sell simulation before buy (M3) | Design |
| T12 | Upgrade authority abuse on program | Rug of program logic | Upgrade authority on a multisig with timelock; publish verifiable build | Design |
| T13 | DB compromise | Metadata leak; no fund loss (no keys in DB) | Least-privilege DB roles per service; RLS if exposed via Supabase client | Design |

## Program security checklist (before any mainnet deploy)

- [ ] All accounts validated (owner, seeds, bump, `has_one`).
- [ ] Arithmetic with checked ops; amounts u64; bps ≤ 10 000.
- [ ] CPI target allow-list; no arbitrary invoke.
- [ ] Post-CPI balance invariants on every PDA token account.
- [ ] Withdraw/close have no dependency on `Config.paused`.
- [ ] Fuzz tests (trident) + property tests on limits.
- [ ] External audit by a firm with Solana experience.
- [ ] Bug bounty live before TVL cap is raised.
- [ ] Staged caps: per-account and global deposit caps in `Config`.

## Operational

* Separate Railway services and secrets for indexer and executor.
* Executor has no inbound HTTP surface.
* Alerting on: signal→submit latency, failure rate by reason, realised
  slippage vs quote, executor balance (fees), RPC error rate.
