import { ethers } from "ethers";
import { Context, Markup, Telegraf } from "telegraf";
import { chains, chainKeys, parseChain } from "./chains.js";
import { config } from "./config.js";
import {
  addWallet,
  generateAccessCode,
  getAlertCount,
  getFreeUsers,
  getOrCreateAlertRecipients,
  getUser,
  getUserCount,
  getWalletDebug,
  getWallets,
  removeAllWallets,
  removeWallet,
  setUserPlan,
  upsertUser
} from "./db.js";
import { appEvents } from "./events.js";
import { formatAlert, formatLimitedAlert, sampleAlert } from "./format.js";
import { SmartAlert } from "./types.js";

const selectedChainByUser = new Map<number, string>();

export const bot = new Telegraf(config.telegramBotToken);

function mainKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("Start Free", "start_free"), Markup.button.callback("My ID", "my_id")],
    [Markup.button.callback("My Plan", "my_plan"), Markup.button.callback("Subscribe", "subscribe")],
    [Markup.button.callback("Get Access Code", "access_code"), Markup.button.url("Join Discord", config.discordUrl)],
    [Markup.button.callback("Latest Demo Alert", "demo_alert")]
  ]);
}

function subscribeMessage() {
  return [
    "WalletHunter X Premium",
    "",
    "Free:",
    "- Demo alerts",
    "- Delayed and blurred intelligence",
    "- Limited terminal view",
    "",
    "Premium:",
    "- Real-time smart money alerts",
    "- Token intelligence, liquidity, market cap, volume",
    "- Wallet reputation and confidence signals",
    "- Full terminal access with chart and explorer links",
    "",
    "Private Desk:",
    "- Custom wallet lists",
    "- Private bot setup",
    "- Custom alerts and group access",
    "",
    "Premium access is currently approved through our official Discord desk. Join Discord, submit payment proof, and an operator will approve your access."
  ].join("\n");
}

function telegramId(ctx: Context): string | undefined {
  return ctx.from?.id?.toString();
}

function isAdmin(ctx: Context): boolean {
  return telegramId(ctx) === config.adminTelegramId;
}

function requireAdmin(ctx: Context): boolean {
  if (!isAdmin(ctx)) {
    void ctx.reply("Admin only.");
    return false;
  }

  return true;
}

function currentChain(ctx: Context) {
  const userId = ctx.from?.id;
  const selected = userId ? selectedChainByUser.get(userId) : undefined;
  return parseChain(selected);
}

function commandText(ctx: Context): string {
  return ctx.message && "text" in ctx.message ? ctx.message.text : "";
}

bot.start((ctx) => {
  const id = telegramId(ctx);
  if (id) {
    upsertUser(id, ctx.from?.username, id === config.adminTelegramId ? "admin" : "free");
  }

  return ctx.reply([
    "Welcome to WalletHunter X — your smart money intelligence terminal.",
    "",
    "Track high-conviction wallets across Base, BSC, and Ethereum before the market reacts.",
    "",
    "Use the buttons below to get your Telegram ID, review your plan, subscribe, or preview a demo alert."
  ].join("\n"), mainKeyboard());
});

bot.help((ctx) => ctx.reply([
  "WalletHunter X Commands",
  "",
  "User:",
  "/myplan - view your access level",
  "/myid - get your Telegram ID",
  "/plans - compare free and premium",
  "/subscribe - premium access details",
  "/accesscode - get your terminal access code",
  "/resetaccesscode - rotate your access code",
  "/demo - preview a smart money alert",
  "/status - tracker status",
  "",
  "Admin:",
  "/setchain base|bsc|ethereum",
  "/addwallet 0x... label",
  "/addwalletchain bsc 0x... label",
  "/removewallet 0x...",
  "/removewalletchain bsc 0x...",
  "/removeallwallets [base|bsc|ethereum]",
  "/listwallets",
  "/makepremium telegramId durationDays",
  "/removepremium telegramId",
  "/testalert",
  "/debugwallet 0x...",
  "/broadcast message"
].join("\n")));

bot.command("setchain", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, chainValue] = commandText(ctx).trim().split(/\s+/);
  const chain = parseChain(chainValue);
  if (!chain) {
    return ctx.reply("Usage: /setchain base|bsc|ethereum");
  }

  selectedChainByUser.set(ctx.from.id, chain);
  return ctx.reply(`Active admin chain set to ${chains[chain].name}.`);
});

