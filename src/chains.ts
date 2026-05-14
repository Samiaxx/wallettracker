import { ChainKey } from "./types.js";

export const chains: Record<ChainKey, {
  name: string;
  nativeSymbol: string;
  explorerTxBaseUrl: string;
  dexscreenerChainId: string;
}> = {
  base: {
    name: "Base",
    nativeSymbol: "ETH",
    explorerTxBaseUrl: "https://basescan.org/tx/",
    dexscreenerChainId: "base"
  },
  bsc: {
    name: "BSC",
    nativeSymbol: "BNB",
    explorerTxBaseUrl: "https://bscscan.com/tx/",
    dexscreenerChainId: "bsc"
  },
  ethereum: {
    name: "Ethereum",
    nativeSymbol: "ETH",
    explorerTxBaseUrl: "https://etherscan.io/tx/",
    dexscreenerChainId: "ethereum"
  }
};

export const chainKeys = Object.keys(chains) as ChainKey[];

export function parseChain(value: string | undefined): ChainKey | null {
  const normalized = value?.toLowerCase();
  return chainKeys.includes(normalized as ChainKey) ? normalized as ChainKey : null;
}
