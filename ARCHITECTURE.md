# Architecture

## Overview

Gbam is a Next.js App Router application. Browser components handle navigation, forms, Privy wallet signing, and Solana Pay QR presentation. Route handlers authenticate requests, quote and create orders, verify chain activity, call Paystack where enabled, and coordinate treasury settlement.

```mermaid
flowchart LR
  Browser[Next.js client and Privy embedded wallet]
  App[Next.js pages and route handlers]
  Privy[Privy authentication and linked accounts]
  Solana[Solana RPC: selected cluster]
  Treasury[Gbam Anchor treasury program and vaults]
  Paystack[Paystack: test or live]
  Prices[FX and stablecoin price providers]
  Store[Local .data JSON store]

  Browser -->|Bearer token and signed transactions| App
  Browser <-->|wallet session| Privy
  App -->|verify session| Privy
  App <-->|balances, signatures, treasury instructions| Solana
  App --> Treasury
  App <-->|bank transfer verification and webhook| Paystack
  App --> Prices
  App <--> Store
```

## Runtime structure

- `src/app/page.tsx` serves the public landing experience.
- `src/app/app/page.tsx` mounts `PrivyApp` for wallet sign-in and the app session.
- `src/components/PrivyApp.tsx` configures Privy, provisions/links wallets, loads the authenticated session, and mounts `GbamApp`.
- `src/components/GbamApp.tsx` is the application shell: responsive nav, Home, activity/history, cards, ramps, bills, and Earn screens, plus send/receive/detail dialogs.
- `src/app/api/**/route.ts` contains server-side API handlers.
- `src/lib` contains authentication, pricing, Solana RPC, account persistence, Paystack, and treasury helpers.
- `gbam/programs/gbam-treasury` contains the Anchor program source. The currently configured Devnet program ID is in `.env.example`; Mainnet program configuration is blank there.

## Authentication and account ownership

1. Privy authenticates email, Google, or Apple and provides an embedded Solana wallet.
2. The browser attaches a Privy access token through `src/lib/api-fetch.ts`.
3. `src/lib/privy-server.ts` validates the token and resolves the linked Solana account.
4. APIs select the app profile from that verified identity. A client-provided handle is not authoritative.
5. SNS linking verifies an existing `.sol` resolution against the authenticated wallet; it does not register a name.

## Payment paths

### Direct Solana send

The browser requests a quote and order, asks the server to prepare a transaction, signs and submits using the Privy wallet, then posts the signature. The server verifies the signature, payer, mint, amount, and recipient on the active cluster before marking the order paid.

### Receive

The client builds a Solana Pay URI with the selected asset, optional amount, and a unique reference; it renders the URI as a QR code. The app can also share the authenticated handle.

### Paystack bank-transfer onramp

The server creates a Paystack charge/bank-transfer instruction in the configured `PAYSTACK_MODE`. A verified webhook or server-side verification updates the order. `src/lib/paystack-settlement.ts` then uses the configured treasury settlement authority and `src/lib/treasury-program.ts` to release stablecoins from the on-chain vault. Deposit confirmation and treasury delivery are separate states; a confirmed payment with a failed delivery must remain retryable and must not be reported as delivered.

Paystack test/live mode is independent of `SOLANA_NETWORK`. Live operation requires matching live credentials/webhook configuration and a correctly configured, funded treasury on the intended cluster.

### Unavailable actions

The treasury Rust program contains offramp state instructions, but the app currently has no complete client/backend workflow to collect a user-signed offramp deposit, execute a bank payout, verify its final result, and settle or refund the receipt. The generic `POST /api/wallet` handler returns HTTP 409 for wallet actions other than signing-mode changes. Cash-out, bill fulfillment, swap, request settlement, and Agent Pass spend must therefore remain unavailable until their concrete settlement handlers exist.

## Data storage and activity

- `src/lib/store.ts` reads and writes `.data/gbam-store-v2.json` with atomic temporary-file rename.
- The store contains wallet profiles, orders, agent pass records, payment requests, auth mappings, and activity cursors.
- The store removes historical seed/demo records and new linked users begin with zero local balances.
- `src/lib/solana-activity.ts` indexes relevant on-chain activity using RPC. Optional Helius webhooks can push signatures to `/api/webhooks/helius`; the handler still verifies the signature against Solana RPC.
- A single local JSON file is not a production datastore: it is not shared across instances and is not a transactional database.

## API map

| Route | Responsibility |
| --- | --- |
| `/api/auth/session` | Load or create the authenticated account and return initial app data. |
| `/api/wallet` | Read wallet/activity state; update signing mode. Other wallet settlement actions are rejected until implemented. |
| `/api/rate`, `/api/quote` | Retrieve market/FX data and create NGN-to-asset quotes. |
| `/api/orders` | List and create authenticated orders. |
| `/api/orders/[id]/prepare` | Build a transaction for an eligible direct Solana payment. |
| `/api/orders/[id]/pay` | Verify a submitted Solana signature and update the order. |
| `/api/orders/[id]/vend`, `/refund` | Fulfillment and refund lifecycle handlers. Bill UI is currently disabled. |
| `/api/paystack/deposits` | Start/verify Paystack bank-transfer deposits. |
| `/api/webhooks/paystack` | Verify Paystack webhook events and initiate onramp settlement. |
| `/api/webhooks/helius` | Authenticate and verify pushed Solana activity signatures. |
| `/api/agents`, `/api/requests` | Create and update app-store records for Agent Passes and payment requests. |
| `/api/sns/resolve` | Resolve supported SNS/domain or address inputs. |
| `/api/treasury/status` | Return authenticated treasury readiness information. |

## Environment and trust boundaries

- `SOLANA_NETWORK` selects the Solana cluster; cluster-specific RPC, mint, and treasury variables use `_mainnet`, `_devnet`, or `_testnet` suffixes.
- Privy server credentials, Paystack secret/webhook keys, and treasury keypairs are server-only. Never expose them through `NEXT_PUBLIC_*` or commit `.env`.
- Validate all provider callbacks and verify provider status server-to-server before any on-chain or local credit.
- The client may display quotes, but the server owns the order reference, account identity, and final settlement decision.