bot.command("addwallet", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const parts = commandText(ctx).trim().split(/\s+/);
  const address = parts[1];
  const label = parts.slice(2).join(" ").trim();

  if (!address || !ethers.isAddress(address) || !label) {
    return ctx.reply("Usage: /addwallet 0x... label");
  }

  const chain = currentChain(ctx);
  if (!chain) {
    return ctx.reply("No active chain selected. Use /setchain base|bsc|ethereum first, or use /addwalletchain chain 0x... label.");
  }

  addWallet(ethers.getAddress(address), label, chain);
  appEvents.emit("walletsChanged", chain);
  console.log(`[bot] wallet added chain=${chain} address=${ethers.getAddress(address).toLowerCase()} label="${label}"`);
  return ctx.reply(`Added ${label} on ${chains[chain].name}. Real-time subscriptions refreshed.`);
});

bot.command("addwalletchain", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const parts = commandText(ctx).trim().split(/\s+/);
  const chain = parseChain(parts[1]);
  const address = parts[2];
  const label = parts.slice(3).join(" ").trim();

  if (!chain || !address || !ethers.isAddress(address) || !label) {
    return ctx.reply("Usage: /addwalletchain base|bsc|ethereum 0x... label");
  }

  addWallet(ethers.getAddress(address), label, chain);
  appEvents.emit("walletsChanged", chain);
  console.log(`[bot] wallet added via explicit chain=${chain} address=${ethers.getAddress(address).toLowerCase()} label="${label}"`);
  return ctx.reply(`Added ${label} on ${chains[chain].name}.`);
});

bot.command("removewallet", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, address] = commandText(ctx).trim().split(/\s+/);
  if (!address || !ethers.isAddress(address)) {
    return ctx.reply("Usage: /removewallet 0x...");
  }

  const chain = currentChain(ctx);
  if (!chain) {
    return ctx.reply("No active chain selected. Use /setchain base|bsc|ethereum first, or use /removewalletchain chain 0x...");
  }

  const removed = removeWallet(ethers.getAddress(address), chain);
  if (removed) {
    appEvents.emit("walletsChanged", chain);
    console.log(`[bot] wallet removed chain=${chain} address=${ethers.getAddress(address).toLowerCase()}`);
  }

  return ctx.reply(removed ? "Wallet removed and subscriptions refreshed." : "Wallet not found on selected chain.");
});

bot.command("removewalletchain", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, chainValue, address] = commandText(ctx).trim().split(/\s+/);
  const chain = parseChain(chainValue);
  if (!chain || !address || !ethers.isAddress(address)) {
    return ctx.reply("Usage: /removewalletchain base|bsc|ethereum 0x...");
  }

  const removed = removeWallet(ethers.getAddress(address), chain);
  if (removed) {
    appEvents.emit("walletsChanged", chain);
    console.log(`[bot] wallet removed via explicit chain=${chain} address=${ethers.getAddress(address).toLowerCase()}`);
  }

  return ctx.reply(removed ? `Wallet removed from ${chains[chain].name}.` : `Wallet not found on ${chains[chain].name}.`);
});

bot.command("removeallwallets", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, chainValue] = commandText(ctx).trim().split(/\s+/);
  if (chainValue && !parseChain(chainValue)) {
    return ctx.reply("Usage: /removeallwallets [base|bsc|ethereum]");
  }

  const chain = parseChain(chainValue);
  const removed = removeAllWallets(chain ?? undefined);

  if (chain) {
    appEvents.emit("walletsChanged", chain);
  } else {
    for (const key of chainKeys) appEvents.emit("walletsChanged", key);
  }

  return ctx.reply(`Removed ${removed} wallet(s)${chain ? ` on ${chains[chain].name}` : ""}.`);
});

bot.command("listwallets", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const wallets = getWallets();
  if (!wallets.length) {
    return ctx.reply("No wallets added yet.");
  }

  return ctx.reply(chainKeys
    .map((chain) => {
      const chainWallets = wallets.filter((wallet) => wallet.chain === chain);
      if (!chainWallets.length) return `${chains[chain].name}\nNo wallets tracked.`;

      return [
        chains[chain].name,
        ...chainWallets.map((wallet) => `${wallet.label} - ${wallet.address} - alerts: ${wallet.alertCount ?? 0}`)
      ].join("\n");
    })
    .join("\n\n"));
});

bot.command("status", (ctx) => {
  const walletCount = getWallets().length;
  const configuredChains = chainKeys.filter((chain) => Boolean(config.rpcWss[chain]));

  return ctx.reply([
    "WalletHunter X Status",
    "",
    `Wallets tracked: ${walletCount}`,
    `Alerts stored: ${getAlertCount()}`,
    `Users: ${getUserCount()}`,
    `Configured chains: ${configuredChains.map((chain) => chains[chain].name).join(", ") || "none"}`,
    "Dashboard: http://localhost:3000/"
  ].join("\n"));
});

