import "dotenv/config";
import { ChainKey } from "./types.js";

const required = ["TELEGRAM_BOT_TOKEN", "ADMIN_TELEGRAM_ID", "ADMIN_ACCESS_CODE"] as const;

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

export const config = {
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN!,
  adminTelegramId: process.env.ADMIN_TELEGRAM_ID!,
  adminAccessCode: process.env.ADMIN_ACCESS_CODE!,
  sessionSecret: process.env.SESSION_SECRET ?? `${process.env.ADMIN_ACCESS_CODE}:${process.env.TELEGRAM_BOT_TOKEN}`,
  port: Number(process.env.PORT ?? 3000),
  discordUrl: process.env.DISCORD_URL ?? "https://discord.com",
  twitterUrl: process.env.TWITTER_URL ?? "https://x.com",
  paymentUrl: process.env.PAYMENT_URL ?? "https://discord.com",
  rpcWss: {
    base: process.env.BASE_RPC_WSS,
    bsc: process.env.BSC_RPC_WSS,
    ethereum: process.env.ETH_RPC_WSS
  } satisfies Partial<Record<ChainKey, string | undefined>>,
  scanApiKeys: {
    base: process.env.BASESCAN_API_KEY,
    bsc: process.env.BSCSCAN_API_KEY,
    ethereum: process.env.ETHERSCAN_API_KEY
  }
};

export function isConfiguredChain(chain: ChainKey): boolean {
  return Boolean(config.rpcWss[chain]);
}
