import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToAsset } from "@/lib/rate";
import { readStore, writeStore } from "@/lib/store";
import type { AgentPass, StablecoinAsset } from "@/lib/types";
import { getAuthenticatedAccount } from "@/lib/privy-server";

export async function POST(request: NextRequest) {
  try {
    const account = await getAuthenticatedAccount(request);
    if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    const body = (await request.json()) as {
      action?: "create" | "revoke";
      id?: string;
      name?: string;
      asset?: StablecoinAsset;
      dailyLimitNgn?: number;
    };

    const store = readStore();

    if (body.action === "revoke" && body.id) {
      const target = store.agentPasses.find((p) => p.id === body.id && p.ownerHandle === account.handle);
      if (!target) {
        return NextResponse.json({ error: "Agent pass not found." }, { status: 404 });
      }
      target.status = target.status === "active" ? "revoked" : "active";
      writeStore(store);
      return NextResponse.json({ agentPasses: store.agentPasses.filter((pass) => pass.ownerHandle === account.handle) });
    }

    const name = body.name?.trim();
    const dailyLimitNgn = Number(body.dailyLimitNgn);
    if (!name || name.length > 48) {
      return NextResponse.json({ error: "Provide an agent pass name." }, { status: 400 });
    }
    if (!Number.isFinite(dailyLimitNgn) || dailyLimitNgn < 500 || dailyLimitNgn > 1_000_000) {
      return NextResponse.json(
        { error: "Daily limit must be between ₦500 and ₦1,000,000." },
        { status: 400 }
      );
    }

    const rate = await getNgnUsdRate();
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt || rate.midRateNgn <= 0) {
      return NextResponse.json({ error: "Live FX and stablecoin market pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";

    const pass: AgentPass = {
      id: `agp_${Date.now().toString(36)}`,
      ownerHandle: account.handle,
      name,
      asset,
      dailyLimitNgn,
      dailyLimitUsdc: ngnToAsset(dailyLimitNgn, rate, asset),
      spentTodayUsdc: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    };

    store.agentPasses.unshift(pass);
    writeStore(store);
    return NextResponse.json({ pass, agentPasses: store.agentPasses.filter((item) => item.ownerHandle === account.handle) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to update agent pass." }, { status: 400 });
  }
}
