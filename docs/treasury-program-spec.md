# Gbam Treasury Program Specification

Status: design draft for devnet and Paystack test mode. No program has been deployed.

## Scope

This program supports only the NGN onramp and offramp on Solana. Cross-chain settlement is out of scope. It holds USDC and USDG reserves in program-controlled token accounts, records unique onramp and offramp orders, and enforces one-time settlement transitions.

Paystack remains an off-chain payment provider. The Solana program cannot verify Paystack webhooks. The Gbam backend verifies Paystack events and calls the program using a restricted settlement authority.

## Recommended custody model

- A treasury configuration PDA stores the administrator, settlement authority, approved USDC and USDG mints, pause state, and bump.
- A vault-authority PDA controls one associated token account per approved mint.
- The program transfers treasury tokens to a user's Privy wallet only after an authorized backend settlement instruction.
- A user's offramp tokens are transferred into the matching vault through a user-signed program instruction.
- The settlement authority is separate from the program upgrade authority. On devnet these may be simple test keys. For mainnet, hold signing and upgrade authority in an audited multisig or managed custody system.
- The treasury is funded with tokens; it does not mint USDC or USDG.

The vault uses Solana's Token Interface so it can CPI into the legacy Token Program for USDC and Token-2022 for USDG. Each configured mint must be fixed to its expected token program at initialization; callers cannot substitute a different mint or program.

## On-chain account models

### `TreasuryConfig` PDA

Seeds: `["treasury-config", instance_id]`.

Fields:

- `admin: Pubkey`
- `settlement_authority: Pubkey`
- `usdc_mint: Pubkey`
- `usdc_token_program: Pubkey`
- `usdg_mint: Pubkey`
- `usdg_token_program: Pubkey`
- `liquidity_recipient: Pubkey` — approved destination for settled offramp tokens when treasury inventory is moved to an off-chain liquidity provider.
- `paused: bool`
- `bump: u8`
- `instance_id: [u8; 32]`

### Vault token accounts

Each asset has an associated token account whose owner is the `vault_authority` PDA derived from the config. The correct token program participates in ATA derivation.

### `OnRampReceipt` PDA

Seeds: `["onramp", config, order_hash]`.

Fields:

- `order_hash: [u8; 32]` — hash of the app order ID or Paystack reference; never store the full payment reference or customer PII.
- `beneficiary: Pubkey`
- `mint: Pubkey`
- `token_amount: u64` — base units.
- `ngn_amount_kobo: u64`
- `quoted_rate_ngn_per_usd_x10_000: u64`
- `settled_at: i64`
- `bump: u8`

Creating this receipt and paying the user happen in one instruction. The PDA makes the same Paystack order impossible to pay twice.

### `OffRampReceipt` PDA

Seeds: `["offramp", config, order_hash]`.

Fields:

- `order_hash: [u8; 32]`
- `owner: Pubkey`
- `mint: Pubkey`
- `token_amount: u64`
- `ngn_amount_kobo: u64`
- `destination_hash: [u8; 32]` — commitment to the bank destination/order; no account number or name stored on-chain.
- `status: Pending | PayingOut | Settled | Refunded | InventoryReleased`
- `created_at: i64`
- `updated_at: i64`
- `bump: u8`

## Instructions

### Admin instructions

- `initialize(instance_id, settlement_authority, usdc_mint, usdg_mint)`: create config, validate token programs, and create the vault ATAs.
- `set_paused(paused)`: admin-only stop for new deposits, releases, and cashouts.
- `set_settlement_authority(new_authority)`: admin-only authority rotation.

Mint or token-program changes are not supported after initialization in the first version. A new config/program deployment is required to change supported assets.

### Onramp instructions

- `release_onramp(order_hash, beneficiary, mint, token_amount, ngn_amount_kobo, quoted_rate)`: settlement-authority-only; require the program is not paused, validate the mint and vault, create the unique receipt, then transfer the exact token amount from the vault to the beneficiary ATA with `TransferChecked`.

Expected backend order states:

