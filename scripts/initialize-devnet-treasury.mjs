import "dotenv/config";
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

const network = (process.env.SOLANA_NETWORK || "devnet").trim().toLowerCase();
if (network !== "devnet") throw new Error(`This one-time initializer is Devnet-only; SOLANA_NETWORK is ${network}.`);

const rpcUrl = process.env.SOLANA_RPC_URL_devnet?.trim() || "https://api.devnet.solana.com";
const programId = new PublicKey(process.env.SOLANA_TREASURY_PROGRAM_ID_devnet?.trim() || "BYD4yHtXREqoVtPc9rZYUG5azjY3f8YXwWjpafeMJjmd");
const instanceHex = process.env.SOLANA_TREASURY_INSTANCE_ID_devnet?.trim() || "";
const settlementKeyJson = process.env.SOLANA_TREASURY_SETTLEMENT_KEYPAIR_devnet?.trim() || "";
const usdcMint = new PublicKey(process.env.SOLANA_USDC_MINT_devnet?.trim() || "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const usdgMint = new PublicKey(process.env.SOLANA_USDG_MINT_devnet?.trim() || "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7");
const tokenProgram = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const token2022Program = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const associatedTokenProgram = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

if (!/^[0-9a-fA-F]{64}$/.test(instanceHex)) throw new Error("SOLANA_TREASURY_INSTANCE_ID_devnet must be a 32-byte random hex value (64 characters).");
if (!settlementKeyJson) throw new Error("SOLANA_TREASURY_SETTLEMENT_KEYPAIR_devnet is empty.");

let secretBytes;
try {
  secretBytes = JSON.parse(settlementKeyJson);
} catch {
  throw new Error("SOLANA_TREASURY_SETTLEMENT_KEYPAIR_devnet must contain a JSON array of 64 secret-key bytes.");
}
if (!Array.isArray(secretBytes) || secretBytes.length !== 64 || secretBytes.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
  throw new Error("SOLANA_TREASURY_SETTLEMENT_KEYPAIR_devnet must contain a JSON array of 64 secret-key bytes.");
}

const admin = await Keypair.fromSecretKey(Uint8Array.from(secretBytes));
const settlementAuthority = admin.publicKey;
const instanceId = Buffer.from(instanceHex, "hex");
const [config] = await PublicKey.findProgramAddress([Buffer.from("treasury-config"), instanceId], programId);
const [vaultAuthority] = await PublicKey.findProgramAddress([Buffer.from("vault-authority"), config.toBytes()], programId);
const [usdcVault] = await PublicKey.findProgramAddress(
  [vaultAuthority.toBytes(), tokenProgram.toBytes(), usdcMint.toBytes()],
  associatedTokenProgram,
);
const [usdgVault] = await PublicKey.findProgramAddress(
  [vaultAuthority.toBytes(), token2022Program.toBytes(), usdgMint.toBytes()],
  associatedTokenProgram,
);

const connection = new Connection(rpcUrl, "confirmed");
const configInfo = await connection.getAccountInfo(config, "confirmed");
if (configInfo) {
  if (!new PublicKey(configInfo.owner).equals(programId)) throw new Error("The derived config address is occupied by an account not owned by the treasury program.");
  const data = Buffer.from(configInfo.data);
  const discriminator = createHash("sha256").update("account:TreasuryConfig").digest().subarray(0, 8);
  const storedKey = new PublicKey(data.subarray(40, 72));
  const storedUsdc = new PublicKey(data.subarray(72, 104));
  const storedUsdg = new PublicKey(data.subarray(136, 168));
  if (!data.subarray(0, 8).equals(discriminator) || !storedKey.equals(settlementAuthority) || !storedUsdc.equals(usdcMint) || !storedUsdg.equals(usdgMint)) {
    throw new Error("A treasury config already exists at this instance ID, but its authority or mints differ. No transaction was sent.");
  }
  console.log("Treasury is already initialized; no transaction sent.");
} else {
  const usdcMintInfo = await connection.getAccountInfo(usdcMint, "confirmed");
  const usdgMintInfo = await connection.getAccountInfo(usdgMint, "confirmed");
  if (!usdcMintInfo || !new PublicKey(usdcMintInfo.owner).equals(tokenProgram)) throw new Error("Configured Devnet USDC mint is missing or not owned by the SPL Token program.");
  if (!usdgMintInfo || !new PublicKey(usdgMintInfo.owner).equals(token2022Program)) throw new Error("Configured Devnet USDG mint is missing or not owned by Token-2022.");

  const [configRent, tokenAccountRent, balance] = await Promise.all([
    connection.getMinimumBalanceForRentExemption(267, "confirmed"),
    connection.getMinimumBalanceForRentExemption(165, "confirmed"),
    connection.getBalance(admin.publicKey, "confirmed"),
  ]);
  const minimumBalance = BigInt(configRent) + BigInt(tokenAccountRent) * 2n + 100_000n;
  const availableBalance = BigInt(balance);
  if (availableBalance < minimumBalance) {
    throw new Error(`The admin/settlement wallet needs ${(Number(minimumBalance) / 1_000_000_000).toFixed(4)} SOL to initialize; it currently has ${(Number(availableBalance) / 1_000_000_000).toFixed(4)} SOL.`);
  }

  const discriminator = createHash("sha256").update("global:initialize").digest().subarray(0, 8);
  const data = Buffer.concat([discriminator, instanceId, settlementAuthority.toBytes(), admin.publicKey.toBytes()]);
  const instruction = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: vaultAuthority, isSigner: false, isWritable: false },
      { pubkey: usdcVault, isSigner: false, isWritable: true },
      { pubkey: usdgVault, isSigner: false, isWritable: true },
      { pubkey: usdcMint, isSigner: false, isWritable: false },
      { pubkey: usdgMint, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      { pubkey: token2022Program, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: associatedTokenProgram, isSigner: false, isWritable: false },
    ],
    data,
  });
  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({
    feePayer: admin.publicKey,
    recentBlockhash: latest.blockhash,
  }).add(instruction);
  const signature = await sendAndConfirmTransaction(connection, transaction, [admin], {
    commitment: "confirmed",
    maxRetries: 3n,
  });
  console.log("Treasury initialization confirmed on Devnet.");
  console.log(`Signature: ${signature}`);
}

console.log("Treasury addresses (both token vaults are empty until funded):");
console.log(JSON.stringify({
  admin: admin.publicKey.toBase58(),
  settlementAuthority: settlementAuthority.toBase58(),
  config: config.toBase58(),
  vaultAuthority: vaultAuthority.toBase58(),
  usdcMint: usdcMint.toBase58(),
  usdcVault: usdcVault.toBase58(),
  usdgMint: usdgMint.toBase58(),
  usdgVault: usdgVault.toBase58(),
}, null, 2));
