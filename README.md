# gbam

gbam is a naira-first stablecoin wallet experience on Solana. It displays USDC and USDG balances with NGN pricing, supports direct Solana transfers and receive requests, and provides a Paystack bank-transfer onramp when the required services are configured.

This repository contains a working application plus unfinished feature screens. Bank cash-out, airtime and bill payments, cards, cross-chain transfers, yield, swaps, Agent Pass spending, and payment-request settlement are not all available end to end. See [PRD.md](PRD.md) for the current status of each feature.

## Run locally

Prerequisites: Node.js, pnpm, and credentials for the services you want to exercise.

1. Install dependencies:

   ```sh
   pnpm install
   ```

2. Create a local `.env` from `.env.example`. Configure the matching public and server-side Privy credentials. Start with `SOLANA_NETWORK=devnet` and `PAYSTACK_MODE=test`.

3. Run the development server:

   ```sh
   pnpm dev
   ```

4. Open `http://localhost:3000` for the public landing page or `http://localhost:3000/app` for the wallet application.

The example environment file contains placeholders. Replace them with valid values for the services you enable. Never commit `.env`, API keys, Privy secrets, or treasury keypairs.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Next.js development server through `scripts/dev.mjs`. |
| `pnpm lint` | Run TypeScript validation (`tsc --noEmit`). |
| `pnpm build` | Build the production application. |
| `pnpm start` | Start the production server on port 3000. |
| `pnpm clean` | Remove generated `.next` and `dist` output. |

## Configuration

See `.env.example` for the complete variable list. Important groups:

- **Privy:** `NEXT_PUBLIC_PRIVY_APP_ID`, `PRIVY_APP_ID`, `PRIVY_APP_SECRET`. The public and server IDs must identify the same Privy app.
- **Solana:** `SOLANA_NETWORK` selects `devnet`, `testnet`, or `mainnet`; optional RPC and mint overrides use a network suffix.
- **Pricing:** optional Twelve Data and CoinGecko keys provide FX and stablecoin market prices. The app has a public FX fallback; live pricing may be unavailable if providers fail.
- **Paystack:** set `PAYSTACK_MODE` to `test` or `live`, then provide the matching secret and webhook keys. Paystack mode is independent of the Solana cluster.
- **Treasury:** the settlement program ID, instance ID, and settlement keypair are network-specific. Keep keypairs server-only and use devnet credentials while developing.
- **Helius:** optional network-specific webhook authentication values enable pushed activity updates. RPC polling works without Helius.

Paystack onramp delivery also needs a valid treasury configuration, deployed program, funded asset vault, and funded settlement authority. Live Paystack credentials alone do not make the onramp safe or operational.

## Feature status

| Area | Current status |
| --- | --- |
| Privy sign-in and embedded Solana wallet | Implemented; requires matching dashboard and environment configuration. |
| USDC/USDG balances and transaction activity | Reads configured Solana cluster; local JSON store supplements indexed activity. |
| Solana send and receive QR | Implemented for supported Solana transfers and receive requests. |
| NGN bank-transfer onramp | Paystack and treasury settlement code exists; depends on configuration and funded treasury. |
| Bank cash-out | UI says Coming soon; app-side offramp and bank payout integration are not connected. |
| Airtime, data, electricity | UI says Coming soon; no payment is taken from this screen. |
| Cards | Coming soon. |
| Cross-chain transfer | Not enabled. |
| Earn: yield, swaps, Agent Pass spending, request settlement | UI/code exists, but the wallet settlement actions are not connected. Agent Pass and request records are currently app-store records. |

## Repository map

- `src/app` — Next.js App Router pages and API routes.
- `src/components` — landing experience, wallet UI, transaction panels, and dialogs.
- `src/lib` — Privy, Solana, pricing, Paystack, treasury, and local persistence helpers.
- `gbam/programs/gbam-treasury` — Anchor treasury program source.
- `scripts` — development server and treasury setup scripts.
- `docs` — focused implementation and protocol notes.
- `.data/gbam-store-v2.json` — local application store created at runtime; not a production shared database.

## Project documents

- [Product requirements](PRD.md)
- [Architecture](ARCHITECTURE.md)
- [Development plan](DEV_PLAN.md)
- [Build context memory](Build-Context-Memory.json)
- [Treasury program notes](docs/treasury-program-spec.md)
- [Privy and SNS onboarding](docs/privy-sns-onboarding.md)
- [Solana activity sync](docs/solana-activity.md)