`Created -> AwaitingPaystackTransfer -> PaystackConfirmed -> TreasurySending -> Completed`

Other states: `Expired`, `PaymentReview`, `TreasuryUnderfunded`, `DeliveryFailed`. A confirmed Paystack payment with insufficient treasury liquidity remains owed and retryable; it must not be marked delivered.

### Offramp instructions

- `open_offramp(order_hash, mint, token_amount, ngn_amount_kobo, destination_hash)`: user-signed; transfer the exact stablecoin amount from the user's token account into the vault and create a `Pending` receipt atomically.
- `mark_offramp_paying(order_hash)`: settlement-authority-only; transition `Pending -> PayingOut` before calling Paystack's transfer API.
- `settle_offramp(order_hash)`: settlement-authority-only after Paystack confirms final success; transition `PayingOut -> Settled`.
- `refund_offramp(order_hash)`: settlement-authority-only after Paystack confirms a final failed/reversed transfer; return the exact token amount to the original owner and transition to `Refunded` atomically.
- `release_settled_offramp_inventory(order_hash)`: settlement-authority-only after `Settled`; move the receipt's tokens from the vault to the configured liquidity recipient and transition to `InventoryReleased`. This is optional if the treasury retains tokens in the vault as onramp reserve.

Expected backend order states:

`Created -> AwaitingUserTransfer -> TokenReceived -> PayoutPending -> Completed -> InventoryReleased (optional)`

Failure states: `PayoutFailedRefundPending`, `Refunded`, `ManualReview`. Do not auto-refund based only on a timeout: a delayed Paystack transfer could still complete. Refund only after a verified final failure/reversal or an explicit reviewed recovery action.

## Backend / Paystack trust boundary

1. Create a pending app order with a server-generated unique reference and a short-lived quote.
2. Initialize Paystack's test-mode bank-transfer transaction and return the account/instructions Paystack actually created.
3. Validate the webhook signature, event type, reference, currency, exact amount and transaction status. Deduplicate by Paystack event ID/reference and verify transaction status server-to-server before settlement.
4. Call `release_onramp` with the beneficiary wallet, approved mint and locked token amount. The settlement key can only call the restricted settlement instructions.
5. For cashout, resolve and display the user's bank account name for confirmation, verify the user-signed `open_offramp` transaction on the configured Solana cluster, then create the Paystack recipient and transfer.
6. Treat Paystack's final transfer webhook/verification as the only signal to settle or refund the on-chain offramp receipt.

Paystack receives NGN and its payout API sends NGN from the business Paystack balance. It does not convert the vault's USDC/USDG to NGN. Mainnet cashout liquidity and replenishment are a separate treasury operation and must be approved and funded before live payouts.

## Solana Playground devnet validation

1. Create the Anchor program in Solana Playground and deploy only to devnet with a disposable Playground wallet.
2. Initialize config using the configured devnet USDC/USDG mints and Token Program IDs.
3. Fund the vault with devnet tokens; verify the program-controlled vault ATAs.
4. Test successful onramp release, wrong mint, wrong token program, insufficient reserve, paused state, and replayed order hash.
5. Test user-signed offramp deposits, duplicate order hash, invalid owner, state transition restrictions, confirmed Paystack payout, and verified-failure refund.
6. Exercise the backend with Paystack test mode and signed test/webhook events, then confirm each release/refund on devnet.
7. Export the exact Playground source into this repository and record the deployed devnet program ID before wiring the app to it.

Never use the Playground wallet or devnet program for real assets. Playground stores its wallet in browser local storage and is intended for development use.

## Decisions to confirm before coding the Anchor program

1. Use a **program-controlled PDA vault** as described here, or use a server treasury wallet without an on-chain program? This draft assumes the PDA vault.
2. Confirm the devnet mint addresses in the current environment are the ones to allow for USDC and USDG.
3. Confirm mainnet will have a separate program/config and treasury authority; devnet keys and state must never be reused on mainnet.
4. Confirm whether the initial offramp payout amount is based on the current quoted rate and 0.8% spread, with the quote locked for 15 minutes.

