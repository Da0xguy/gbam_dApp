export type OrderStatus =
  | "created"
  | "paid"
  | "vending"
  | "success"
  | "failed"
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
export type SolanaNetwork = "mainnet" | "devnet" | "testnet";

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
  /** Market USD price for each stablecoin, cross-checked against the USD/NGN FX rate. */
  usdcPriceUsd?: number;
  usdgPriceUsd?: number;
  usdcRateNgn?: number;
  usdgRateNgn?: number;
  cryptoSource?: string;
  cryptoUpdatedAt?: string;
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
  ownerHandle?: string;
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
  ownerHandle?: string;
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
  counterpartyAddress?: string;
  asset: StablecoinAsset;
  tokenProgram: "SPL Token" | "Token-2022";
  amountNgn: number;
  amountUsdc: number;
  spreadUsdc?: number;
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
  solanaNetwork?: SolanaNetwork;
  refundSignature?: string;
  paystackReference?: string;
  paystackMode?: "test" | "live" | "sandbox";
  paystackFeeNgn?: number;
  paystackTotalNgn?: number;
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
  /** Public, user-facing payment alias. `handle` remains the stable store key. */
  publicHandle?: string;
  publicHandleChangeUsed?: boolean;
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
  lastOnchainBalances?: {
    network: SolanaNetwork;
    USDC: number;
    USDG: number;
    SOL: number;
    observedAt: string;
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
  authAccounts?: Record<string, { handle: string; snsDomain?: string }>;
  onchainCursors?: Record<string, string>;
}
