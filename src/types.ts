export type ChainKey = "base" | "bsc" | "ethereum";

export type UserPlan = "free" | "premium" | "admin";

export type AlertType = "BUY" | "SELL" | "TRANSFER";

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
}
