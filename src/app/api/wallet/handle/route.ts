import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import { isGbamHandleAvailable, normalizeGbamHandle } from "@/lib/gbam-handles";
import { readStore, writeStore } from "@/lib/store";

export async function PATCH(request: NextRequest) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { handle?: string };
  const handle = typeof body.handle === "string" ? normalizeGbamHandle(body.handle) : null;
  if (!handle) {
    return NextResponse.json({ error: "Choose a 3–20 character handle using letters, numbers, hyphens, or underscores." }, { status: 400 });
  }

  const store = readStore();
  const wallet = store.wallets[account.handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
  if (wallet.publicHandleChangeUsed) {
    return NextResponse.json({ error: "Your handle claim has already been used." }, { status: 409 });
  }
  if (!isGbamHandleAvailable(handle, store.wallets, wallet.handle)) {
    return NextResponse.json({ error: "That gbam! handle is already taken." }, { status: 409 });
  }

  wallet.publicHandle = handle;
  wallet.publicHandleChangeUsed = true;
  writeStore(store);
  return NextResponse.json({ ok: true, wallet });
}
