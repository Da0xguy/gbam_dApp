import type { CarrierCode, OrderStatus, OrderType } from "./types";

export function formatNgn(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatUsdc(amount: number): string {
  return `${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })} USDC`;
}

export function shortAddress(addr: string, chars = 4): string {
  if (!addr || addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

export function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function detectNigerianCarrier(phone: string): CarrierCode | null {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
  if (local.length < 4) return null;
  const p4 = local.slice(0, 4);
  const p5 = local.slice(0, 5);

  const mtn = [
    "0803", "0806", "0703", "0706", "0813", "0816", "0810", "0814",
    "0903", "0906", "0913", "0916", "07025", "07026", "0704",
  ];
  const airtel = [
    "0802", "0808", "0708", "0812", "0701", "0902", "0901", "0904", "0907", "0912",
  ];
  const glo = ["0805", "0807", "0705", "0815", "0811", "0905", "0915"];
  const nineMobile = ["0809", "0818", "0817", "0909", "0908"];

  if (mtn.includes(p4) || mtn.includes(p5)) return "MTN";
  if (airtel.includes(p4)) return "AIRTEL";
  if (glo.includes(p4)) return "GLO";
  if (nineMobile.includes(p4)) return "9MOBILE";
  return null;
}

export function getStatusLabel(status: OrderStatus): string {
  switch (status) {
    case "created":
      return "Awaiting USDC payment";
    case "paid":
      return "USDC confirmed";
    case "failed":
      return "Failed";
    case "vending":
      return "Vending airtime";
    case "success":
      return "Confirmed";
    case "failed_refund_needed":
      return "Vend failed · Refund ready";
    case "refunded":
      return "USDC refunded";
  }
}

export function getOrderStatusLabel(type: OrderType, status: OrderStatus): string {
  if (type === "onramp" && status === "paid") return "Delivery pending";
  return getStatusLabel(status);
}
