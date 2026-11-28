# Solana activity sync

Gbam reads confirmed USDC and USDG transfers from the active Solana cluster. A history sync runs when the authenticated session loads and whenever `/api/wallet` is refreshed. The app also refreshes that endpoint every 30 seconds while open. Transaction signatures are deduplicated by cluster, signature, and mint before being added to Activity.

## Optional Helius webhook

The RPC history sync works without Helius. To receive pushed updates between refreshes, create an Enhanced Helius webhook for the currently active cluster and send it to:

```text
https://YOUR_PUBLIC_HOST/api/webhooks/helius?network=devnet
```

Change `devnet` to the value of `SOLANA_NETWORK`. Configure the Helius `authHeader` to exactly match `HELIUS_WEBHOOK_AUTH_<network>` in `.env`. Helius sends this value as the `Authorization` header. The endpoint checks this secret, then verifies each signature against the configured Solana RPC before recording activity.

Monitor the Privy wallet address and its USDC/USDG token accounts. SPL transfer transactions can mention a token account instead of the wallet owner address. During local development, the Helius endpoint needs a public HTTPS URL, such as a temporary tunnel. The polling history sync does not require a public URL.

Webhook ingestion and deduplication currently use the app's `.data/gbam-store-v2.json` store. Deployments that use ephemeral or multiple app instances need shared durable storage before relying on webhook delivery as the persistent ledger.