bot.command("premium", (ctx) => ctx.reply([
  "WalletHunter X Premium",
  "",
  "Premium members receive real-time smart money alerts with wallet labels, token contracts, amounts, estimated USD values, liquidity, market caps, chart links, and transaction links.",
  "",
  "Premium access is currently approved through our official Discord desk."
].join("\n")));

bot.command("subscribe", (ctx) => ctx.reply(subscribeMessage(), Markup.inlineKeyboard([
  [Markup.button.url("Join Discord", config.discordUrl)],
  [Markup.button.url("Submit Payment Proof", config.paymentUrl)]
])));

bot.command("plans", (ctx) => ctx.reply([
  "WalletHunter X Plans",
  "",
  "Free:",
  "- Demo alerts",
  "- Limited delayed notifications",
  "",
  "Premium:",
  "- Real-time wallet alerts",
  "- Full token and market data",
  "- DexScreener chart links",
  "- Base, BSC, and Ethereum tracking",
  "",
  "Private Desk:",
  "- Custom wallet lists",
  "- Private bot setup",
  "- Custom alerts and group access",
  "",
  "Premium access is currently approved through our official Discord desk."
].join("\n")));

bot.command("myid", (ctx) => {
  const id = telegramId(ctx);
  return ctx.reply(id ? `Your Telegram ID is: ${id}` : "Unable to read your Telegram ID.");
});

bot.command("myplan", (ctx) => {
  const id = telegramId(ctx);
  if (!id) return ctx.reply("Unable to read your Telegram ID.");

  const user = getUser(id);
  return ctx.reply([
    `Your WalletHunter X plan: ${user?.plan ?? "free"}`,
    user?.premiumExpiresAt ? `Premium expires: ${new Date(user.premiumExpiresAt).toUTCString()}` : undefined
  ].filter(Boolean).join("\n"));
});

bot.command("demo", (ctx) => ctx.reply(formatAlert(sampleAlert()), { link_preview_options: { is_disabled: true } }));

bot.command("accesscode", (ctx) => {
  const id = telegramId(ctx);
  if (!id) return ctx.reply("Unable to read your Telegram ID.");

  const user = getUser(id);
  if (!user || (user.plan !== "premium" && user.plan !== "admin")) {
    return ctx.reply([
      "Access codes are available to premium members.",
      "",
      "Use /subscribe to upgrade through the official Discord desk."
    ].join("\n"), Markup.inlineKeyboard([[Markup.button.url("Join Discord", config.discordUrl)]]));
  }

  const code = user.accessCodeHash ? "Your existing access code is already active. Use /resetaccesscode to rotate it." : `Your WalletHunter X access code:\n\n${generateAccessCode(id)}`;
  return ctx.reply(code);
});

bot.command("resetaccesscode", (ctx) => {
  const id = telegramId(ctx);
  if (!id) return ctx.reply("Unable to read your Telegram ID.");

  const user = getUser(id);
  if (!user || (user.plan !== "premium" && user.plan !== "admin")) {
    return ctx.reply("Only premium members can reset terminal access codes. Use /subscribe to upgrade.");
  }

  return ctx.reply(`New WalletHunter X access code:\n\n${generateAccessCode(id)}`);
});

bot.command("makepremium", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, targetId, durationValue] = commandText(ctx).trim().split(/\s+/);
  const durationDays = durationValue ? Number(durationValue) : 30;
  if (!targetId || !Number.isFinite(durationDays) || durationDays <= 0) return ctx.reply("Usage: /makepremium telegramId durationDays");

  setUserPlan(targetId, "premium", null, durationDays);
  const code = generateAccessCode(targetId);
  return ctx.reply(`User ${targetId} upgraded to premium for ${durationDays} day(s).\n\nAccess code:\n${code}`);
});

bot.command("removepremium", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, targetId] = commandText(ctx).trim().split(/\s+/);
  if (!targetId) return ctx.reply("Usage: /removepremium telegramId");

  setUserPlan(targetId, "free");
  return ctx.reply(`User ${targetId} moved to free.`);
});

