import "server-only";

import { createHash } from "node:crypto";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import type { StablecoinAsset } from "@/lib/types";
import { getSolanaNetworkConfig } from "@/lib/solana-network";
import { solanaRpc } from "@/lib/solana-rpc";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const SETTLEMENT_MIN_SOL_LAMPORTS = 10_000_000;
const PROGRAM_ID_BY_NETWORK: Record<string, string> = {
  devnet: "BYD4yHtXREqoVtPc9rZYUG5azjY3f8YXwWjpafeMJjmd",
};

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function getProgramId() {
  const network = getSolanaNetworkConfig().network;
  const value = process.env[`SOLANA_TREASURY_PROGRAM_ID_${network}`]?.trim() || PROGRAM_ID_BY_NETWORK[network];
  if (!value) throw new Error(`No Gbam treasury program is configured for ${network}.`);
  return new PublicKey(value);
}

function getInstanceId() {
  const network = getSolanaNetworkConfig().network;
  const value = process.env[`SOLANA_TREASURY_INSTANCE_ID_${network}`]?.trim();
  if (!value || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`Set SOLANA_TREASURY_INSTANCE_ID_${network} to a random 32-byte hex value before initializing the treasury.`);
  }
  return Buffer.from(value, "hex");
}

async function getSettlementAuthority() {
  const network = getSolanaNetworkConfig().network;
  const value = process.env[`SOLANA_TREASURY_SETTLEMENT_KEYPAIR_${network}`]?.trim();
  if (!value) throw new Error(`Set SOLANA_TREASURY_SETTLEMENT_KEYPAIR_${network} before accepting Paystack deposits.`);
  let secret: unknown;
  try { secret = JSON.parse(value); } catch { throw new Error(`SOLANA_TREASURY_SETTLEMENT_KEYPAIR_${network} must be a JSON array of 64 secret-key bytes.`); }
  if (!Array.isArray(secret) || secret.length !== 64 || secret.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new Error(`SOLANA_TREASURY_SETTLEMENT_KEYPAIR_${network} must be a JSON array of 64 secret-key bytes.`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(secret as number[]));
}

async function deriveAddresses() {
  const programId = getProgramId();
  const instanceId = getInstanceId();
  const [config] = await PublicKey.findProgramAddress([Buffer.from("treasury-config"), instanceId], programId);
  const [vaultAuthority] = await PublicKey.findProgramAddress([Buffer.from("vault-authority"), config.toBytes()], programId);
  return { programId, config, vaultAuthority };
}

export async function getTreasuryPublicAddresses(asset: StablecoinAsset) {
  const { programId, config, vaultAuthority } = await deriveAddresses();
  const { mint, tokenProgram, vault } = await assetConfig(asset, vaultAuthority);
  return {
    programId: programId.toBase58(),
    config: config.toBase58(),
    vaultAuthority: vaultAuthority.toBase58(),
    mint: mint.toBase58(),
    tokenProgram: tokenProgram.toBase58(),
    vault: vault.toBase58(),
    instanceId: getInstanceId().toString("hex"),
  };
}

async function assetConfig(asset: StablecoinAsset, vaultAuthority: PublicKey) {
  const network = getSolanaNetworkConfig();
  const mintValue = asset === "USDC" ? network.usdcMint : network.usdgMint;
  if (!mintValue) throw new Error(`The ${asset} mint is not configured for ${network.network}.`);
  const mint = new PublicKey(mintValue);
  const tokenProgram = asset === "USDC" ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;
  const [vault] = await PublicKey.findProgramAddress(
    [
      vaultAuthority.toBytes(),
      tokenProgram.toBytes(),
      mint.toBytes(),
    ],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return { mint, tokenProgram, vault };
}

function readPubkey(data: Buffer, offset: number) {
  return new PublicKey(data.subarray(offset, offset + 32));
}

function u64(value: bigint) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(value);
  return bytes;
}

function anchorInstruction(name: string, args: Buffer, keys: TransactionInstruction["keys"], programId: PublicKey) {
  const discriminator = digest(`global:${name}`).subarray(0, 8);
  return new TransactionInstruction({ programId, keys, data: Buffer.concat([discriminator, args]) });
}

async function getReadyTreasury(asset: StablecoinAsset, requiredAmount?: bigint) {
  const network = getSolanaNetworkConfig();
  const settlementAuthority = await getSettlementAuthority();
  const addresses = await deriveAddresses();
  const assetInfo = await assetConfig(asset, addresses.vaultAuthority);
  const connection = new Connection(network.rpcUrl, "confirmed");
  const settlementLamports = await connection.getBalance(settlementAuthority.publicKey, "confirmed");
  if (settlementLamports < SETTLEMENT_MIN_SOL_LAMPORTS) {
    throw new Error(`Treasury settlement authority needs at least 0.01 SOL on ${network.network} for transaction fees and account rent.`);
  }
  const configAccount = await connection.getAccountInfo(addresses.config, "confirmed");
  if (!configAccount) throw new Error(`Treasury is not initialized on ${network.network}. Initialize its config and vaults before accepting deposits.`);
  if (!new PublicKey(configAccount.owner).equals(addresses.programId) || configAccount.data.length < 267) throw new Error("Treasury config account is invalid for this program.");
  const configData = Buffer.from(configAccount.data);
  const expectedDiscriminator = digest("account:TreasuryConfig").subarray(0, 8);
  if (!Buffer.from(configData.subarray(0, 8)).equals(expectedDiscriminator)) throw new Error("The treasury config account has an unexpected layout.");
  if (!readPubkey(configData, 40).equals(settlementAuthority.publicKey)) throw new Error("The configured treasury settlement authority does not match the backend keypair.");
  const expectedUsdc = network.usdcMint ? new PublicKey(network.usdcMint) : null;
  const expectedUsdg = network.usdgMint ? new PublicKey(network.usdgMint) : null;
  if (!expectedUsdc || !expectedUsdg || !readPubkey(configData, 72).equals(expectedUsdc) || !readPubkey(configData, 136).equals(expectedUsdg)) {
    throw new Error("Treasury mints do not match the current SOLANA_NETWORK mint configuration.");
  }
  if (configData[232] === 1) throw new Error("Treasury is paused. No new deposits can be accepted.");
  const vaultInfo = await connection.getAccountInfo(assetInfo.vault, "confirmed");
  if (!vaultInfo || !new PublicKey(vaultInfo.owner).equals(assetInfo.tokenProgram)) throw new Error(`The ${asset} treasury vault is not initialized.`);
  const balance = await connection.getTokenAccountBalance(assetInfo.vault, "confirmed");
  const available = BigInt(balance.value.amount);
  if (requiredAmount !== undefined && available < requiredAmount) {
    throw new Error(`Treasury has insufficient ${asset} liquidity. Need ${(Number(requiredAmount) / 1e6).toFixed(4)} ${asset}; available ${balance.value.uiAmountString ?? "0"}.`);
  }
  return { connection, settlementAuthority, ...addresses, ...assetInfo, available };
}

export async function assertTreasuryCanRelease(asset: StablecoinAsset, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Treasury release amount must be positive.");
  await getReadyTreasury(asset, BigInt(Math.round(amount * 1_000_000)));
}

export async function releaseTreasuryOnramp(args: {
  orderReference: string;
  paystackReference: string;
  beneficiary: string;
  asset: StablecoinAsset;
  tokenAmount: number;
  spreadAmount: number;
  amountNgn: number;
  rateNgnPerUsd: number;
}) {
  if (!Number.isFinite(args.tokenAmount) || args.tokenAmount <= 0 || !Number.isFinite(args.spreadAmount) || args.spreadAmount < 0) {
    throw new Error("Onramp payout and spread must be valid token amounts.");
  }
  const totalTokenAmount = args.tokenAmount + args.spreadAmount;
  const { connection, settlementAuthority, programId, config, vaultAuthority, mint, tokenProgram, vault } =
    await getReadyTreasury(args.asset, BigInt(Math.round(totalTokenAmount * 1_000_000)));
  const beneficiary = new PublicKey(args.beneficiary);
  const orderHash = digest(args.paystackReference);
  const [receipt] = await PublicKey.findProgramAddress(
    [Buffer.from("onramp"), config.toBytes(), orderHash],
    programId
  );
  const priorReceipt = await connection.getAccountInfo(receipt, "confirmed");
  if (priorReceipt) {
    const signatures = await solanaRpc<Array<{ signature: string; err: unknown }>>(
      getSolanaNetworkConfig().rpcUrl,
      "treasury-onramp-replay",
      "getSignaturesForAddress",
      [receipt.toBase58(), { commitment: "confirmed", limit: 5 }]
    );
    const existingSignature = signatures.find((item) => !item.err)?.signature;
    if (!existingSignature) throw new Error("The onramp receipt already exists, but its settlement transaction could not be recovered. Review this order before retrying.");
    return { signature: existingSignature, receipt: receipt.toBase58(), replay: true };
  }

  const [destination] = await PublicKey.findProgramAddress(
    [beneficiary.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const [spreadDestination] = await PublicKey.findProgramAddress(
    [settlementAuthority.publicKey.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const createAtaInstruction = (owner: PublicKey, ata: PublicKey) => new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: settlementAuthority.publicKey, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
  const createAtas = destination.equals(spreadDestination)
    ? [createAtaInstruction(beneficiary, destination)]
    : [createAtaInstruction(beneficiary, destination), createAtaInstruction(settlementAuthority.publicKey, spreadDestination)];
  const instruction = anchorInstruction(
    "release_onramp",
    Buffer.concat([
      orderHash,
      beneficiary.toBytes(),
      u64(BigInt(Math.round(args.tokenAmount * 1_000_000))),
      u64(BigInt(Math.round(args.spreadAmount * 1_000_000))),
      u64(BigInt(Math.round(args.amountNgn * 100))),
      u64(BigInt(Math.round(args.rateNgnPerUsd * 10_000))),
    ]),
    [
      { pubkey: settlementAuthority.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: vaultAuthority, isSigner: false, isWritable: false },
      { pubkey: receipt, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: spreadDestination, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    programId
  );
  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({
    feePayer: settlementAuthority.publicKey,
    recentBlockhash: latest.blockhash,
  }).add(...createAtas, instruction);
  const signature = await sendAndConfirmTransaction(connection, transaction, [settlementAuthority], {
    commitment: "confirmed",
    maxRetries: 3n,
  });
  return { signature, receipt: receipt.toBase58(), spreadDestination: spreadDestination.toBase58(), replay: false };
}
