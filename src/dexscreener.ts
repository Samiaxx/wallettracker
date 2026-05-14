import { chains } from "./chains.js";
import { ChainKey, TokenMarketData } from "./types.js";

interface DexScreenerPair {
  chainId: string;
  dexId?: string;
  url?: string;
  pairCreatedAt?: number;
  baseToken?: {
    name?: string;
    symbol?: string;
  };
  info?: {
    imageUrl?: string;
  };
  priceUsd?: string;
  liquidity?: {
    usd?: number;
  };
  volume?: {
    h24?: number;
  };
  marketCap?: number;
  fdv?: number;
}

interface DexScreenerResponse {
  pairs?: DexScreenerPair[] | null;
}

export async function fetchTokenMarketData(chain: ChainKey, tokenAddress: string): Promise<TokenMarketData | undefined> {
  const chainId = chains[chain].dexscreenerChainId;
  const url = `https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`;

  try {
    const response = await fetch(url, { headers: { accept: "application/json" } });
    if (!response.ok) return undefined;

    const data = await response.json() as DexScreenerResponse;
    const pair = data.pairs
      ?.filter((candidate) => candidate.chainId === chainId)
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];

    if (!pair) return undefined;

    return {
      name: pair.baseToken?.name,
      symbol: pair.baseToken?.symbol,
      logoUrl: pair.info?.imageUrl,
      priceUsd: pair.priceUsd,
      liquidityUsd: pair.liquidity?.usd,
      marketCap: pair.marketCap ?? pair.fdv,
      volume24h: pair.volume?.h24,
      pairAgeMs: pair.pairCreatedAt ? Date.now() - pair.pairCreatedAt : undefined,
      chartUrl: pair.url,
      dexId: pair.dexId
    };
  } catch {
    return undefined;
  }
}
