import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { StablecoinAsset } from "@/lib/types";
import { getSolanaNetworkConfig } from "@/lib/solana-network";
import { solanaRpc } from "@/lib/solana-rpc";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const TOKEN_DECIMALS = 6;

function getTokenProgram(asset: StablecoinAsset) {
  return asset === "USDG" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
}

async function getAssociatedTokenAddress(owner: PublicKey, mint: PublicKey, tokenProgram: PublicKey) {
  const [address] = await PublicKey.findProgramAddress(
    [owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return address;
}

export async function buildStablecoinTransfer(args: {
  sender: string;
  recipient: string;
  asset: StablecoinAsset;
  amount: number;
}) {
  const config = getSolanaNetworkConfig();
  const mintString = args.asset === "USDG" ? config.usdgMint : config.usdcMint;
  if (!mintString) throw new Error(`The ${args.asset} mint is not configured for ${config.network}.`);
  if (!Number.isFinite(args.amount) || args.amount <= 0) throw new Error("Transfer amount must be greater than zero.");

  const sender = new PublicKey(args.sender);
  const recipient = new PublicKey(args.recipient);
  const mint = new PublicKey(mintString);
  const tokenProgram = getTokenProgram(args.asset);
  const connection = new Connection(config.rpcUrl, "confirmed");
  const source = await getAssociatedTokenAddress(sender, mint, tokenProgram);
  const destination = await getAssociatedTokenAddress(recipient, mint, tokenProgram);
  const sourceAccount = await connection.getAccountInfo(source);
  if (!sourceAccount || !sourceAccount.owner.equals(tokenProgram)) {
    throw new Error(`No ${args.asset} token account was found for this wallet on ${config.network}.`);
  }

  const instructions: TransactionInstruction[] = [];
  const destinationAccount = await connection.getAccountInfo(destination);
  if (destinationAccount) {
    if (!destinationAccount.owner.equals(tokenProgram)) {
      throw new Error("The recipient token account is owned by an unexpected token program.");
    }
  } else {
    instructions.push(new TransactionInstruction({
      programId: ASSOCIATED_TOKEN_PROGRAM_ID,
      keys: [
        { pubkey: sender, isSigner: true, isWritable: true },
        { pubkey: destination, isSigner: false, isWritable: true },
        { pubkey: recipient, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: tokenProgram, isSigner: false, isWritable: false },
      ],
      data: new Uint8Array([1]), // CreateIdempotent
    }));
  }

  const amount = BigInt(Math.round(args.amount * 10 ** TOKEN_DECIMALS));
  const data = new Uint8Array(10);
  data[0] = 12; // TransferChecked
  new DataView(data.buffer).setBigUint64(1, amount, true);
  data[9] = TOKEN_DECIMALS;
  instructions.push(new TransactionInstruction({
    programId: tokenProgram,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: sender, isSigner: true, isWritable: false },
    ],
    data,
  }));

  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({
    feePayer: sender,
    blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight,
  }).add(...instructions);
  const [walletLamports, estimatedFee] = await Promise.all([
    connection.getBalance(sender, "confirmed"),
    transaction.getEstimatedFee(connection),
  ]);
  const rentLamports = destinationAccount
    ? 0n
    : BigInt(await connection.getMinimumBalanceForRentExemption(165, "confirmed"));
  const requiredLamports = BigInt(estimatedFee ?? 5_000n) + rentLamports;
  if (BigInt(walletLamports) < requiredLamports) {
    const requiredSol = (Number(requiredLamports) / 1_000_000_000).toFixed(6);
    const availableSol = (Number(walletLamports) / 1_000_000_000).toFixed(6);
    const rentNote = rentLamports > 0n ? ", including rent for the recipient's token account," : "";
    throw new Error(`This transfer needs at least ${requiredSol} SOL${rentNote} on ${config.network}. This wallet has ${availableSol} SOL. Add ${config.network} SOL and try again.`);
  }
  const serialized = await transaction.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });

  return {
    transaction: Buffer.from(serialized).toString("base64"),
    network: config.network,
    recipient: recipient.toBase58(),
    mint: mint.toBase58(),
  };
}

type ParsedBalance = { mint: string; owner?: string; uiTokenAmount: { amount: string } };
type ParsedConfirmedTransaction = {
  transaction: { signatures: string[]; message: { accountKeys: Array<string | { pubkey: string; signer?: boolean }> } };
  meta: { err: unknown; preTokenBalances?: ParsedBalance[]; postTokenBalances?: ParsedBalance[] } | null;
};

function amountForOwner(balances: ParsedBalance[] | undefined, owner: string, mint: string) {
  return (balances ?? []).reduce((total, balance) =>
    balance.owner === owner && balance.mint === mint
      ? total + BigInt(balance.uiTokenAmount.amount)
      : total, 0n);
}

export async function verifyStablecoinTransfer(args: {
  signature: string;
  sender: string;
  recipient: string;
  asset: StablecoinAsset;
  amount: number;
}) {
  const config = getSolanaNetworkConfig();
  const mint = args.asset === "USDG" ? config.usdgMint : config.usdcMint;
  if (!mint) throw new Error(`The ${args.asset} mint is not configured for ${config.network}.`);

  const transaction = await solanaRpc<ParsedConfirmedTransaction | null>(config.rpcUrl, "gbam-transfer", "getTransaction", [args.signature, {
    commitment: "confirmed",
    encoding: "jsonParsed",
    maxSupportedTransactionVersion: 0,
  }]);
  if (!transaction) return { confirmed: false as const, network: config.network };
  if (!transaction.meta || transaction.meta.err) throw new Error("The Solana transfer failed on-chain.");
  if (transaction.transaction.signatures[0] !== args.signature) {
    throw new Error("The returned transaction signature does not match this transfer.");
  }

  const signer = transaction.transaction.message.accountKeys.some((key) =>
    typeof key !== "string" && key.pubkey === args.sender && key.signer === true
  );
  if (!signer) throw new Error("The connected wallet did not sign this transfer.");

  const expectedAmount = BigInt(Math.round(args.amount * 10 ** TOKEN_DECIMALS));
  const senderDelta = amountForOwner(transaction.meta.postTokenBalances, args.sender, mint)
    - amountForOwner(transaction.meta.preTokenBalances, args.sender, mint);
  const recipientDelta = amountForOwner(transaction.meta.postTokenBalances, args.recipient, mint)
    - amountForOwner(transaction.meta.preTokenBalances, args.recipient, mint);
  if (senderDelta !== -expectedAmount || recipientDelta !== expectedAmount) {
    throw new Error("The confirmed transaction does not match the transfer amount, asset, and recipient.");
  }

  return { confirmed: true as const, network: config.network, mint };
}
