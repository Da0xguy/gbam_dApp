import { NextRequest, NextResponse } from "next/server";
import { KNOWN_SNS_DIRECTORY } from "@/lib/solana";
import { normalizeGbamHandle, resolveGbamHandleOrSns } from "@/lib/gbam-handles";

export async function GET(request: NextRequest) {
  const name = request.nextUrl.searchParams.get("name") ?? "";
  const trimmed = name.trim();

  if (!trimmed) {
    return NextResponse.json({
      directory: KNOWN_SNS_DIRECTORY,
    });
  }

  if (trimmed.length > 96) {
    return NextResponse.json({ error: "Handle or address is too long." }, { status: 400 });
  }

  const resolved = await resolveGbamHandleOrSns(trimmed);
  if (!resolved) {
    if (normalizeGbamHandle(trimmed)) {
      return NextResponse.json(
        { error: `No gbam! wallet is linked to ${normalizeGbamHandle(trimmed)} yet. Ask them to finish setup or use their Solana address.` },
        { status: 404 }
      );
    }
    return NextResponse.json(
      {
        error: `Could not resolve "${trimmed}". Try a @gbam.sol handle (e.g. ada@gbam.sol, amaka@gbam.sol) or a valid Solana address.`,
      },
      { status: 404 }
    );
  }

  return NextResponse.json(resolved);
}
