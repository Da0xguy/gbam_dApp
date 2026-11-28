import * as anchor from "@anchor-lang/core";
import * as web3 from "@solana/web3.js";
import type { GbamTreasury } from "../target/types/gbam_treasury";

// Configure the client to use the local cluster
anchor.setProvider(anchor.AnchorProvider.env());

const program = anchor.workspace.GbamTreasury as anchor.Program<GbamTreasury>;


(async () => {
// Client
console.log("My address:", program.provider.publicKey.toString());
const balance = await program.provider.connection.getBalance(program.provider.publicKey);
console.log(`My balance: ${balance / web3.LAMPORTS_PER_SOL} SOL`);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
