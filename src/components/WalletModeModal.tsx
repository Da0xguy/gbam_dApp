"use client";

import { usePrivy } from "@privy-io/react-auth";
import { Check, Copy, ShieldCheck, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";
import type { WalletProfile } from "@/lib/types";

export function WalletModeModal({
  wallet,
  onClose,
  onWalletUpdated,
}: {
  wallet: WalletProfile;
  onClose: () => void;
  onWalletUpdated: (wallet: WalletProfile) => void;
}) {
  const { user, linkEmail } = usePrivy();
  const [copied, setCopied] = useState(false);
  const [snsName, setSnsName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [snsError, setSnsError] = useState<string | null>(null);
  const methods = [
    user?.email?.address ? `Email · ${user.email.address}` : null,
    user?.google ? `Google · ${user.google.email}` : null,
    user?.apple ? `Apple · ${user.apple.email}` : null,
  ].filter((method): method is string => Boolean(method));

  async function copyAddress() {
    await navigator.clipboard.writeText(wallet.address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  async function linkSnsName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snsName.trim()) return;
    setSavingName(true);
    setSnsError(null);
    try {
      const response = await apiFetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: wallet.address, snsDomain: snsName.trim() }),
      });
      const data = (await response.json()) as { wallet?: WalletProfile; error?: string };
      if (!response.ok || !data.wallet) throw new Error(data.error ?? "Could not link that name.");
      onWalletUpdated(data.wallet);
      setSnsName("");
    } catch (cause) {
      setSnsError(cause instanceof Error ? cause.message : "Could not link that name.");
    } finally {
      setSavingName(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 p-3 backdrop-blur-xs sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="wallet-mode-title">
      <section className="w-full min-w-0 max-h-[92dvh] max-w-lg space-y-5 overflow-y-auto rounded-t-[24px] border border-border bg-surface p-4 sm:rounded-[24px] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-ash-gray">Privy account</p>
            <h2 id="wallet-mode-title" className="mt-1 text-xl font-medium tracking-tight text-ink">Wallet and sign-in</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ash-gray hover:text-ink"><X className="h-4 w-4" /></button>
        </div>

        <div className="rounded-2xl bg-subtle/70 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-ink"><ShieldCheck className="h-4 w-4 text-deep-verdant" />Signed in with</p>
          <ul className="mt-3 space-y-2 text-sm text-ash-gray">
            {methods.map((method) => <li key={method} className="flex min-w-0 items-start gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-deep-verdant" /><span className="min-w-0 break-all">{method}</span></li>)}
            {methods.length === 0 && <li>Privy authenticated account</li>}
          </ul>
          {!user?.email && <button type="button" onClick={linkEmail} className="mt-3 text-xs font-medium text-electric-iris hover:underline">Link an email address</button>}
        </div>

        <div className="space-y-2 rounded-2xl border border-border p-4">
          <p className="text-xs text-ash-gray">Solana wallet</p>
          <p className="break-all font-mono text-xs leading-5 text-ink">{wallet.address}</p>
          <button type="button" onClick={() => void copyAddress()} className="mt-1 inline-flex min-h-9 items-center gap-2 rounded-full bg-subtle px-3 text-xs font-medium text-ink">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy address"}
          </button>
        </div>

        <div className="rounded-2xl border border-border p-4">
          <p className="text-xs text-ash-gray">Solana Name Service</p>
          <p className="mt-1 text-sm font-medium text-ink">{wallet.snsSubdomain || "No .sol name linked"}</p>
          <p className="mt-1 text-xs leading-5 text-ash-gray">A linked name is checked against the address of this Privy wallet.</p>
          <form onSubmit={linkSnsName} className="mt-3 flex gap-2">
            <input value={snsName} onChange={(event) => setSnsName(event.target.value)} placeholder="yourname.sol" autoComplete="off" aria-label="Solana Name Service domain" className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-canvas px-3 text-xs outline-none focus:border-electric-iris" />
            <button type="submit" disabled={savingName || !snsName.trim()} className="min-h-10 rounded-lg bg-ink px-4 text-xs font-medium text-canvas disabled:opacity-50">{savingName ? "Checking…" : "Link name"}</button>
          </form>
          {snsError && <p role="alert" className="mt-2 text-xs text-red-600">{snsError}</p>}
        </div>
      </section>
    </div>
  );
}
