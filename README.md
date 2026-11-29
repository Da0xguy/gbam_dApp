# Gbam!

Gbam! is a non-custodial stablecoin wallet built on Solana to make digital-dollar payments practical for everyday life in Nigeria and beyond. People can hold USDC and USDG, view their balance in naira or other supported currencies, and send or receive stablecoins through a wallet address or supported handle.

**Open Gbam:** [gbam.up.railway.app](https://gbam.up.railway.app/)

## The problem

People who want to use stablecoins often face a gap between digital-dollar balances and the local payment methods they already use. Wallet addresses can be hard to share, transaction fees and token setup create friction, and it can be difficult to understand a dollar balance in familiar local-currency terms. Gbam brings these parts into one wallet experience, starting with Nigeria and designed to serve users beyond it as supported currencies and payment services expand.

## How Gbam helps

Gbam gives each user a Solana wallet for supported stablecoins and presents the balance in naira or other supported currencies. Users can send and receive stablecoins directly on Solana, share their wallet address, or use a supported Gbam handle. Transaction activity gives users a place to review transfers and the status of bank deposits.

For bank funding, a user starts a naira deposit in the app and receives Paystack transfer instructions. After Paystack confirms the payment, Gbam requests a stablecoin release from its configured treasury to the user's wallet. A confirmed bank transfer and an on-chain stablecoin delivery are separate steps; the app reports delivery status so users can tell whether both have completed.

## Why Solana

Solana is the settlement network for Gbam's wallet transfers and treasury releases. Its token programs support USDC and USDG, while on-chain transactions provide verifiable settlement records that can be inspected in a block explorer. Gbam uses Solana wallet infrastructure through Privy and supports sponsored fees for the bank-funding flow to reduce setup and transaction-cost friction for users.

## Product capabilities

| Capability | Availability |
| --- | --- |
| Privy sign-in and embedded Solana wallet | Available |
| USDC and USDG balances with naira estimates | Available |
| Send and receive supported stablecoins on Solana | Available |
| Transaction activity and deposit status | Available |
| Paystack bank-transfer funding | Integrated; delivery depends on treasury configuration, liquidity, and settlement availability |
| Bank cash-out, cards, airtime and bills, and Earn features | Planned; not yet available as completed services |

## What happens during a bank deposit

1. The user chooses an asset and enters a naira amount.
2. Gbam obtains Paystack bank-transfer instructions and displays the payment reference and amount.
3. Paystack confirms the incoming transfer.
4. Gbam's server submits the corresponding stablecoin release to the Solana treasury program.
5. Once the transaction confirms, the stablecoins appear in the user's wallet and the activity record is updated.

If the bank transfer is confirmed but the treasury release is delayed, users should not send another transfer for the same deposit. The deposit can be checked again after the settlement issue is resolved.

## Solana addresses

The following program, token, and treasury accounts are configured for **Solana Devnet**. Solscan links open the Devnet view.

| Account | Address | Explorer |
| --- | --- | --- |
| Gbam treasury program | `BYD4yHtXREqoVtPc9rZYUG5azjY3f8YXwWjpafeMJjmd` | [View program](https://solscan.io/account/BYD4yHtXREqoVtPc9rZYUG5azjY3f8YXwWjpafeMJjmd?cluster=devnet) |
| Treasury configuration | `wyxixXCS25U2oKt7XFoDxJ5G7Y9xFHgmrh1UUL9xvoM` | [View account](https://solscan.io/account/wyxixXCS25U2oKt7XFoDxJ5G7Y9xFHgmrh1UUL9xvoM?cluster=devnet) |
| Treasury vault authority | `CU2XsMY2JxjvUHMtS8chPcFqEYQasZxo8cWnd3tEMsy6` | [View account](https://solscan.io/account/CU2XsMY2JxjvUHMtS8chPcFqEYQasZxo8cWnd3tEMsy6?cluster=devnet) |
| USDC mint | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | [View token](https://solscan.io/token/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) |
| USDG mint | `4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7` | [View token](https://solscan.io/token/4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7?cluster=devnet) |
| USDC treasury vault | `AnDnG31iMDUTs5Dxx3Jw3BXQMZWC2iBWRusQDPZ9e8Cn` | [View token account](https://solscan.io/account/AnDnG31iMDUTs5Dxx3Jw3BXQMZWC2iBWRusQDPZ9e8Cn?cluster=devnet) |
| USDG treasury vault | `C5ZGvMnzckff4fPZkkCDT1RkW55Ejavg4attVHqSKhJ1` | [View token account](https://solscan.io/account/C5ZGvMnzckff4fPZkkCDT1RkW55Ejavg4attVHqSKhJ1?cluster=devnet) |

These addresses are for Solana Devnet. Treasury vault addresses are tied to a specific treasury configuration, so they should not be assumed to represent another deployment. No mainnet treasury addresses are published here.

## Built with

Gbam! brings together Solana, Privy wallet infrastructure, and Paystack bank-transfer payments. The web application is built with Next.js, TypeScript, and Tailwind CSS.
