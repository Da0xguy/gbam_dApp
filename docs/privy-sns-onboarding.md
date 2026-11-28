# Privy and SNS onboarding

## Environment

- `NEXT_PUBLIC_PRIVY_APP_ID` is the public Privy app ID used by the browser.
- `PRIVY_APP_ID` and `PRIVY_APP_SECRET` are server-only and used to validate access tokens and load the signed-in Privy user.
- The public ID and server ID must refer to the same Privy app. The app ID currently in `.env` has been mirrored to `NEXT_PUBLIC_PRIVY_APP_ID` locally.

In the Privy dashboard, enable Email, Google, and Apple login. Configure the OAuth credentials and allowed application origins/redirect URLs for each provider. Privy also needs Solana embedded wallets enabled. The frontend provisions a Solana wallet on login for users who do not already have one.

## Sign-in and account mapping

1. `/app` opens the Privy sign-in modal with Email, Google, and Apple methods.
2. Privy authenticates the user and provisions a Solana embedded wallet if needed.
3. The browser sends the Privy access token as a bearer token to the app API.
4. The server verifies the token with Privy's Node SDK, loads the linked accounts from Privy, and only accepts a Solana address linked to that Privy user.
5. New users can optionally link a native SNS `.sol` name. The server resolves the name and accepts it only when its current resolution matches the linked wallet. Users can continue without a name and link one later.
6. A local app profile is associated with the Privy user ID. Wallet and order APIs use this association instead of trusting a browser supplied handle.

The current store remains the project's local `.data` JSON store. New profiles start with zero balances. The existing sample balances and demo transactions are not assigned to newly authenticated users.

## SNS name behavior

This path resolves an already-existing `.sol` name and links it when it routes to the authenticated wallet. It does not purchase or mint a new SNS domain. New domain registration requires an explicit, user-approved on-chain purchase and is not run during login. Custom `@gbam.sol` app handles remain separate from native `.sol` domains.

SNS resolution currently uses the Bonfida resolution proxy already used by the project. Use a reliable Solana RPC/SNS SDK integration before relying on this lookup for financial routing.
