import express from "express";
import { clearSession, isAdminLogin, memberLoginRole, readSession, requireAdminAuth, requireMemberAuth, requirePremiumAuth, setAdminSession, setMemberSession } from "./auth.js";
import { chainKeys, chains, parseChain } from "./chains.js";
import { config } from "./config.js";
import { getAlertCount, getRecentAlerts, getUserCount, getUsers, getWallets } from "./db.js";
import { AlertRecord, ChainKey, WalletRecord } from "./types.js";

type DemoTrade = {
  wallet: string;
  action: "BUY" | "SELL" | "TRANSFER";
  chain: ChainKey;
  token: string;
  logo: string;
  value: number;
  liquidity: number;
  marketCap: number;
  confidence: number;
  whale: boolean;
  pnl: number;
  age: string;
  dex: string;
  chart: string;
};

const demoTrades: DemoTrade[] = [
  { wallet: "Wintermute Scanner", action: "BUY", chain: "bsc", token: "PEPE", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=pepe", value: 18420, liquidity: 820000, marketCap: 14500000, confidence: 92, whale: true, pnl: 41.8, age: "2m ago", dex: "PancakeSwap", chart: "https://dexscreener.com" },
  { wallet: "Base Sniper 7", action: "BUY", chain: "base", token: "AERO", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=aero", value: 7320, liquidity: 2100000, marketCap: 98000000, confidence: 88, whale: false, pnl: 26.4, age: "5m ago", dex: "Aerodrome", chart: "https://dexscreener.com/base" },
  { wallet: "SmartWallet1", action: "SELL", chain: "ethereum", token: "LINK", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=link", value: 52110, liquidity: 12000000, marketCap: 8400000000, confidence: 81, whale: true, pnl: 63.2, age: "9m ago", dex: "Uniswap", chart: "https://dexscreener.com/ethereum" },
  { wallet: "Alpha Desk", action: "BUY", chain: "bsc", token: "CAKE", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=cake", value: 11800, liquidity: 4800000, marketCap: 620000000, confidence: 76, whale: false, pnl: 18.9, age: "14m ago", dex: "PancakeSwap", chart: "https://dexscreener.com/bsc" }
];

function esc(value: unknown): string {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function shortHash(value: string | null | undefined): string {
  if (!value) return "none";
  return `${value.slice(0, 8)}...${value.slice(-6)}`;
}

function money(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits }).format(value);
}

function chainBadge(chain: ChainKey) {
  return `<span class="pill ${chain}">${chains[chain].name}</span>`;
}

function scoreFor(wallet: WalletRecord): number {
  const seed = wallet.address.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) + wallet.chain.length * 19;
  return 62 + (seed % 36);
}

function alertToDemo(alert: AlertRecord): DemoTrade {
  return {
    wallet: alert.walletLabel ?? shortHash(alert.wallet),
    action: alert.type,
    chain: alert.chain,
    token: alert.tokenSymbol ?? shortHash(alert.token),
    logo: `https://api.dicebear.com/8.x/identicon/svg?seed=${encodeURIComponent(alert.token)}`,
    value: alert.valueUsd ?? 0,
    liquidity: 0,
    marketCap: 0,
    confidence: 84,
    whale: (alert.valueUsd ?? 0) > 10000,
    pnl: 22,
    age: "live",
    dex: "DEX",
    chart: alert.chartUrl ?? "#"
  };
}

function styles() {
  return `<style>
    :root {
      color-scheme: dark;
      --bg:#05070b; --panel:rgba(13,18,28,.9); --panel2:rgba(22,30,45,.92); --line:rgba(148,163,184,.2);
      --text:#f8fbff; --muted:#94a3b8; --green:#2dd4bf; --blue:#60a5fa; --amber:#f59e0b; --red:#fb7185;
    }
    [data-theme="light"] {
      color-scheme: light;
      --bg:#f4f7fb; --panel:rgba(255,255,255,.9); --panel2:#eef4ff; --line:rgba(15,23,42,.14);
      --text:#07111f; --muted:#536179; --green:#0f9f8f; --blue:#2563eb; --amber:#b45309; --red:#e11d48;
    }
    *{box-sizing:border-box} body{margin:0;min-height:100vh;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--text);background:radial-gradient(circle at 16% 8%,rgba(45,212,191,.18),transparent 28%),radial-gradient(circle at 84% 10%,rgba(96,165,250,.16),transparent 25%),var(--bg)}
    a{color:inherit}.shell{width:min(1400px,calc(100% - 32px));margin:0 auto}.panel,.card{border:1px solid var(--line);border-radius:8px;background:var(--panel);box-shadow:inset 0 1px 0 rgba(255,255,255,.05)}.panel{padding:18px}.grid{display:grid;gap:16px}
    nav{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:20px 0}.brand{display:flex;align-items:center;gap:10px;font-weight:900;text-decoration:none}.mark{width:34px;height:34px;border-radius:8px;display:grid;place-items:center;background:linear-gradient(135deg,var(--green),var(--blue));color:#03110f}.navlinks{display:flex;align-items:center;gap:15px;color:var(--muted);font-size:14px}.navlinks a{text-decoration:none}
    .btn,button{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:9px 14px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text);text-decoration:none;font-weight:750;cursor:pointer}.btn.primary,button.primary{border:0;color:#04110f;background:linear-gradient(135deg,var(--green),#a7f3d0);box-shadow:0 0 30px rgba(45,212,191,.22)}.btn.locked{color:#fde68a;border-color:rgba(245,158,11,.35);background:rgba(245,158,11,.10)}
    h1,h2,h3,p{margin-top:0}h1{font-size:clamp(42px,7vw,86px);line-height:.96;letter-spacing:0;margin-bottom:18px}.muted{color:var(--muted)}.eyebrow{color:var(--green);font-size:12px;text-transform:uppercase;font-weight:900;letter-spacing:.13em}.pill{display:inline-flex;gap:6px;border-radius:999px;padding:4px 9px;font-size:12px;font-weight:850}.base{background:rgba(96,165,250,.18);color:#60a5fa}.bsc{background:rgba(245,158,11,.18);color:#f59e0b}.ethereum{background:rgba(45,212,191,.16);color:#0f9f8f}.BUY{color:var(--green)}.SELL{color:var(--red)}.TRANSFER{color:var(--blue)}
    .pulse{width:9px;height:9px;border-radius:999px;background:var(--green);box-shadow:0 0 0 0 rgba(45,212,191,.7);animation:pulse 1.8s infinite}@keyframes pulse{70%{box-shadow:0 0 0 12px rgba(45,212,191,0)}}@keyframes streamIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}.blurred{filter:blur(4px);opacity:.58;user-select:none}
    .hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(390px,.85fr);gap:24px;align-items:center;padding:42px 0 30px}.hero p{max-width:720px;color:var(--muted);font-size:19px;line-height:1.65}.hero-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:26px}.sections{grid-template-columns:repeat(3,minmax(0,1fr));margin:22px 0}.stat-grid,.chain-grid{grid-template-columns:repeat(4,minmax(0,1fr));}.stat{padding:18px}.stat span,.mini-grid span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;font-weight:850}.stat strong{display:block;margin-top:10px;font-size:32px}
    .trade{padding:14px;animation:streamIn .45s ease both}.live-feed{display:grid;gap:12px;max-height:760px;overflow:hidden}.terminal-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(360px,.85fr);gap:16px}.terminal-hero{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:16px;padding:22px 0}.wallet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.score-ring{width:76px;height:76px;border-radius:999px;display:grid;place-items:center;margin:14px 0;background:conic-gradient(var(--green) var(--score),rgba(148,163,184,.16) 0)}.score-ring span{width:58px;height:58px;display:grid;place-items:center;border-radius:999px;background:var(--bg);font-weight:900}.mini-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.lockline{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px;border-radius:8px;border:1px solid rgba(245,158,11,.25);background:rgba(245,158,11,.08);color:#f59e0b}.locked-card{position:relative;overflow:hidden}.locked-card:after{content:"Premium locked";position:absolute;inset:auto 14px 14px 14px;display:grid;place-items:center;min-height:40px;border-radius:8px;background:rgba(245,158,11,.16);color:#f59e0b;border:1px solid rgba(245,158,11,.3);font-weight:850}
    .chart{display:flex;align-items:end;gap:7px;height:150px}.bar{flex:1;border-radius:6px 6px 0 0;background:linear-gradient(180deg,var(--green),rgba(96,165,250,.45));min-height:24px}table{width:100%;border-collapse:collapse}th,td{padding:12px 10px;border-bottom:1px solid var(--line);text-align:left;font-size:14px}th{color:var(--muted);font-size:12px;text-transform:uppercase}.table-wrap{overflow-x:auto}
    input{width:100%;min-height:46px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text);padding:0 12px;margin:8px 0 14px}.error{border:1px solid rgba(251,113,133,.35);background:rgba(251,113,133,.10);color:var(--red);border-radius:8px;padding:12px;margin:14px 0}.loader{display:none;align-items:center;gap:8px;color:var(--green);margin-top:12px}.spinner{width:16px;height:16px;border-radius:999px;border:2px solid rgba(45,212,191,.25);border-top-color:var(--green);animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
    @media(max-width:1060px){.hero,.terminal-hero,.terminal-layout,.sections{grid-template-columns:1fr}.stat-grid,.chain-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:760px){.navlinks{display:none}.wallet-grid,.stat-grid,.chain-grid{grid-template-columns:1fr}.shell{width:min(100% - 20px,1400px)}table{min-width:760px}}
  </style>`;
}

function themeScript() {
  return `<script>
    const savedTheme=localStorage.getItem("whx_theme")||"dark";
    document.documentElement.dataset.theme=savedTheme;
    function toggleTheme(){const next=document.documentElement.dataset.theme==="light"?"dark":"light";document.documentElement.dataset.theme=next;localStorage.setItem("whx_theme",next)}
    document.addEventListener("submit",(event)=>{const form=event.target;if(form?.dataset?.loading){const loader=form.querySelector(".loader");const button=form.querySelector("button");if(loader)loader.style.display="flex";if(button){button.textContent="Checking access...";button.disabled=true}}});
  </script>`;
}

function nav(active: "home" | "terminal" | "member" | "admin") {
  return `<nav>
    <a class="brand" href="/"><span class="mark">X</span><span>WalletHunter X</span></a>
    <div class="navlinks">
      <a href="/" ${active === "home" ? "style='color:var(--text)'" : ""}>Home</a>
      <a href="/#pricing">Pricing</a>
      <a href="/terminal" ${active === "terminal" ? "style='color:var(--text)'" : ""}>Terminal</a>
      <a href="/login" ${active === "member" ? "style='color:var(--text)'" : ""}>Member Login</a>
      <a href="/admin/login" ${active === "admin" ? "style='color:var(--text)'" : ""}>Admin Login</a>
    </div>
    <button type="button" onclick="toggleTheme()">Theme</button>
  </nav>`;
}

function tradeCard(trade: DemoTrade, locked = false) {
  return `<div class="card trade ${locked ? "blurred" : ""}">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
      <div style="display:flex;align-items:center;gap:10px"><img src="${esc(trade.logo)}" alt="" style="width:38px;height:38px;border-radius:999px;background:#172033"/><div><strong>${trade.action === "BUY" ? "New smart money trade" : "Wallet active now"}</strong><div class="muted">${esc(trade.wallet)} ${trade.action} ${esc(trade.token)}</div></div></div>${chainBadge(trade.chain)}
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:14px"><div><span class="muted">Value</span><strong style="display:block">${money(trade.value)}</strong></div><div><span class="muted">MCap</span><strong style="display:block">${money(trade.marketCap)}</strong></div><div><span class="muted">PnL</span><strong class="${trade.pnl > 0 ? "BUY" : "SELL"}" style="display:block">+${trade.pnl.toFixed(1)}%</strong></div><div><span class="muted">Confidence</span><strong style="display:block">${trade.confidence}%</strong></div></div>
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-top:12px"><span class="muted">${trade.dex} • ${trade.age} ${trade.whale ? "• Whale" : ""}</span><a class="btn" href="${esc(trade.chart)}" target="_blank">Chart</a></div>
  </div>`;
}

function walletAnalytics(wallet: WalletRecord) {
  const score = scoreFor(wallet);
  return `<div class="card" style="padding:15px"><div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div><strong>${esc(wallet.label)}</strong><div class="muted">${shortHash(wallet.address)}</div></div>${chainBadge(wallet.chain)}</div><div class="score-ring" style="--score:${score * 3.6}deg"><span>${score}</span></div><div class="mini-grid"><div><span>Win rate</span><strong>${Math.min(94, 48 + (score % 45))}%</strong></div><div><span>ROI</span><strong>+${(8 + ((score * 1.7) % 84)).toFixed(1)}%</strong></div><div><span>Trades</span><strong>${wallet.alertCount ?? 0}</strong></div><div><span>Last active</span><strong>${wallet.lastSeenTx ? "Live" : "Watching"}</strong></div></div></div>`;
}

function page(title: string, active: Parameters<typeof nav>[0], body: string) {
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title>${styles()}</head><body><div class="shell">${nav(active)}${body}</div>${themeScript()}</body></html>`;
}

function landingHtml() {
  return page("WalletHunter X - Smart Money Terminal", "home", `
    <section class="hero"><div><div class="eyebrow">Smart money before the market reacts</div><h1>Track smart money before the market reacts.</h1><p>WalletHunter X watches high-signal wallets across Base, BSC, and Ethereum, enriches every move with token intelligence, and delivers trader-ready alpha directly to Telegram.</p><div class="hero-actions"><a class="btn primary" href="/login">Start Free</a><a class="btn locked" href="/login">Go Premium</a><a class="btn" href="/terminal">Open Terminal</a></div></div><div class="panel"><div style="display:flex;justify-content:space-between;margin-bottom:12px"><span class="muted" style="display:flex;align-items:center;gap:8px"><span class="pulse"></span> Live demo alerts</span><span class="muted">Wallet active now</span></div><div class="grid" id="landing-stream">${demoTrades.slice(0, 3).map((trade) => tradeCard(trade)).join("")}</div></div></section>
    <section class="grid stat-grid"><div class="panel stat"><span>Chains monitored</span><strong>3</strong></div><div class="panel stat"><span>Signal latency</span><strong>Live</strong></div><div class="panel stat"><span>Alert context</span><strong>DEX+</strong></div><div class="panel stat"><span>Access model</span><strong>Premium</strong></div></section>
    <section class="grid sections"><div class="panel"><h2>Token Intelligence</h2><p class="muted">Logo, symbol, liquidity, market cap, volume, DEX, and chart links in every premium alert.</p></div><div class="panel"><h2>Wallet Reputation</h2><p class="muted">Estimated win rate, ROI, trades, last active time, and reputation scores.</p></div><div class="panel"><h2>Live Alpha Feed</h2><p class="muted">Streaming trade cards make the product feel active even while real wallets are quiet.</p></div></section>
    <section id="pricing" class="grid sections"><div class="panel"><h2>Free</h2><h1 style="font-size:40px">$0</h1><p class="muted">Demo and blurred delayed alerts.</p><a class="btn" href="/login">Start Free</a></div><div class="panel"><h2>Premium</h2><h1 style="font-size:40px">$49</h1><p class="muted">Real-time alerts, full token intelligence, chart links, and smart wallet analytics.</p><a class="btn primary" href="/login">Go Premium</a></div><div class="panel"><h2>Private Desk</h2><h1 style="font-size:40px">Custom</h1><p class="muted">Operator-grade tooling for paid groups.</p><a class="btn" href="/admin/login">Admin Login</a></div></section>
    <section class="grid sections"><div class="panel"><p>"Caught rotations before CT noticed."</p><span class="muted">Alpha group operator</span></div><div class="panel"><p>"Feels like an on-chain desk in Telegram."</p><span class="muted">BSC trader</span></div><div class="panel"><p>"Liquidity context makes alerts actionable."</p><span class="muted">Base sniper</span></div></section>
    <section class="panel" style="margin-bottom:38px"><h2>FAQ</h2><p class="muted"><strong>Is this financial advice?</strong> No. WalletHunter X is an intelligence and alerting product.</p><p class="muted"><strong>Do free users see real alerts?</strong> Free users see limited, delayed, or blurred alerts. Premium gets live signals.</p></section>${streamScript("landing-stream")}`);
}

function loginHtml(kind: "member" | "admin", error?: string) {
  const isAdmin = kind === "admin";
  return page(isAdmin ? "WalletHunter X Admin Login" : "WalletHunter X Member Login", isAdmin ? "admin" : "member", `
    <section style="min-height:calc(100vh - 90px);display:grid;place-items:center"><div class="panel" style="width:min(520px,100%);padding:28px"><div class="eyebrow">${isAdmin ? "Owner/operator access" : "Member access"}</div><h1 style="font-size:44px">${isAdmin ? "Admin Login" : "Member Login"}</h1><p class="muted">${isAdmin ? "Use your owner Telegram ID and admin access code." : "Use your Telegram ID and member access code. No admin code required."}</p>${error ? `<div class="error">${esc(error)}</div>` : ""}<form method="post" action="${isAdmin ? "/admin/login" : "/login"}" data-loading="true"><label class="muted" for="telegramId">Telegram ID</label><input id="telegramId" name="telegramId" placeholder="8231912962" autocomplete="username" required/><label class="muted" for="accessCode">${isAdmin ? "Admin access code" : "Member access code"}</label><input id="accessCode" name="accessCode" placeholder="${isAdmin ? "Admin access code" : "Member access code"}" type="password" autocomplete="current-password" required/><button class="primary" type="submit" style="width:100%">${isAdmin ? "Unlock Admin Dashboard" : "Enter Terminal"}</button><div class="loader"><span class="spinner"></span><span>Verifying secure session...</span></div></form></div></section>`);
}

function terminalHtml(selectedChain: ChainKey | undefined, role: "admin" | "premium" | "free") {
  const isFull = role === "admin" || role === "premium";
  const wallets = getWallets(selectedChain);
  const allWallets = getWallets();
  const streamTrades = [...getRecentAlerts(20).map(alertToDemo), ...demoTrades].slice(0, 8);
  const chainCards = chainKeys.map((chain) => `<a class="panel" style="text-decoration:none" href="/terminal?chain=${chain}"><span>${chains[chain].name}</span><h2>${allWallets.filter((wallet) => wallet.chain === chain).length}</h2><span class="muted">${config.rpcWss[chain] ? "Live websocket" : "RPC missing"}</span></a>`).join("");
  return page("WalletHunter X Terminal", "terminal", `
    <form method="post" action="/logout" style="display:flex;justify-content:flex-end"><button type="submit">Logout</button></form>
    <section class="terminal-hero"><div class="panel"><div class="eyebrow">${role === "free" ? "Limited free terminal" : "Live smart money terminal"}</div><h1>Alpha stream is live.</h1><p class="muted">Monitor smart wallets, token rotations, whale confidence, wallet reputation, and DEX intelligence before the wider market reacts.</p><div class="grid stat-grid"><div class="panel stat"><span>Tracked wallets</span><strong>${allWallets.length}</strong></div><div class="panel stat"><span>Alerts stored</span><strong>${getAlertCount()}</strong></div><div class="panel stat"><span>Access</span><strong>${role}</strong></div><div class="panel stat"><span>Live chains</span><strong>${chainKeys.filter((chain) => config.rpcWss[chain]).length}</strong></div></div></div><div class="panel"><h2>Market Pulse</h2><div class="chart">${[45,78,52,91,68,84,56,97,72,88,61,93].map((h) => `<div class="bar" style="height:${h}%"></div>`).join("")}</div>${isFull ? `<div class="lockline"><span>Full premium intelligence unlocked.</span></div>` : `<div class="lockline"><span>Premium alerts are blurred on free access.</span><a class="btn locked" href="/#pricing">Go Premium</a></div>`}</div></section>
    <section class="grid chain-grid"><a class="panel" style="text-decoration:none" href="/terminal"><span>All Chains</span><h2>${allWallets.length}</h2><span class="muted">Global intelligence</span></a>${chainCards}</section>
    <section class="terminal-layout"><div class="grid"><div class="panel"><h2>Live Activity Feed</h2><div class="live-feed" id="terminal-feed">${streamTrades.map((trade, index) => tradeCard(trade, !isFull && index > 1)).join("")}</div></div><div class="panel"><h2>Top Trending Wallets</h2>${wallets.length ? `<div class="wallet-grid">${wallets.map(walletAnalytics).join("")}</div>` : `<p class="muted">Demo intelligence is streaming while tracked wallets warm up.</p>`}</div></div><aside class="grid">${!isFull ? `<div class="panel locked-card"><div class="blurred">${demoTrades.slice(0, 2).map((trade) => tradeCard({ ...trade, wallet: "Hidden whale cluster" })).join("")}</div></div>` : ""}<div class="panel"><h2>${role === "admin" ? "Admin Premium View" : "Member Status"}</h2><p class="muted">${role === "admin" ? "Owner/operator has full premium access automatically." : isFull ? "Premium live alerts enabled." : "Free mode: demo and blurred alerts only."}</p></div></aside></section>${streamScript("terminal-feed")}`);
}

function adminHtml() {
  const users = getUsers();
  return page("WalletHunter X Admin", "admin", `
    <form method="post" action="/logout" style="display:flex;justify-content:flex-end"><button type="submit">Logout</button></form>
    <section class="panel"><div class="eyebrow">Owner/operator dashboard</div><h1 style="font-size:58px">Admin Control Center</h1><p class="muted">Full access to wallets, users, alerts, premium controls, subscriptions, and dashboard settings. No locks. No blur. No upgrade prompts.</p></section>
    <section class="grid stat-grid" style="margin:16px 0"><div class="panel stat"><span>Wallets</span><strong>${getWallets().length}</strong></div><div class="panel stat"><span>Users</span><strong>${getUserCount()}</strong></div><div class="panel stat"><span>Alerts</span><strong>${getAlertCount()}</strong></div><div class="panel stat"><span>Live Chains</span><strong>${chainKeys.filter((chain) => config.rpcWss[chain]).length}</strong></div></section>
    <section class="terminal-layout"><div class="panel table-wrap"><h2>All Wallets</h2><table><thead><tr><th>Label</th><th>Chain</th><th>Address</th><th>Alerts</th><th>Last Tx</th></tr></thead><tbody>${getWallets().map((wallet) => `<tr><td>${esc(wallet.label)}</td><td>${chainBadge(wallet.chain)}</td><td>${esc(wallet.address)}</td><td>${wallet.alertCount ?? 0}</td><td>${shortHash(wallet.lastSeenTx)}</td></tr>`).join("")}</tbody></table></div><aside class="grid"><div class="panel"><h2>Users</h2>${users.map((user) => `<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)"><span>${esc(user.username ? `@${user.username}` : user.telegramId)}</span><span class="pill ${user.plan === "admin" ? "ethereum" : user.plan === "premium" ? "base" : "bsc"}">${user.plan}</span></div>`).join("")}</div><div class="panel"><h2>Premium Controls</h2><p class="muted">Use Telegram: /makepremium telegramId, /removepremium telegramId, /broadcast message.</p></div></aside></section>`);
}

function streamScript(targetId: string) {
  return `<script>
    const demoTrades=${JSON.stringify(demoTrades)};const feed=document.getElementById(${JSON.stringify(targetId)});
    function fmt(v){return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(v)}
    function card(t){return '<div class="card trade"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><div style="display:flex;align-items:center;gap:10px"><img src="'+t.logo+'" style="width:38px;height:38px;border-radius:999px"/><div><strong>'+(t.action==='BUY'?'New smart money trade':'Wallet active now')+'</strong><div class="muted">'+t.wallet+' '+t.action+' '+t.token+'</div></div></div><span class="pill '+t.chain+'">'+(t.chain==='bsc'?'BSC':t.chain==='base'?'Base':'Ethereum')+'</span></div><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:14px"><div><span class="muted">Value</span><strong style="display:block">'+fmt(t.value)+'</strong></div><div><span class="muted">MCap</span><strong style="display:block">'+fmt(t.marketCap)+'</strong></div><div><span class="muted">PnL</span><strong class="BUY" style="display:block">+'+t.pnl.toFixed(1)+'%</strong></div><div><span class="muted">Confidence</span><strong style="display:block">'+t.confidence+'%</strong></div></div></div>'}
    if(feed){let i=0;setInterval(()=>{feed.insertAdjacentHTML('afterbegin',card({...demoTrades[i%demoTrades.length],age:'just now'}));while(feed.children.length>8)feed.lastElementChild.remove();i++},4200)}
  </script>`;
}

export function startServer() {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  app.get("/", (_req, res) => res.type("html").send(landingHtml()));
  app.get("/login", (req, res) => res.type("html").send(loginHtml("member", typeof req.query.error === "string" ? req.query.error : undefined)));
  app.post("/login", (req, res) => {
    const telegramId = String(req.body.telegramId ?? "").trim();
    const role = memberLoginRole(telegramId, String(req.body.accessCode ?? ""));
    if (!role) return res.status(401).type("html").send(loginHtml("member", "Invalid Telegram ID or member access code."));
    setMemberSession(res, telegramId, role);
    return res.redirect("/terminal");
  });

  app.get("/admin/login", (req, res) => res.type("html").send(loginHtml("admin", typeof req.query.error === "string" ? req.query.error : undefined)));
  app.post("/admin/login", (req, res) => {
    const telegramId = String(req.body.telegramId ?? "").trim();
    if (!isAdminLogin(telegramId, String(req.body.accessCode ?? ""))) return res.status(401).type("html").send(loginHtml("admin", "Invalid admin Telegram ID or access code."));
    setAdminSession(res, telegramId);
    return res.redirect("/admin");
  });

  app.get("/logout", (_req, res) => { clearSession(res); res.redirect("/login"); });
  app.post("/logout", (_req, res) => { clearSession(res); res.redirect("/login"); });

  app.get("/terminal", requireMemberAuth, (req, res) => {
    const session = readSession(req)!;
    const chain = parseChain(typeof req.query.chain === "string" ? req.query.chain : undefined) ?? undefined;
    res.type("html").send(terminalHtml(chain, session.role));
  });

  app.get("/admin", requireAdminAuth, (_req, res) => res.type("html").send(adminHtml()));
  app.get("/dashboard", (_req, res) => res.redirect("/admin"));
  app.get("/api/snapshot", requirePremiumAuth, (_req, res) => res.json({ wallets: getWallets(), alerts: getRecentAlerts(20), demoTrades, users: getUsers().length }));
  app.get("/health", (_req, res) => res.json({ ok: true, service: "wallettracker", brand: "WalletHunter X" }));

  app.listen(config.port, () => console.log(`WalletHunter X server listening on port ${config.port}`));
}
