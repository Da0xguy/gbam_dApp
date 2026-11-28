# Development plan

This plan follows the current repository state. Complete and validate each financial action before presenting it as available in the UI.

## P0 — Make current flows honest and dependable

- [ ] Keep the Home activity preview limited to three newest transactions; keep full history sorted newest-first and grouped by month with transaction date/time.
- [ ] Verify the current mobile/desktop navigation and dialog layouts at narrow phone, tablet, and desktop widths.
- [ ] Keep app content visible under a loading overlay during session refreshes; use a skeleton on first load.
- [ ] Add disabled/Coming soon states for every unimplemented action: bank cash-out, bill purchase, cross-chain, NQR, swap, yield earnings, Agent Pass spend, and request settlement.
- [ ] Ensure no Coming soon action calls a generic API endpoint and then displays a settlement error.
- [ ] Exercise the Paystack test-mode onramp from bank transfer through webhook/verification and treasury delivery; verify duplicate events and retry behavior.
- [ ] Show clear, retryable status when Paystack confirms funds but treasury delivery is pending.

## P1 — Complete and harden onramp operations

- [ ] Verify Devnet program ID, config PDA, approved mints, token programs, vault ATAs, settlement authority, and liquidity before accepting test deposits.
- [ ] Add persistent idempotency and webhook event deduplication with a durable database.
- [ ] Add expiration and reconciliation for abandoned/uncertain Paystack transfer orders.
- [ ] Add structured operational logs and alerts for Paystack confirmation, treasury failure, duplicate settlement, and webhook verification failures; redact PII and secrets.
- [ ] Document and rehearse treasury funding and recovery procedures.

## P1 — Implement bank cash-out before enabling it

- [ ] Select and validate the bank payout provider and account-resolution flow for test mode.
- [ ] Add a user-signed `open_offramp` transaction and server-side verification of owner, mint, amount, quote, reference, and bank-destination commitment.
- [ ] Add `mark_offramp_paying` before requesting a payout; persist provider reference and payout state.
- [ ] Verify final payout status from authenticated provider events or server-side lookup.
- [ ] Settle the on-chain receipt only after confirmed payout; refund the exact token amount only after a verified final payout failure/reversal.
- [ ] Add retry/manual-review handling for ambiguous provider states. Never auto-refund based only on timeout.
- [ ] Enable the UI only after the full test-mode lifecycle passes and required liquidity is funded.

## P2 — Finish or explicitly defer Earn features

- [ ] Implement a user-signed, slippage-protected USDC/USDG swap or keep the swap button disabled.
- [ ] Replace the yield preview with a real provider, custody model, disclosed risks, and verified accounting—or remove APY/earn claims.
- [ ] Decide whether Agent Passes are on-chain delegated permissions or app-only configuration; do not label app-only limits as enforced spend controls.
- [ ] Implement payment request settlement as a normal verified Solana transfer and update request status from the verified signature.
- [ ] Build tests for limits, account isolation, idempotency, replay, status transitions, and recovery.

## P2 — Production readiness and expansion

- [ ] Replace local JSON persistence with a shared transactional database and migration strategy.
- [ ] Complete security review of Privy identity mapping, transaction verification, treasury authority, webhook signatures, and secret handling.
- [ ] Obtain and configure the approved PP Neue Montreal webfont asset/license if the exact branded font is required by the production app.
- [ ] Review Solana network/provider reliability, RPC rate limits, observability, backup, and incident response.
- [ ] Add card issuing, live utility vending, NQR, or cross-chain providers only after requirements, settlement ownership, and support processes are agreed.

## Release gates

- **Local UI release:** disabled features remain non-actionable and accurately described.
- **Paystack test release:** verified test webhook, idempotent treasury release, and retry/reconciliation behavior on Devnet.
- **Live onramp release:** provider-approved live account, separate Mainnet treasury/config/key custody, funded reserve, risk review, monitoring, and support runbook.
- **Cash-out release:** complete user-signature → payout → verified settlement/refund lifecycle, liquidity plan, and recovery controls.
