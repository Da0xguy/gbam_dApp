type RpcEnvelope<T> = { result?: T; error?: { code?: number; message?: string } };

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function solanaRpc<T>(
  rpcUrl: string,
  id: string,
  method: string,
  params: unknown[]
): Promise<T> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });

    if (response.status === 429 || response.status === 503) {
      lastError = new Error(`Solana RPC returned HTTP ${response.status}.`);
      if (attempt < 3) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1_000, 5_000)
          : 400 * (2 ** attempt) + Math.floor(Math.random() * 200);
        await pause(delay);
        continue;
      }
      break;
    }
    if (!response.ok) throw new Error(`Solana RPC returned HTTP ${response.status}.`);

    const payload = await response.json() as RpcEnvelope<T>;
    if (payload.error) {
      lastError = new Error(payload.error.message ?? "Solana RPC returned an error.");
      if (payload.error.code === -32005 && attempt < 3) {
        await pause(400 * (2 ** attempt) + Math.floor(Math.random() * 200));
        continue;
      }
      break;
    }
    if (payload.result === undefined) throw new Error("Solana RPC returned an empty result.");
    return payload.result;
  }

  throw lastError ?? new Error("Solana RPC request failed.");
}
