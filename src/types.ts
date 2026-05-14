export type ChainKey = "base" | "bsc" | "ethereum";

export type UserPlan = "free" | "premium" | "admin";

export type AlertType = "BUY" | "SELL" | "TRANSFER" | "TOKEN_RECEIVE" | "TOKEN_SEND" | "NEW_WALLET_ACTIVITY";

export interface WalletRecord {
  id: number;
  address: string;
  label: string;
  chain: ChainKey;
  createdAt: string;
  lastSeenTx?: string | null;
  alertCount?: number;
}

export interface UserRecord {
  telegramId: string;
  username: string | null;
  plan: UserPlan;
  createdAt: string;
  premiumExpiresAt?: string | null;
  accessCodeHash?: string | null;
  lastLoginAt?: string | null;
}

export interface TokenMarketData {
  name?: string;
  symbol?: string;
  logoUrl?: string;
  priceUsd?: string;
  liquidityUsd?: number;
  marketCap?: number;
  volume24h?: number;
  pairAgeMs?: number;
  chartUrl?: string;
  dexId?: string;
}

export interface SmartAlert {
  txHash: string;
  wallet: string;
  walletLabel: string;
  token: string;
  tokenSymbol?: string;
  tokenName?: string;
  amount: string;
  valueUsd?: number;
  chain: ChainKey;
  type: AlertType;
  explorerUrl: string;
  market?: TokenMarketData;
  createdAt?: string;
  source?: "live" | "demo";
}

export interface AlertRecord {
  txHash: string;
  wallet: string;
  walletLabel: string | null;
  token: string;
  tokenSymbol: string | null;
  amount: string | null;
  valueUsd: number | null;
  chain: ChainKey;
  type: AlertType;
  explorerUrl: string | null;
  chartUrl: string | null;
  createdAt: string;
  source?: "live" | "demo" | null;
  liquidityUsd?: number | null;
  marketCap?: number | null;
  volume24h?: number | null;
  dexId?: string | null;
}

export interface SubscriptionRecord {
  id: number;
  telegramId: string;
  plan: UserPlan;
  status: "active" | "expired" | "revoked" | "manual_review";
  startedAt: string;
  expiresAt: string | null;
  source: string;
}

export interface SystemLogRecord {
  id: number;
  level: "info" | "warn" | "error";
  message: string;
  context: string | null;
  createdAt: string;
}
