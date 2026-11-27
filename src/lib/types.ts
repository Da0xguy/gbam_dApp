export type OrderStatus =
  | "created"
  | "paid"
  | "vending"
  | "success"
  | "failed_refund_needed"
  | "refunded";

export type OrderType =
  | "airtime"
  | "data"
  | "electricity"
  | "send"
  | "receive"
  | "onramp"
  | "cashout"
  | "crosschain"
  | "nqr";

export type StablecoinAsset = "USDC" | "USDG";

export type SigningMode =
  | "embedded-google"
  | "embedded-apple";

export type CarrierCode = "MTN" | "AIRTEL" | "GLO" | "9MOBILE";
export type BillCategory = "airtime" | "data" | "electricity";

export interface RateInfo {
  source: string;
  midRateNgn: number;
  bufferPct: number;
  effectiveRateNgn: number;
  updatedAt: string;
  isLiveSource: boolean;
}

export interface SnsResolution {
  domain: string;
  subdomain: string;
  address: string;
  ownerLabel: string;
  preferredAsset: StablecoinAsset;
  verified: boolean;
  source: "directory" | "sns-rpc" | "raw-address";
}

export interface AgentPass {
  id: string;
  name: string;
  asset: StablecoinAsset;
  dailyLimitNgn: number;
  dailyLimitUsdc: number;
  spentTodayUsdc: number;
  status: "active" | "revoked";
  createdAt: string;
}

export interface PaymentRequest {
  id: string;
  fromHandle: string;
  amountNgn: number;
  amountUsdc: number;
  asset: StablecoinAsset;
  note: string;
  reference: string;
  status: "pending" | "paid";
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  type: OrderType;
  status: OrderStatus;
  accountHandle: string;
  counterparty: string;
  asset: StablecoinAsset;
  tokenProgram: "SPL Token" | "Token-2022";
  amountNgn: number;
  amountUsdc: number;
  midRateNgn: number;
  rateNgnPerUsd: number;
  bufferPct: number;
  rateSource: string;
  feeSponsored: boolean;
  relayer: string;
  routeLabel?: string;
  reference: string;
  idempotencyKey: string;
  solanaSignature?: string;
  refundSignature?: string;
  paystackReference?: string;
  paystackMode?: "sandbox" | "live";
  carrier?: CarrierCode;
  phoneNumber?: string;
  billCategory?: BillCategory;
  merchantCommissionNgn?: number;
  failureReason?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletProfile {
  handle: string;
  snsSubdomain: string;
  displayName: string;
  email: string;
  address: string;
  role: "consumer" | "merchant";
  signingMode: SigningMode;
  balances: {
    USDC: number;
    USDG: number;
  };
  usdgAtaInitialized: boolean;
  merchantCommissionUsdc: number;
  yieldApyPct: number;
  provider: string;
}

export interface StoreSnapshot {
  wallets: Record<string, WalletProfile>;
  orders: OrderRecord[];
  agentPasses: AgentPass[];
  paymentRequests: PaymentRequest[];
}
