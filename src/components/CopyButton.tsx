"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copyValue() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copyValue()}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? "Copied" : `Copy ${label}`}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ash-gray hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-electric-iris"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-deep-verdant" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}
