# Product requirements — gbam

**Status:** Working product prototype; some transaction flows are live-capable, others remain visibly unavailable.  
**Last reviewed:** 2026-11-28  
**Primary audience:** Nigerian consumers who hold USDC or USDG on Solana.

## 1. Product summary

Gbam presents stablecoin balances in naira and provides a familiar wallet interface for sending, receiving, viewing activity, and funding a wallet through a bank-transfer onramp. The intended product principle is **fiat at the edges, stablecoins in the middle**. The product must state clearly when a feature cannot yet move funds.

## 2. Problem and goals

People holding dollar stablecoins need a simpler way to understand their NGN value and use those assets for everyday payments. Wallet addresses, network fees, and fragmented bill-payment tools add friction.

Product goals:

1. Make balances and quotes understandable in NGN while showing the underlying asset and rate.
2. Make direct Solana transfers and receive requests accessible to non-technical users.
3. Keep account access tied to authenticated Privy identity and its linked Solana wallet.
4. Make every incomplete or unavailable payment path clear before the user confirms an action.
5. Support a verified Paystack onramp flow in configured test mode, with a path to live mode after operational review.

## 3. Users

- **Consumer:** signs in, holds USDC/USDG, checks naira value, sends or receives stablecoins, and reviews transaction history.
- **Merchant or agent (future):** accepts stablecoin payments and may provide utility services. The current Agent Pass UI does not grant on-chain spending authority.

## 4. Scope and status

### Available or implemented

- Privy authentication using enabled email, Google, and Apple methods.
- Embedded Solana wallet creation and optional linking of an already-owned SNS `.sol` name.
- USDC/USDG balance display, NGN valuation, FX and market-price attribution, and on-chain transfer activity sync.
- Direct Solana send flow, with server-side quote/order creation and transaction verification.
- Receive flow with Solana Pay QR and optional requested amount.
- Transaction list, transaction details, and Paystack bank-transfer deposit flow when Paystack and treasury configuration are valid.
- App data scoped to the authenticated account; new local accounts start without demo balances or seeded transactions.

### Present in the UI or code but not available end to end

- **Bank cash-out:** the bank payout and app-side offramp settlement path are not connected. The UI must remain marked Coming soon and must not submit a pretend transfer.
- **Airtime and bills:** the user-facing panel is Coming soon; this screen must not take payment. Existing API code is not proof the user flow is currently enabled.
- **Cards:** informational Coming soon page only; no card issuing or card use.
- **Cross-chain transfer and NQR payment:** not enabled.
- **Yield:** displayed as a preview, not a live yield account or guarantee.
- **Stablecoin swap:** UI exists, but the wallet settlement endpoint does not currently implement swap.
- **Agent Pass:** records can be created and revoked in the app store. On-chain spend enforcement and test spending are not connected.
- **Payment requests:** request records can be created. Settling them from the request UI is not connected.

## 5. Core requirements

### Identity and wallet

- A user must authenticate with Privy before wallet APIs can return account data.
- The server must derive the account from the verified Privy token, not trust a browser-supplied handle.
- `.sol` linking is optional and must verify that the name resolves to the authenticated wallet.
- Secrets and settlement keypairs must remain server-side.

### Balances, pricing, and activity

- Show USDC/USDG balances and NGN equivalent with the source and time of the displayed rate.
- Do not invent a rate when pricing providers fail; communicate stale or unavailable pricing.
- Show only a few most recent transactions on Home. Offer the full transaction history separately, ordered newest first and grouped by month with each transaction's date and time.
- Deduplicate on-chain activity by network, signature, and mint.

### Payments and settlement

- A send is successful only after its Solana transaction is verified on the selected cluster.
- A Paystack onramp must verify payment server-to-server or through a verified webhook before releasing stablecoins from treasury.
- Settlement must be idempotent and replay-safe. A provider timeout must not be interpreted as a final failure if the transfer could still settle.
- Do not expose bank cash-out, bill, swap, Agent Pass spend, or request settlement as available unless each has a verified end-to-end settlement path.
- Feature screens marked Coming soon must disable confirmation and clearly state that no payment will be taken.

## 6. Non-functional requirements

- Responsive layout from mobile through desktop; long identifiers must wrap or truncate with a copy action.
- Loading and refresh states must preserve visible page context. First load should use a skeleton, not a message on an otherwise blank page.
- Server APIs must authenticate and validate inputs, use no-store behavior for financial/account state, and avoid logging secrets or bank details.
- Local JSON persistence is for development/prototype use. Production requires durable shared storage, backups, concurrency control, and operational monitoring.
- Mainnet financial activity requires security review, treasury/liquidity operations, provider approval, and observability.

## 7. Success measures for the next release

- A new user can authenticate and see only their linked wallet data.
- A direct send is visible only after on-chain verification.
- In test mode, a Paystack deposit is not credited until payment verification and treasury release both succeed; failed treasury settlement remains retryable and visible.
- No disabled feature can submit an unsupported financial action.
- Home shows at most three recent transactions; View all opens correctly month-grouped history.
- Mobile and desktop dialogs contain long values and provide copy controls for references/signatures.

## 8. Out of scope for the current release

Card issuance, a live yield product, automated agent custody/spending, cross-chain settlement, production bank payouts, domain registration, and production utility vending are excluded until their providers, settlement rules, controls, and operational support are implemented.
