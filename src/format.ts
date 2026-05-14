import { chains } from "./chains.js";
import { SmartAlert } from "./types.js";

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function money(value: number | null | undefined, digits = 2): string | undefined {
  if (value === undefined || value === null || Number.isNaN(value)) return undefined;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits
  }).format(value);
}

function compact(value: string): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;

  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: number >= 1 ? 4 : 8
  }).format(number);
}

function dexName(dexId: string | undefined): string | undefined {
  if (!dexId) return undefined;
  const known: Record<string, string> = {
    pancakeswap: "PancakeSwap",
    uniswap: "Uniswap",
    aerodrome: "Aerodrome",
    baseswap: "BaseSwap"
  };

  return known[dexId] ?? dexId;
}

export function formatAlert(alert: SmartAlert): string {
  const chain = chains[alert.chain];
  const symbol = alert.tokenSymbol ?? alert.tokenName ?? "Unknown";
  const amount = `${compact(alert.amount)}${alert.tokenSymbol ? ` ${alert.tokenSymbol}` : ""}`;

  const lines = [
    "🚨 WalletHunter X Smart Money Alert",
    "",
    `Wallet: ${alert.walletLabel}`,
    `Action: ${alert.type}`,
    `Chain: ${chain.name}`,
    `Token: ${symbol}`,
    `Contract: ${alert.token}`,
    `Amount: ${amount}`,
    alert.valueUsd ? `Value: ${money(alert.valueUsd)}` : undefined,
    money(alert.market?.liquidityUsd, 0) ? `Liquidity: ${money(alert.market?.liquidityUsd, 0)}` : undefined,
    money(alert.market?.marketCap, 0) ? `Market Cap: ${money(alert.market?.marketCap, 0)}` : undefined,
    dexName(alert.market?.dexId) ? `DEX: ${dexName(alert.market?.dexId)}` : undefined,
    alert.market?.chartUrl ? `Chart: ${alert.market.chartUrl}` : undefined,
    `Tx: ${alert.explorerUrl}`
  ].filter(Boolean);

  return lines.join("\n");
}

export function formatLimitedAlert(alert: SmartAlert): string {
  return [
    "🚨 SMART MONEY MOVE DETECTED",
    "",
    "WalletHunter X detected activity from a tracked wallet.",
    `Action: ${alert.type}`,
    `Chain: ${chains[alert.chain].name}`,
    `Wallet: ${shortAddress(alert.wallet)}`,
    "Upgrade to premium for wallet labels, token details, real-time alerts, and transaction links."
  ].join("\n");
}

export function sampleAlert(): SmartAlert {
  return {
    txHash: "0x8f3a2d0f5d7b3c9e1a6f0a9b4e7c2d1f8a9b0c7d6e5f4a3b2c1d0e9f8a7b6c5d",
    wallet: "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
    walletLabel: "SmartWallet1",
    type: "BUY",
    chain: "bsc",
    token: "0x0000000000000000000000000000000000000000",
    tokenSymbol: "PEPE",
    tokenName: "Pepe",
    amount: "2500000",
    valueUsd: 143.2,
    explorerUrl: "https://bscscan.com/tx/0x8f3a2d0f5d7b3c9e1a6f0a9b4e7c2d1f8a9b0c7d6e5f4a3b2c1d0e9f8a7b6c5d",
    market: {
      symbol: "PEPE",
      name: "Pepe",
      priceUsd: "0.00005728",
      liquidityUsd: 82000,
      marketCap: 540000,
      dexId: "pancakeswap",
      chartUrl: "https://dexscreener.com/bsc/demo"
    }
  };
}
