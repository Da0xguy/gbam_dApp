import "server-only";

export type PaystackMode = "test" | "live";

export function getPaystackSecret(mode: PaystackMode) {
  const secretKey = process.env[`PAYSTACK_SECRET_KEY_${mode}`]?.trim();
  if (!secretKey) throw new Error(`Set PAYSTACK_SECRET_KEY_${mode} to use Paystack ${mode} mode.`);
  if (!secretKey.startsWith(mode === "test" ? "sk_test_" : "sk_live_")) {
    throw new Error(`PAYSTACK_SECRET_KEY_${mode} does not match PAYSTACK_MODE=${mode}.`);
  }
  return secretKey;
}

export function getPaystackConfig() {
  const mode = (process.env.PAYSTACK_MODE || "test").toLowerCase();
  if (mode !== "test" && mode !== "live") throw new Error("PAYSTACK_MODE must be test or live.");
  return { mode: mode as PaystackMode, secretKey: getPaystackSecret(mode as PaystackMode) };
}

export async function paystackRequest<T>(path: string, init?: RequestInit, mode?: PaystackMode): Promise<T> {
  const secretKey = mode ? getPaystackSecret(mode) : getPaystackConfig().secretKey;
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });
  const result = (await response.json()) as { status?: boolean; message?: string } & T;
  if (!response.ok || result.status === false) {
    throw new Error(result.message || `Paystack request failed (${response.status}).`);
  }
  return result;
}