bot.action("start_free", (ctx) => ctx.answerCbQuery("Use /start and /demo to preview WalletHunter X."));
bot.action("my_id", (ctx) => {
  void ctx.answerCbQuery();
  return ctx.reply(`Your Telegram ID is: ${telegramId(ctx) ?? "unavailable"}`);
});
bot.action("my_plan", (ctx) => {
  void ctx.answerCbQuery();
  const id = telegramId(ctx);
  const user = id ? getUser(id) : undefined;
  return ctx.reply(`Your WalletHunter X plan: ${user?.plan ?? "free"}`);
});
bot.action("subscribe", (ctx) => {
  void ctx.answerCbQuery();
  return ctx.reply(subscribeMessage(), Markup.inlineKeyboard([[Markup.button.url("Join Discord", config.discordUrl)]]));
});
bot.action("access_code", (ctx) => {
  void ctx.answerCbQuery();
  const id = telegramId(ctx);
  if (!id) return ctx.reply("Unable to read your Telegram ID.");
  const user = getUser(id);
  if (!user || (user.plan !== "premium" && user.plan !== "admin")) return ctx.reply("Upgrade to premium to receive a terminal access code.", Markup.inlineKeyboard([[Markup.button.url("Join Discord", config.discordUrl)]]));
  return ctx.reply(user.accessCodeHash ? "An access code is already active. Use /resetaccesscode to rotate it." : `Your WalletHunter X access code:\n\n${generateAccessCode(id)}`);
});
bot.action("demo_alert", (ctx) => {
  void ctx.answerCbQuery();
  return ctx.reply(formatAlert(sampleAlert()), { link_preview_options: { is_disabled: true } });
});

bot.command("testalert", async (ctx) => {
  if (!requireAdmin(ctx)) return;
  await ctx.reply(formatAlert(sampleAlert()), { link_preview_options: { is_disabled: true } });
});

bot.command("debugwallet", (ctx) => {
  if (!requireAdmin(ctx)) return;

  const [, address] = commandText(ctx).trim().split(/\s+/);
  if (!address || !ethers.isAddress(address)) {
    return ctx.reply("Usage: /debugwallet 0x...");
  }

  const rows = getWalletDebug(ethers.getAddress(address));
  if (!rows.length) {
    return ctx.reply("Wallet is not being tracked on any chain.");
  }

  return ctx.reply(rows.map((wallet) => [
    `${chains[wallet.chain].name}: ${wallet.label}`,
    `Address: ${wallet.address}`,
    `Alerts: ${wallet.alertCount ?? 0}`,
    `Last tx: ${wallet.lastSeenTx ?? "none"}`
  ].join("\n")).join("\n\n"));
});

bot.command("broadcast", async (ctx) => {
  if (!requireAdmin(ctx)) return;

  const message = commandText(ctx).replace(/^\/broadcast(@\w+)?\s*/i, "").trim();
  if (!message) return ctx.reply("Usage: /broadcast message");

  const users = getOrCreateAlertRecipients(config.adminTelegramId);
  let sent = 0;
  for (const user of users) {
    try {
      await bot.telegram.sendMessage(user.telegramId, `WalletHunter X Broadcast\n\n${message}`);
      sent += 1;
    } catch (error) {
      console.error(`Broadcast failed for ${user.telegramId}`, error);
    }
  }

  return ctx.reply(`Broadcast sent to ${sent} premium/admin user(s).`);
});

bot.command("alertsettings", (ctx) => ctx.reply([
  "Current alert filters:",
  "- ERC20 transfers involving watched wallets",
  "- Native ETH/BNB transfers involving watched wallets",
  "- Receipt-level BUY/SELL classification",
  "- DexScreener token enrichment",
  "- Duplicate transaction suppression"
].join("\n")));

export async function broadcastAlert(alert: SmartAlert) {
  const users = getOrCreateAlertRecipients(config.adminTelegramId);
  const freeUsers = getFreeUsers();
  const message = formatAlert(alert);

  console.log(`[telegram] dispatching alert tx=${alert.txHash} chain=${alert.chain} type=${alert.type} recipients=${users.length}`);

  for (const user of users) {
    try {
      await bot.telegram.sendMessage(user.telegramId, message, { link_preview_options: { is_disabled: true } });
      console.log(`[telegram] sent alert to ${user.telegramId}`);
    } catch (error) {
      console.error(`Failed to send alert to ${user.telegramId}`, error);
    }
  }

  if (freeUsers.length) {
    const limited = formatLimitedAlert(alert);
    console.log(`[telegram] scheduling delayed limited alert for ${freeUsers.length} free user(s)`);
    setTimeout(() => {
      for (const user of freeUsers) {
        void bot.telegram.sendMessage(user.telegramId, limited, { link_preview_options: { is_disabled: true } })
          .catch((error) => console.error(`Failed to send delayed alert to ${user.telegramId}`, error));
      }
    }, 10 * 60 * 1000);
  }
}

export async function sendLimitedAlert(telegramId: string, alert: SmartAlert) {
  await bot.telegram.sendMessage(telegramId, formatLimitedAlert(alert), { link_preview_options: { is_disabled: true } });
}
