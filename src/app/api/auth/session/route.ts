import { after, NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate } from "@/lib/rate";
import { resolveSnsOrAddress } from "@/lib/solana";
import { getPrivyLinkedWallets, getPrivyUser, verifyPrivyToken } from "@/lib/privy-server";
import { readStore, writeStore } from "@/lib/store";
import { withLiveBalances } from "@/lib/solana-balance";
import { syncWalletOnchainActivity } from "@/lib/solana-activity";
import type { WalletProfile } from "@/lib/types";
import { isGbamHandleAvailable, normalizeGbamHandle } from "@/lib/gbam-handles";

export const dynamic = "force-dynamic";

function getWalletForIdentity(userId: string) {
  const store = readStore();
  const account = store.authAccounts?.[userId];
  return account ? { store, account, wallet: store.wallets[account.handle] } : { store, account: null, wallet: null };
}

export async function GET(request: NextRequest) {
  const userId = await verifyPrivyToken(request);
  if (!userId) return NextResponse.json({ error: "Sign in with Privy to continue." }, { status: 401 });

  try {
    const linkedWallets = await getPrivyLinkedWallets(userId);
    const identity = getWalletForIdentity(userId);
    const { store } = identity;
    let account = identity.account;
    let wallet = identity.wallet;
    if (!linkedWallets.length) {
      return NextResponse.json({ needsWallet: true, needsOnboarding: true });
    }
    if (!account || !wallet) {
      const legacyWallet = linkedWallets
        .map((linked) => Object.values(store.wallets).find((profile) => profile.address === linked.address))
        .find((profile) => profile !== undefined);
      if (!legacyWallet) {
        return NextResponse.json({ needsOnboarding: true, linkedWallets, accountType: "new-user" });
      }

      // Privy proves control of this wallet. Restore a missing account mapping
      // automatically so returning users do not repeat handle setup.
      store.authAccounts ??= {};
      account = { handle: legacyWallet.handle, ...(legacyWallet.snsSubdomain ? { snsDomain: legacyWallet.snsSubdomain } : {}) };
      store.authAccounts[userId] = account;
      legacyWallet.publicHandle ??= legacyWallet.handle;
      legacyWallet.publicHandleChangeUsed ??= false;
      writeStore(store);
      wallet = legacyWallet;
    }
    if (!linkedWallets.some((linkedWallet) => linkedWallet.address === wallet.address)) {
      return NextResponse.json({ error: "Your gbam! wallet is no longer linked to this Privy account." }, { status: 403 });
    }

    // History is best-effort and can require many slow RPC reads. Start it after
    // returning the current wallet snapshot so it never blocks sign-in.
    after(() => syncWalletOnchainActivity(wallet.handle));
    const [rate, live] = await Promise.all([
      getNgnUsdRate(),
      withLiveBalances(wallet),
    ]);
    const refreshedStore = readStore();
    const refreshedWallet = live.wallet ?? refreshedStore.wallets[wallet.handle] ?? wallet;
    const orders = refreshedStore.orders
      .filter((order) => order.accountHandle === refreshedWallet.handle)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return NextResponse.json({
      needsOnboarding: false,
      accountType: "returning",
      ...live,
      rate,
      orders,
      agentPasses: refreshedStore.agentPasses.filter((pass) => pass.ownerHandle === refreshedWallet.handle),
      paymentRequests: refreshedStore.paymentRequests.filter((item) => item.ownerHandle === refreshedWallet.handle),
      snsDomain: account.snsDomain ?? null,
    });
  } catch {
    return NextResponse.json({ error: "Could not load your Privy wallet." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const userId = await verifyPrivyToken(request);
  if (!userId) return NextResponse.json({ error: "Sign in with Privy to continue." }, { status: 401 });

  try {
    const body = (await request.json()) as { address?: string; publicHandle?: string; snsDomain?: string };
    const address = body.address?.trim() ?? "";
    const privyUser = await getPrivyUser(userId);
    const email = privyUser.linked_accounts.find((linked) => linked.type === "email")?.address ?? "";
    const linkedWallets = await getPrivyLinkedWallets(userId);
    if (!linkedWallets.some((wallet) => wallet.address === address)) {
      return NextResponse.json({ error: "Choose a Solana wallet linked to your Privy account." }, { status: 403 });
    }

    let snsDomain: string | undefined;
    if (body.snsDomain?.trim()) {
      const resolved = await resolveSnsOrAddress(body.snsDomain.trim());
      if (!resolved || resolved.source === "raw-address" || !resolved.domain.endsWith(".sol") || resolved.address !== address) {
        return NextResponse.json(
          { error: "That .sol name does not resolve to your Privy wallet." },
          { status: 400 }
        );
      }
      snsDomain = resolved.domain;
    }

    const store = readStore();
    store.authAccounts ??= {};
    const existing = store.authAccounts[userId];
    const requestedHandle = body.publicHandle?.trim() ? normalizeGbamHandle(body.publicHandle) : null;
    if (body.publicHandle?.trim() && !requestedHandle) {
      return NextResponse.json({ error: "Choose a 3–20 character handle using letters, numbers, hyphens, or underscores." }, { status: 400 });
    }
    if (existing) {
      const existingWallet = store.wallets[existing.handle];
      if (!existingWallet || existingWallet.address !== address) {
        return NextResponse.json({ error: "This account is linked to a different wallet." }, { status: 409 });
      }
      if (requestedHandle && requestedHandle !== (existingWallet.publicHandle ?? existingWallet.handle)) {
        return NextResponse.json({ error: "Your account is already set up. You can claim a handle once in Settings if you skipped it." }, { status: 409 });
      }
      if (snsDomain) {
        existing.snsDomain = snsDomain;
        existingWallet.snsSubdomain = snsDomain;
      }
      writeStore(store);
      return NextResponse.json({ ok: true, wallet: existingWallet });
    }

    // Reconnect legacy gbam profiles by their Privy-verified wallet address.
    // This preserves their existing balances and activity instead of creating a duplicate.
    const legacyWallet = Object.values(store.wallets).find((profile) => profile.address === address);
    if (legacyWallet) {
      if (requestedHandle && requestedHandle !== (legacyWallet.publicHandle ?? legacyWallet.handle)) {
        if (!isGbamHandleAvailable(requestedHandle, store.wallets, legacyWallet.handle)) {
          return NextResponse.json({ error: "That gbam! handle is already taken." }, { status: 409 });
        }
        legacyWallet.publicHandle = requestedHandle;
        legacyWallet.publicHandleChangeUsed = true;
      }
      if (snsDomain) legacyWallet.snsSubdomain = snsDomain;
      store.authAccounts[userId] = {
        handle: legacyWallet.handle,
        ...(snsDomain ? { snsDomain } : {}),
      };
      writeStore(store);
      return NextResponse.json({ ok: true, wallet: legacyWallet, accountType: "existing-wallet" });
    }

    let handle = `user_${address.slice(-8).toLowerCase()}@gbam.sol`;
    let publicHandle = requestedHandle ?? handle;
    if (!isGbamHandleAvailable(publicHandle, store.wallets)) {
      if (requestedHandle) return NextResponse.json({ error: "That gbam! handle is already taken." }, { status: 409 });
      do {
        const suffix = Math.random().toString(36).slice(2, 6);
        publicHandle = `user_${address.slice(-8).toLowerCase()}_${suffix}@gbam.sol`;
      } while (!isGbamHandleAvailable(publicHandle, store.wallets));
    }
    if (store.wallets[handle]) {
      handle = `user_${address.slice(-8).toLowerCase()}_${Math.random().toString(36).slice(2, 6)}@gbam.sol`;
      if (!requestedHandle) publicHandle = handle;
    }

    const wallet: WalletProfile = {
      handle,
      publicHandle,
      publicHandleChangeUsed: Boolean(requestedHandle),
      snsSubdomain: snsDomain ?? "",
      displayName: email.includes("@") ? email.split("@")[0] : "gbam! user",
      email,
      address,
      role: "consumer",
      signingMode: "embedded-google",
      balances: { USDC: 0, USDG: 0 },
      usdgAtaInitialized: false,
      merchantCommissionUsdc: 0,
      yieldApyPct: 0,
      provider: "Privy Embedded Wallet",
    };
    store.wallets[handle] = wallet;
    store.authAccounts[userId] = { handle, ...(snsDomain ? { snsDomain } : {}) };
    writeStore(store);
    return NextResponse.json({ ok: true, wallet, accountType: "new-user" }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to complete account setup." }, { status: 400 });
  }
}
