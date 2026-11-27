import { NextResponse } from "next/server";
import { getNgnUsdRate } from "@/lib/rate";

export async function GET() {
  const rate = await getNgnUsdRate();
  return NextResponse.json(rate, {
    headers: { "Cache-Control": "no-store" },
  });
}
