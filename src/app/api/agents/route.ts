import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToUsdc } from "@/lib/rate";
import { readStore, writeStore } from "@/lib/store";
import type { AgentPass, StablecoinAsset } from "@/lib/types";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: "create" | "revoke";
      id?: string;
      name?: string;
      asset?: StablecoinAsset;
      dailyLimitNgn?: number;
    };

    const store = readStore();

    if (body.action === "revoke" && body.id) {
      const target = store.agentPasses.find((p) => p.id === body.id);
      if (!target) {
        return NextResponse.json({ error: "Agent pass not found." }, { status: 404 });
      }
      target.status = target.status === "active" ? "revoked" : "active";
      writeStore(store);
      return NextResponse.json({ agentPasses: store.agentPasses });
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
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";

    const pass: AgentPass = {
      id: `agp_${Date.now().toString(36)}`,
      name,
      asset,
      dailyLimitNgn,
      dailyLimitUsdc: ngnToUsdc(dailyLimitNgn, rate.midRateNgn),
      spentTodayUsdc: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    };

    store.agentPasses.unshift(pass);
    writeStore(store);
    return NextResponse.json({ pass, agentPasses: store.agentPasses }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to update agent pass." }, { status: 400 });
  }
}
