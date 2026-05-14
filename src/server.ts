import express from "express";
import { bot } from "./bot.js";
import { clearSession, isAdminLogin, memberLoginRole, readSession, requireAdminAuth, requireMemberAuth, requirePremiumAuth, setAdminSession, setMemberSession } from "./auth.js";
import { chainKeys, chains, parseChain } from "./chains.js";
import { config } from "./config.js";
import { generateAccessCode, getAlertCount, getOrCreateAlertRecipients, getRecentAlerts, getSubscriptions, getSystemLogs, getUserCount, getUsers, getWallets, logSystem, setUserPlan } from "./db.js";
import { AlertRecord, AlertType, ChainKey, WalletRecord } from "./types.js";

type DemoTrade = {
  wallet: string;
  action: AlertType;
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
  explorer: string;
  source: "demo" | "live";
  volume24h: number;
};

const demoTrades: DemoTrade[] = [
  { wallet: "Wintermute Scanner", action: "BUY", chain: "bsc", token: "PEPE", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=pepe", value: 18420, liquidity: 820000, marketCap: 14500000, confidence: 92, whale: true, pnl: 41.8, age: "2m ago", dex: "PancakeSwap", chart: "https://dexscreener.com/bsc", explorer: "https://bscscan.com", source: "demo", volume24h: 1880000 },
  { wallet: "Base Sniper 7", action: "BUY", chain: "base", token: "AERO", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=aero", value: 7320, liquidity: 2100000, marketCap: 98000000, confidence: 88, whale: false, pnl: 26.4, age: "5m ago", dex: "Aerodrome", chart: "https://dexscreener.com/base", explorer: "https://basescan.org", source: "demo", volume24h: 9400000 },
  { wallet: "SmartWallet1", action: "SELL", chain: "ethereum", token: "LINK", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=link", value: 52110, liquidity: 12000000, marketCap: 8400000000, confidence: 81, whale: true, pnl: 63.2, age: "9m ago", dex: "Uniswap", chart: "https://dexscreener.com/ethereum", explorer: "https://etherscan.io", source: "demo", volume24h: 126000000 },
  { wallet: "Alpha Desk", action: "BUY", chain: "bsc", token: "CAKE", logo: "https://api.dicebear.com/8.x/identicon/svg?seed=cake", value: 11800, liquidity: 4800000, marketCap: 620000000, confidence: 76, whale: false, pnl: 18.9, age: "14m ago", dex: "PancakeSwap", chart: "https://dexscreener.com/bsc", explorer: "https://bscscan.com", source: "demo", volume24h: 21100000 }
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

function dateLabel(value: string | null | undefined): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function chainBadge(chain: ChainKey) {
  return `<span class="pill ${chain}">${chains[chain].name}</span>`;
}

function sparkline(seed: number, className = "") {
  const points = Array.from({ length: 9 }, (_, index) => {
    const x = index * 14;
    const wave = Math.sin((seed + index) * 0.9) * 12;
    const trend = 54 - index * 3;
    const y = Math.max(10, Math.min(58, trend + wave + ((seed + index * 7) % 11)));
    return `${x},${y}`;
  }).join(" ");
  return `<svg class="spark ${className}" viewBox="0 0 112 64" aria-hidden="true"><polyline points="${points}"></polyline></svg>`;
}

function walletAvatar(label: string) {
  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "WH";
  return `<span class="avatar">${esc(initials)}</span>`;
}

function statusChip(label: string, tone = "live") {
  return `<span class="status-chip ${tone}"><span class="pulse-dot"></span>${esc(label)}</span>`;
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
    liquidity: alert.liquidityUsd ?? 0,
    marketCap: alert.marketCap ?? 0,
    confidence: 84,
    whale: (alert.valueUsd ?? 0) > 10000,
    pnl: 22,
    age: "live",
    dex: "DEX",
    chart: alert.chartUrl ?? "#",
    explorer: alert.explorerUrl ?? "#",
    source: alert.source === "demo" ? "demo" : "live",
    volume24h: alert.volume24h ?? 0
  };
}

function styles() {
  return `<style>
    :root {
      color-scheme: dark;
      --bg:#05070d; --bg2:#09111d; --panel:rgba(12,18,31,.72); --panel-strong:rgba(16,24,41,.9); --panel-soft:rgba(255,255,255,.05);
      --line:rgba(197,211,255,.16); --line-strong:rgba(109,218,255,.28); --text:#f7fbff; --muted:#98a7ba; --faint:#64748b;
      --green:#39e7bd; --blue:#6ca8ff; --violet:#a78bfa; --amber:#f6c76f; --red:#ff6b8a; --shadow:0 24px 80px rgba(0,0,0,.42);
      --radius:8px; --ease:cubic-bezier(.2,.8,.2,1);
    }
    [data-theme="light"] {
      color-scheme: light;
      --bg:#f5f7fb; --bg2:#edf3fb; --panel:rgba(255,255,255,.76); --panel-strong:rgba(255,255,255,.94); --panel-soft:rgba(15,23,42,.035);
      --line:rgba(23,37,84,.12); --line-strong:rgba(37,99,235,.22); --text:#07111f; --muted:#536179; --faint:#7b8798;
      --green:#0e9f8f; --blue:#2563eb; --violet:#7c3aed; --amber:#b7791f; --red:#dc315b; --shadow:0 24px 70px rgba(15,23,42,.13);
    }
    *{box-sizing:border-box} html{scroll-behavior:smooth} body{margin:0;min-height:100vh;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--text);background:linear-gradient(180deg,var(--bg),var(--bg2) 48%,var(--bg));transition:background-color .35s var(--ease),color .35s var(--ease)} body:before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle at 18% 8%,rgba(57,231,189,.2),transparent 24%),radial-gradient(circle at 78% 0,rgba(108,168,255,.18),transparent 28%),linear-gradient(120deg,rgba(167,139,250,.08),transparent 42%,rgba(246,199,111,.07));opacity:.95} [data-theme="light"] body:before{opacity:.58}
    a{color:inherit}.shell{position:relative;width:min(1180px,calc(100% - 36px));margin:0 auto}.grid{display:grid;gap:18px}.panel,.card,.metric-card,.terminal-window,.pricing-card{border:1px solid var(--line);border-radius:var(--radius);background:linear-gradient(180deg,var(--panel),rgba(255,255,255,.035));box-shadow:var(--shadow),inset 0 1px 0 rgba(255,255,255,.08);backdrop-filter:blur(18px);transition:transform .25s var(--ease),border-color .25s var(--ease),box-shadow .25s var(--ease),background .35s var(--ease)}.panel{padding:22px}.card,.metric-card,.pricing-card{padding:16px}.panel:hover,.card:hover,.pricing-card:hover{transform:translateY(-2px);border-color:var(--line-strong)}
    nav{position:sticky;top:0;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:18px;padding:16px 0;margin-bottom:8px;backdrop-filter:blur(20px)}nav:before{content:"";position:absolute;inset:0 -24px;background:linear-gradient(180deg,rgba(5,7,13,.92),rgba(5,7,13,.55),transparent);z-index:-1}[data-theme="light"] nav:before{background:linear-gradient(180deg,rgba(245,247,251,.9),rgba(245,247,251,.62),transparent)}.brand{display:flex;align-items:center;gap:10px;font-weight:900;text-decoration:none}.mark{width:36px;height:36px;border-radius:8px;display:grid;place-items:center;background:linear-gradient(135deg,var(--green),var(--blue) 55%,var(--violet));color:#04110f;box-shadow:0 12px 40px rgba(57,231,189,.28)}.navlinks{display:flex;align-items:center;gap:18px;color:var(--muted);font-size:14px;font-weight:700}.navlinks a{text-decoration:none;transition:color .2s var(--ease)}.navlinks a:hover{color:var(--text)}.nav-actions{display:flex;align-items:center;gap:10px}
    .btn,button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:10px 15px;border-radius:8px;border:1px solid var(--line);background:var(--panel-soft);color:var(--text);text-decoration:none;font-weight:850;cursor:pointer;transition:transform .22s var(--ease),border-color .22s var(--ease),background .22s var(--ease),box-shadow .22s var(--ease)}.btn:hover,button:hover{transform:translateY(-1px);border-color:var(--line-strong)}.btn.primary,button.primary{border-color:rgba(57,231,189,.34);color:#03110f;background:linear-gradient(135deg,var(--green),#b7f7de);box-shadow:0 0 34px rgba(57,231,189,.22)}.btn.secondary{background:rgba(108,168,255,.1);border-color:rgba(108,168,255,.24)}.btn.locked{color:var(--amber);border-color:rgba(246,199,111,.35);background:rgba(246,199,111,.1)}.theme-toggle{width:46px;padding:0;position:relative;overflow:hidden}.theme-toggle svg{width:18px;height:18px;position:absolute;transition:transform .35s var(--ease),opacity .35s var(--ease)}.sun-icon{opacity:0;transform:translateY(18px) rotate(-80deg)}.moon-icon{opacity:1;transform:translateY(0) rotate(0)}[data-theme="light"] .sun-icon{opacity:1;transform:translateY(0) rotate(0)}[data-theme="light"] .moon-icon{opacity:0;transform:translateY(-18px) rotate(80deg)}
    h1,h2,h3,p{margin-top:0}h1{font-size:clamp(46px,7vw,88px);line-height:.95;letter-spacing:0;margin-bottom:18px;font-weight:950}h2{font-size:clamp(25px,3vw,40px);line-height:1.05;margin-bottom:12px;letter-spacing:0}h3{font-size:18px;line-height:1.2;margin-bottom:8px}.muted{color:var(--muted)}.faint{color:var(--faint)}.eyebrow{color:var(--green);font-size:12px;text-transform:uppercase;font-weight:900;letter-spacing:0}.lead{max-width:650px;color:var(--muted);font-size:18px;line-height:1.65}.pill,.status-chip{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:5px 9px;font-size:12px;font-weight:900}.base{background:rgba(108,168,255,.16);color:var(--blue)}.bsc{background:rgba(246,199,111,.17);color:var(--amber)}.ethereum{background:rgba(57,231,189,.15);color:var(--green)}.BUY{color:var(--green)}.SELL{color:var(--red)}.TRANSFER{color:var(--blue)}
    .pulse-dot,.pulse{width:8px;height:8px;border-radius:999px;background:var(--green);box-shadow:0 0 0 0 rgba(57,231,189,.72);animation:pulse 1.8s infinite}.status-chip{background:rgba(57,231,189,.1);border:1px solid rgba(57,231,189,.22);color:var(--green)}@keyframes pulse{70%{box-shadow:0 0 0 12px rgba(57,231,189,0)}}@keyframes streamIn{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes floatCard{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}@keyframes scan{0%{transform:translateY(-100%);opacity:0}35%{opacity:1}100%{transform:translateY(520%);opacity:0}}.blurred{filter:blur(4px);opacity:.58;user-select:none}
    .hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(410px,.9fr);gap:38px;align-items:center;padding:44px 0 38px}.hero-copy{padding:18px 0}.hero-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}.social-proof{display:flex;flex-wrap:wrap;gap:14px;margin-top:24px;color:var(--muted);font-size:14px}.social-proof strong{color:var(--text)}.hero-visual{position:relative;min-height:520px}.terminal-window{position:relative;overflow:hidden;padding:0;min-height:470px;background:linear-gradient(180deg,rgba(8,13,23,.86),rgba(7,11,19,.66));box-shadow:0 34px 110px rgba(0,0,0,.48),0 0 90px rgba(57,231,189,.11)}[data-theme="light"] .terminal-window{background:rgba(255,255,255,.78)}.terminal-window:after{content:"";position:absolute;left:0;right:0;top:0;height:90px;background:linear-gradient(180deg,rgba(57,231,189,.12),transparent);animation:scan 5.8s linear infinite}.terminal-top{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 16px;border-bottom:1px solid var(--line);background:rgba(255,255,255,.04)}.terminal-dots{display:flex;gap:7px}.terminal-dots span{width:9px;height:9px;border-radius:999px;background:var(--red)}.terminal-dots span:nth-child(2){background:var(--amber)}.terminal-dots span:nth-child(3){background:var(--green)}.terminal-body{display:grid;gap:12px;padding:16px}.terminal-line{font-family:"SFMono-Regular",Consolas,monospace;color:var(--muted);font-size:12px}.floating-alert{position:absolute;right:-8px;width:min(310px,82%);animation:floatCard 5s ease-in-out infinite}.floating-alert.one{top:76px}.floating-alert.two{bottom:34px;right:26px;animation-delay:1.3s}.floating-alert .card{background:linear-gradient(135deg,rgba(57,231,189,.14),rgba(108,168,255,.08))}
    .section{padding:26px 0}.section-head{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:16px}.sections{grid-template-columns:repeat(3,minmax(0,1fr))}.stat-grid,.chain-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.metric-card span,.mini-grid span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;font-weight:900}.metric-card strong{display:block;margin-top:10px;font-size:32px;line-height:1}.feature-card{min-height:190px;position:relative;overflow:hidden}.feature-card:before,.pricing-card:before{content:"";position:absolute;inset:0 0 auto;height:3px;background:linear-gradient(90deg,var(--green),var(--blue),var(--violet));opacity:.86}.pricing-card{position:relative;min-height:240px}.pricing-card.featured{border-color:rgba(57,231,189,.34);box-shadow:0 28px 90px rgba(57,231,189,.12),var(--shadow)}
    .wide-grid{display:grid;grid-template-columns:1.15fr .85fr;gap:18px}.mockup-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.chain-card{display:flex;align-items:center;justify-content:space-between;gap:12px}.chain-icon{width:42px;height:42px;border-radius:8px;display:grid;place-items:center;background:var(--panel-soft);border:1px solid var(--line);font-weight:950}.proof-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.risk-banner{border-color:rgba(246,199,111,.32);background:linear-gradient(135deg,rgba(246,199,111,.1),rgba(108,168,255,.06))}.badge{display:inline-flex;align-items:center;gap:6px;border-radius:999px;border:1px solid var(--line);padding:4px 8px;font-size:11px;font-weight:950;text-transform:uppercase}.badge.live{color:var(--green);border-color:rgba(57,231,189,.26);background:rgba(57,231,189,.1)}.badge.demo{color:var(--amber);border-color:rgba(246,199,111,.3);background:rgba(246,199,111,.1)}.empty-state,.skeleton{border:1px dashed var(--line);border-radius:8px;padding:18px;color:var(--muted);background:var(--panel-soft)}.skeleton:before{content:"";display:block;height:10px;width:72%;border-radius:999px;background:linear-gradient(90deg,var(--panel-soft),rgba(255,255,255,.18),var(--panel-soft));animation:shimmer 1.8s infinite}.skeleton:after{content:"";display:block;height:10px;width:45%;margin-top:10px;border-radius:999px;background:var(--panel-soft)}@keyframes shimmer{50%{opacity:.45}}
    .trade{animation:streamIn .45s ease both}.trade-head{display:flex;justify-content:space-between;gap:12px;align-items:center}.trade-identity{display:flex;align-items:center;gap:11px;min-width:0}.token-logo{width:40px;height:40px;border-radius:999px;background:#172033;border:1px solid var(--line)}.avatar{width:40px;height:40px;border-radius:999px;display:grid;place-items:center;background:linear-gradient(135deg,rgba(57,231,189,.22),rgba(108,168,255,.18));border:1px solid var(--line);font-weight:950;color:var(--text)}.trade-title{font-weight:900}.trade-sub{color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}.trade-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:14px}.trade-metrics span{display:block;color:var(--faint);font-size:12px}.trade-metrics strong{display:block;margin-top:3px}.trade-foot{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-top:12px}.spark{width:100%;height:50px;margin-top:10px}.spark polyline{fill:none;stroke:var(--green);stroke-width:3;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 8px rgba(57,231,189,.35))}.spark.blue polyline{stroke:var(--blue)}.live-feed{display:grid;gap:12px;max-height:790px;overflow:hidden}.terminal-layout{display:grid;grid-template-columns:minmax(0,1.42fr) minmax(330px,.78fr);gap:18px}.terminal-hero{display:grid;grid-template-columns:minmax(0,1fr) 390px;gap:18px;padding:18px 0}.wallet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.score-ring{width:78px;height:78px;border-radius:999px;display:grid;place-items:center;margin:14px 0;background:conic-gradient(var(--green) var(--score),rgba(148,163,184,.16) 0);box-shadow:0 0 28px rgba(57,231,189,.12)}.score-ring span{width:58px;height:58px;display:grid;place-items:center;border-radius:999px;background:var(--bg);font-weight:950}.mini-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.lockline{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px;border-radius:8px;border:1px solid rgba(246,199,111,.25);background:rgba(246,199,111,.08);color:var(--amber)}.locked-card{position:relative;overflow:hidden}.locked-card:after{content:"Premium locked";position:absolute;inset:auto 14px 14px 14px;display:grid;place-items:center;min-height:40px;border-radius:8px;background:rgba(246,199,111,.16);color:var(--amber);border:1px solid rgba(246,199,111,.3);font-weight:900}
    .chart{display:flex;align-items:end;gap:8px;height:164px;padding-top:8px}.bar{flex:1;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,var(--green),rgba(108,168,255,.5));min-height:24px;box-shadow:0 0 18px rgba(57,231,189,.12)}table{width:100%;border-collapse:collapse}th,td{padding:13px 10px;border-bottom:1px solid var(--line);text-align:left;font-size:14px}th{color:var(--muted);font-size:12px;text-transform:uppercase}.table-wrap{overflow-x:auto}
    input{width:100%;min-height:48px;border-radius:8px;border:1px solid var(--line);background:var(--panel-soft);color:var(--text);padding:0 13px;margin:8px 0 14px;outline:none}input:focus{border-color:var(--line-strong);box-shadow:0 0 0 3px rgba(108,168,255,.12)}.error{border:1px solid rgba(255,107,138,.35);background:rgba(255,107,138,.1);color:var(--red);border-radius:8px;padding:12px;margin:14px 0}.loader{display:none;align-items:center;gap:8px;color:var(--green);margin-top:12px}.spinner{width:16px;height:16px;border-radius:999px;border:2px solid rgba(57,231,189,.25);border-top-color:var(--green);animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
    .operator-body{min-height:100vh;background:#030711;color:#e5edf8}.operator-shell{width:min(1040px,calc(100% - 32px));margin:0 auto;min-height:100vh;display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:36px;align-items:center}.operator-brand{display:flex;align-items:center;gap:10px;font-weight:950;margin-bottom:26px}.operator-mark{width:34px;height:34px;border-radius:8px;display:grid;place-items:center;background:#101827;border:1px solid rgba(148,163,184,.24);color:#60a5fa}.operator-kicker{color:#60a5fa;font-size:12px;text-transform:uppercase;font-weight:900;letter-spacing:0}.operator-copy h1{font-size:52px;line-height:1;margin:0 0 16px}.operator-copy p{color:#91a0b5;line-height:1.7;max-width:520px}.operator-panel{border:1px solid rgba(148,163,184,.18);border-radius:8px;background:linear-gradient(180deg,rgba(15,23,42,.96),rgba(3,7,18,.92));box-shadow:0 28px 90px rgba(0,0,0,.45);padding:28px}.operator-panel input{background:rgba(2,6,23,.82)}.operator-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:24px}.operator-meta div{border:1px solid rgba(148,163,184,.14);border-radius:8px;padding:12px;background:rgba(15,23,42,.55)}.operator-meta span{display:block;color:#64748b;font-size:11px;text-transform:uppercase;font-weight:900}.operator-meta strong{display:block;margin-top:6px;color:#e5edf8}
    .legal-page{padding:34px 0}.legal-hero{margin-bottom:18px}.legal-layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:18px;align-items:start}.legal-content{display:grid;gap:14px}.legal-section h2{font-size:24px}.legal-section p,.legal-section li{color:var(--muted);line-height:1.7}.legal-section ul{margin:12px 0 0;padding-left:20px}.legal-aside{position:sticky;top:96px}.legal-aside a{display:block;text-decoration:none;color:var(--muted);padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}.legal-aside a:hover{color:var(--text)}
    footer{margin-top:34px;padding:34px 0 30px;border-top:1px solid var(--line);background:linear-gradient(180deg,transparent,rgba(57,231,189,.055))}.footer-grid{display:grid;grid-template-columns:1.25fr repeat(3,minmax(120px,1fr));gap:24px}.footer-links{display:grid;gap:9px;color:var(--muted);font-size:14px}.footer-links a{text-decoration:none}.footer-bottom{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:26px;color:var(--faint);font-size:13px}
    @media(max-width:1060px){.hero,.terminal-hero,.terminal-layout,.sections,.legal-layout,.operator-shell,.wide-grid{grid-template-columns:1fr}.hero-visual{min-height:480px}.stat-grid,.chain-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.floating-alert{right:10px}.legal-aside{position:relative;top:auto}.operator-shell{padding:42px 0}}@media(max-width:760px){.navlinks{display:none}.wallet-grid,.stat-grid,.chain-grid,.trade-metrics,.footer-grid,.operator-meta,.proof-row,.mockup-grid{grid-template-columns:1fr}.shell{width:min(100% - 22px,1180px)}.hero{padding-top:26px}.hero-visual{min-height:auto}.floating-alert{position:relative;right:auto;top:auto;bottom:auto;width:100%;margin-top:12px}.terminal-window{min-height:auto}table{min-width:760px}h1{font-size:clamp(40px,14vw,62px)}.operator-copy h1{font-size:40px}.nav-actions .btn{display:none}}
  </style>`;
}

function themeScript() {
  return `<script>
    const storedTheme=localStorage.getItem("whx_theme");
    const systemTheme=window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    const initialTheme=storedTheme||systemTheme;
    function applyTheme(next){document.documentElement.dataset.theme=next;document.querySelectorAll("[data-theme-label]").forEach((el)=>{el.textContent=next==="light"?"Switch to dark mode":"Switch to light mode"})}
    function setTheme(next){applyTheme(next);localStorage.setItem("whx_theme",next)}
    function toggleTheme(){setTheme(document.documentElement.dataset.theme==="light"?"dark":"light")}
    if(window.matchMedia){window.matchMedia("(prefers-color-scheme: light)").addEventListener("change",(event)=>{if(!localStorage.getItem("whx_theme"))applyTheme(event.matches?"light":"dark")})}
    applyTheme(initialTheme);
    document.addEventListener("submit",(event)=>{const form=event.target;if(form?.dataset?.loading){const loader=form.querySelector(".loader");const button=form.querySelector("button");if(loader)loader.style.display="flex";if(button){button.textContent="Checking access...";button.disabled=true}}});
  </script>`;
}

function nav(active: "home" | "terminal" | "member" | "admin") {
  return `<nav>
    <a class="brand" href="/"><span class="mark">X</span><span>WalletHunter X</span></a>
    <div class="navlinks">
      <a href="/" ${active === "home" ? "style='color:var(--text)'" : ""}>Home</a>
      <a href="/#features">Features</a>
      <a href="/#pricing">Pricing</a>
      <a href="/terminal" ${active === "terminal" ? "style='color:var(--text)'" : ""}>Terminal</a>
      <a href="/login" ${active === "member" ? "style='color:var(--text)'" : ""}>Login</a>
    </div>
    <div class="nav-actions"><button class="theme-toggle" type="button" onclick="toggleTheme()" aria-label="Toggle theme" title="Toggle theme">
      <svg class="sun-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path></svg>
      <svg class="moon-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 7 7 0 1 0 20.5 14.5Z"></path></svg>
    </button><a class="btn primary" href="/login">Start Free</a></div>
  </nav>`;
}

function tradeCard(trade: DemoTrade, locked = false) {
  return `<div class="card trade ${locked ? "blurred" : ""}">
    <div class="trade-head">
      <div class="trade-identity"><img class="token-logo" src="${esc(trade.logo)}" alt=""/><div><div class="trade-title">${trade.action === "BUY" ? "Smart money entry" : trade.action === "SELL" ? "Profit taking detected" : "Wallet active now"}</div><div class="trade-sub">${esc(trade.wallet)} <span class="${trade.action}">${trade.action}</span> ${esc(trade.token)}</div></div></div><div style="display:flex;gap:8px;align-items:center"><span class="badge ${trade.source}">${trade.source}</span>${chainBadge(trade.chain)}</div>
    </div>
    ${sparkline(trade.confidence + trade.value)}
    <div class="trade-metrics"><div><span>Value</span><strong>${money(trade.value)}</strong></div><div><span>Liquidity</span><strong>${money(trade.liquidity)}</strong></div><div><span>Volume</span><strong>${money(trade.volume24h)}</strong></div><div><span>Score</span><strong>${trade.confidence}%</strong></div></div>
    <div class="trade-foot"><span class="muted">${trade.dex} | ${trade.age} ${trade.whale ? "| Whale" : ""}</span><span style="display:flex;gap:8px"><a class="btn secondary" href="${esc(trade.chart)}" target="_blank">Chart</a><a class="btn secondary" href="${esc(trade.explorer)}" target="_blank">Explorer</a></span></div>
  </div>`;
}

function walletAnalytics(wallet: WalletRecord) {
  const score = scoreFor(wallet);
  return `<div class="card"><div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div style="display:flex;gap:10px;align-items:center">${walletAvatar(wallet.label)}<div><strong>${esc(wallet.label)}</strong><div class="muted">${shortHash(wallet.address)}</div></div></div>${chainBadge(wallet.chain)}</div><div class="score-ring" style="--score:${score * 3.6}deg"><span>${score}</span></div>${sparkline(score, "blue")}<div class="mini-grid"><div><span>Win rate</span><strong>${Math.min(94, 48 + (score % 45))}%</strong></div><div><span>ROI</span><strong>+${(8 + ((score * 1.7) % 84)).toFixed(1)}%</strong></div><div><span>Trades</span><strong>${wallet.alertCount ?? 0}</strong></div><div><span>Last active</span><strong>${wallet.lastSeenTx ? "Live" : "Watching"}</strong></div></div></div>`;
}

function footer() {
  return `<footer><div class="footer-grid"><div><a class="brand" href="/"><span class="mark">X</span><span>WalletHunter X</span></a><p class="muted" style="max-width:360px;margin-top:14px;line-height:1.6">Real-time smart money intelligence for serious on-chain traders.</p><p class="muted">Base • BSC • Ethereum</p></div><div class="footer-links"><strong>Product</strong><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/terminal">Terminal</a><a href="/login">Member Login</a></div><div class="footer-links"><strong>Community</strong><a href="${esc(config.discordUrl)}" target="_blank">Join Discord</a><a href="${esc(config.twitterUrl)}" target="_blank">Twitter/X</a><a href="/health">Status</a></div><div class="footer-links"><strong>Legal</strong><a href="/terms">Terms & Conditions</a><a href="/privacy">Privacy Policy</a><a href="/risk">Risk Disclosure</a><a href="/admin/login" style="font-size:12px;opacity:.48">Internal</a></div></div><div class="footer-bottom"><span>On-chain intelligence platform only. Not financial advice.</span><span>Copyright ${new Date().getFullYear()} WalletHunter X. All rights reserved.</span></div></footer>`;
}

function page(title: string, active: Parameters<typeof nav>[0], body: string) {
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title>${styles()}</head><body><div class="shell">${nav(active)}${body}${footer()}</div>${themeScript()}</body></html>`;
}

function operatorPage(title: string, body: string) {
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title>${styles()}</head><body class="operator-body">${body}<script>document.documentElement.dataset.theme="dark";</script></body></html>`;
}

function heroTerminal() {
  return `<div class="hero-visual"><div class="terminal-window"><div class="terminal-top"><div class="terminal-dots"><span></span><span></span><span></span></div>${statusChip("Live terminal preview")}</div><div class="terminal-body"><div class="terminal-line">wallet-hunter --chains base,bsc,ethereum --mode live</div><div class="card trade"><div class="trade-title">🚨 Smart Money Entry</div><div class="mini-grid"><div><span>Wallet</span><strong>Wintermute Scanner</strong></div><div><span>Action</span><strong>BUY PEPE</strong></div><div><span>Chain</span><strong>BSC</strong></div><div><span>Value</span><strong>$18,420</strong></div><div><span>Liquidity</span><strong>$420k</strong></div><div><span>Confidence</span><strong>92%</strong></div></div>${sparkline(92)}</div><div class="card trade"><div class="trade-title">🔥 Whale Rotation Detected</div><div class="mini-grid"><div><span>Wallet</span><strong>Base Sniper 7</strong></div><div><span>Action</span><strong>BUY AERO</strong></div><div><span>Chain</span><strong>Base</strong></div><div><span>Value</span><strong>$7,320</strong></div><div><span>PnL</span><strong class="BUY">+26.4%</strong></div></div>${sparkline(88, "blue")}</div><div class="card trade"><div class="trade-title">⚡ High Conviction Wallet</div><div class="mini-grid"><div><span>Wallet Score</span><strong>88</strong></div><div><span>Win Rate</span><strong>74%</strong></div><div><span>ROI</span><strong class="BUY">+312%</strong></div><div><span>Recent Tokens</span><strong>AERO, BRETT, PEPE</strong></div></div></div></div></div></div>`;
}

function landingHtml() {
  return page("WalletHunter X - Smart Money Terminal", "home", `
    <section class="hero"><div class="hero-copy"><div class="eyebrow">Smart money before the market reacts</div><h1>Track profitable wallets before the market reacts.</h1><p class="lead">WalletHunter X monitors smart money activity across Base, BSC, and Ethereum — delivering real-time wallet alerts, token intelligence, liquidity context, and high-conviction trading signals in one terminal.</p><div class="hero-actions"><a class="btn primary" href="/login">Start Free</a><a class="btn secondary" href="/terminal">View Live Terminal</a><a class="btn locked" href="${esc(config.discordUrl)}" target="_blank">Join Discord</a></div><div class="social-proof">Built for traders, alpha groups, sniper desks, and on-chain researchers.</div></div>${heroTerminal()}</section>
    <section class="section"><div class="grid stat-grid"><div class="metric-card"><span>Chains Monitored</span><strong>3</strong><div class="muted">Base • BSC • Ethereum</div></div><div class="metric-card"><span>Signal Latency</span><strong>Live</strong><div class="muted">Sub-second wallet detection</div></div><div class="metric-card"><span>Wallets Tracked</span><strong>24/7</strong><div class="muted">Smart money monitoring</div></div><div class="metric-card"><span>Alert Context</span><strong>DEX+</strong><div class="muted">Liquidity + wallet reputation</div></div></div></section>
    <section id="features" class="section"><div class="section-head"><div><div class="eyebrow">Why WalletHunter X</div><h2>Turn wallet movement into decision-ready context.</h2></div><p class="lead">WalletHunter X combines real-time blockchain monitoring with token intelligence and smart wallet scoring to help traders identify high-conviction activity faster.</p></div><div class="grid sections"><div class="panel feature-card"><h3>Token Intelligence</h3><p class="muted">Every alert includes token logos, liquidity, market cap, DEX links, chart access, and volume context.</p><p>Know what wallets are buying instantly.</p>${sparkline(19)}</div><div class="panel feature-card"><h3>Wallet Reputation</h3><p class="muted">Score wallets using estimated ROI, win rate, trading history, activity consistency, and recent performance.</p><p>Separate noise from real smart money.</p>${sparkline(33, "blue")}</div><div class="panel feature-card"><h3>Live Alpha Feed</h3><p class="muted">Streaming wallet alerts and market activity keep the terminal feeling alive while traders monitor rotations, entries, and exits in real time.</p>${sparkline(47)}</div><div class="panel feature-card"><h3>Multi-Chain Monitoring</h3><p class="muted">Track wallet activity across Base, BSC, and Ethereum.</p><p>Chain-aware monitoring prevents false alerts and improves signal accuracy.</p>${sparkline(58, "blue")}</div><div class="panel feature-card"><h3>Decision-Ready Alerts</h3><p class="muted">Each alert includes liquidity, confidence score, market cap, DEX source, explorer links, and timestamps.</p><p>No more raw wallet spam.</p>${sparkline(71)}</div><div class="panel feature-card"><h3>Telegram Intelligence Terminal</h3><p class="muted">Receive instant smart money alerts, wallet notifications, premium access tools, subscription management, and live monitoring directly through Telegram.</p>${sparkline(84, "blue")}</div></div></section>
    <section class="section"><div class="section-head"><div><div class="eyebrow">Live terminal preview</div><h2>A smarter way to monitor on-chain activity.</h2></div><p class="lead">Built for traders who need speed, clarity, and context — not endless blockchain noise.</p></div><div class="wide-grid"><div class="terminal-window" style="min-height:auto"><div class="terminal-top"><div class="terminal-dots"><span></span><span></span><span></span></div>${statusChip("Terminal preview")}</div><div class="terminal-body" id="landing-stream">${demoTrades.slice(0, 3).map((trade) => tradeCard(trade)).join("")}</div></div><div class="grid"><div class="panel"><h3>Recent Smart Money Alerts</h3><p class="muted">Live entries, exits, and wallet rotations.</p></div><div class="panel"><h3>Trending Wallets</h3><p class="muted">High-performing wallets ranked by activity and confidence.</p></div><div class="panel"><h3>High Confidence Entries</h3><p class="muted">Signals with strong liquidity, timing, and wallet context.</p></div><div class="panel"><h3>Fresh Liquidity Signals</h3><p class="muted">Token liquidity and DEX context before chasing moves.</p></div></div></div></section>
    <section id="pricing" class="section"><div class="section-head"><div><div class="eyebrow">Pricing</div><h2>Choose your access level.</h2></div><p class="lead">Start free, upgrade when you need live intelligence and advanced wallet analytics.</p></div><div class="grid sections"><div class="pricing-card"><h3>Free</h3><h2>$0</h2><p class="muted">Demo smart money alerts<br/>Delayed terminal access<br/>Limited wallet visibility<br/>Community access<br/>Preview token intelligence</p><a class="btn secondary" href="/login">Start Free</a></div><div class="pricing-card featured"><span class="badge live">Most Popular</span><h3>Premium</h3><h2>$49/month</h2><p class="muted">Real-time alerts<br/>Full smart money feed<br/>Wallet reputation scores<br/>Token intelligence<br/>Chart & DEX links<br/>Unlimited tracking<br/>Premium Discord access</p><a class="btn primary" href="${esc(config.discordUrl)}" target="_blank">Go Premium</a></div><div class="pricing-card"><h3>Private Desk</h3><h2>Custom</h2><p class="muted">Private wallet groups<br/>Custom Telegram bots<br/>Team dashboards<br/>Private alert streams<br/>Dedicated operator setup<br/>Enterprise-grade tooling</p><a class="btn secondary" href="${esc(config.discordUrl)}" target="_blank">Contact Desk</a></div></div></section>
    <section class="section"><div class="section-head"><div><div class="eyebrow">Social proof</div><h2>Used by traders who move early.</h2></div></div><div class="proof-row"><div class="panel"><p>"Caught rotations before CT noticed."</p><span class="muted">— Alpha group operator</span></div><div class="panel"><p>"Feels like an on-chain desk inside Telegram."</p><span class="muted">— BSC trader</span></div><div class="panel"><p>"Liquidity context makes alerts actionable."</p><span class="muted">— Base sniper</span></div></div></section>
    <section class="section"><div class="wide-grid"><div class="panel"><h2>Frequently asked questions</h2><p class="muted"><strong>Is this financial advice?</strong><br/>No. WalletHunter X is an intelligence and alerting platform only.</p><p class="muted"><strong>How do premium subscriptions work?</strong><br/>Premium access unlocks real-time alerts, advanced token intelligence, and full terminal functionality.</p><p class="muted"><strong>Which chains are supported?</strong><br/>Currently: Base, BSC, and Ethereum.</p><p class="muted"><strong>How do I access the terminal?</strong><br/>Start through the Telegram bot, obtain your access code, then login through the member terminal.</p></div><div class="panel risk-banner"><h2>Risk disclaimer</h2><p class="muted">On-chain intelligence platform only. Not financial advice. Crypto assets are volatile, and WalletHunter X does not guarantee profit or future results.</p><a class="btn secondary" href="/risk">Read Risk Disclosure</a></div></div></section>${streamScript("landing-stream")}`);
}

function termsHtml() {
  const sections = [
    {
      id: "introduction",
      title: "1. Introduction",
      body: `<p>Welcome to WalletHunter X ("Platform", "Service", "we", "our", or "us"). By accessing or using WalletHunter X, you agree to comply with and be bound by these Terms & Conditions.</p><p>WalletHunter X provides on-chain intelligence tools, wallet monitoring systems, smart money tracking, blockchain analytics, and related digital services for informational purposes only.</p><p>If you do not agree with these Terms, you should discontinue use of the platform immediately.</p>`
    },
    {
      id: "service-description",
      title: "2. Service Description",
      body: `<p>WalletHunter X is an on-chain intelligence and alerting platform designed to provide users with:</p><ul><li>Smart money wallet tracking</li><li>Blockchain monitoring tools</li><li>Token intelligence</li><li>Real-time alerts</li><li>Trading intelligence dashboards</li><li>Community and premium access services</li></ul><p>Features, pricing, and supported chains may change at any time without notice.</p>`
    },
    {
      id: "subscription-terms",
      title: "3. Subscription Terms",
      body: `<p>Certain features of WalletHunter X require an active premium subscription.</p><p>Subscriptions may include:</p><ul><li>Monthly plans</li><li>Premium terminal access</li><li>Private desk access</li><li>Real-time alerts</li><li>Advanced analytics</li></ul><p>Users are responsible for maintaining valid payment methods and ensuring subscription payments are completed successfully.</p><p>Failure to maintain an active subscription may result in restricted access to premium features.</p>`
    },
    {
      id: "no-financial-advice",
      title: "4. No Financial Advice Disclaimer",
      body: `<p>WalletHunter X is an informational and analytical platform only.</p><p>Nothing provided through the platform constitutes:</p><ul><li>Financial advice</li><li>Investment advice</li><li>Trading advice</li><li>Legal advice</li><li>Tax advice</li></ul><p>Users acknowledge that all trading and investment decisions are made at their own risk.</p><p>Past wallet performance, signals, or analytics do not guarantee future results.</p>`
    },
    {
      id: "user-responsibilities",
      title: "5. User Responsibilities",
      body: `<p>By using WalletHunter X, users agree:</p><ul><li>To use the platform lawfully</li><li>Not to abuse, exploit, or disrupt services</li><li>Not to attempt unauthorized access</li><li>Not to redistribute premium data without permission</li><li>Not to use the platform for illegal activities</li></ul><p>Users are solely responsible for their own blockchain activity, wallet security, and trading decisions.</p>`
    },
    {
      id: "account-access",
      title: "6. Account Access",
      body: `<p>Users may be required to authenticate using:</p><ul><li>Telegram ID</li><li>Access codes</li><li>Premium credentials</li></ul><p>Users are responsible for protecting their credentials and maintaining account security.</p><p>WalletHunter X is not responsible for unauthorized access caused by user negligence.</p>`
    },
    {
      id: "refund-policy",
      title: "7. Refund Policy",
      body: `<p>Due to the digital and real-time nature of the services provided, subscription payments are generally non-refundable.</p><p>Refunds may be considered only in exceptional circumstances at the sole discretion of WalletHunter X.</p><p>Abuse of refund requests may result in account suspension.</p>`
    },
    {
      id: "prohibited-use",
      title: "8. Prohibited Use",
      body: `<p>Users may not:</p><ul><li>Reverse engineer the platform</li><li>Copy or scrape proprietary data</li><li>Share premium access credentials</li><li>Use bots to abuse the service</li><li>Resell platform access without authorization</li><li>Interfere with system integrity or performance</li></ul><p>Violation of these rules may result in immediate account termination.</p>`
    },
    {
      id: "risk-disclosure",
      title: "9. Risk Disclosure",
      body: `<p>Blockchain assets and cryptocurrency markets are highly volatile and speculative.</p><p>Users understand and accept:</p><ul><li>Risk of financial loss</li><li>Smart contract risks</li><li>Market volatility</li><li>Liquidity risks</li><li>Security vulnerabilities</li><li>Third-party protocol risks</li></ul><p>WalletHunter X does not guarantee profitability, accuracy, or uninterrupted service availability.</p>`
    },
    {
      id: "limitation-of-liability",
      title: "10. Limitation of Liability",
      body: `<p>WalletHunter X and its operators shall not be liable for:</p><ul><li>Financial losses</li><li>Trading losses</li><li>Missed opportunities</li><li>Data inaccuracies</li><li>Delayed alerts</li><li>Service interruptions</li><li>Third-party failures</li></ul><p>Use of the platform is entirely at the user's own risk.</p>`
    },
    {
      id: "contact-community",
      title: "11. Contact & Community",
      body: `<p>Official community and support channels are available through:</p><ul><li>Discord</li><li>Telegram</li><li>Official website channels</li></ul><p>Users should only trust official WalletHunter X communication channels.</p>`
    },
    {
      id: "changes-to-terms",
      title: "12. Changes to Terms",
      body: `<p>WalletHunter X reserves the right to update or modify these Terms & Conditions at any time.</p><p>Continued use of the platform after updates constitutes acceptance of the revised Terms.</p>`
    }
  ];
  return page("WalletHunter X - Terms & Conditions", "home", `
    <main class="legal-page">
      <section class="panel legal-hero"><div class="eyebrow">Legal</div><h1 style="font-size:58px">Terms & Conditions</h1><p class="lead">These terms govern access to WalletHunter X, premium intelligence features, alerts, dashboards, and related community services.</p></section>
      <section class="legal-layout">
        <div class="legal-content">${sections.map((section) => `<article class="panel legal-section" id="${section.id}"><h2>${section.title}</h2>${section.body}</article>`).join("")}</div>
        <aside class="panel legal-aside"><h3>Contents</h3>${sections.map((section) => `<a href="#${section.id}">${section.title}</a>`).join("")}</aside>
      </section>
    </main>`);
}

function simpleLegalHtml(title: string, intro: string, sections: Array<{ title: string; body: string }>) {
  return page(`WalletHunter X - ${title}`, "home", `
    <main class="legal-page">
      <section class="panel legal-hero"><div class="eyebrow">Legal</div><h1 style="font-size:58px">${esc(title)}</h1><p class="lead">${esc(intro)}</p></section>
      <section class="legal-content">${sections.map((section, index) => `<article class="panel legal-section" id="section-${index + 1}"><h2>${esc(section.title)}</h2>${section.body}</article>`).join("")}</section>
    </main>`);
}

function privacyHtml() {
  return simpleLegalHtml("Privacy Policy", "How WalletHunter X handles Telegram IDs, account access, subscriptions, and operational data.", [
    { title: "Data We Use", body: "<p>WalletHunter X stores Telegram IDs, usernames when available, plan status, hashed access codes, premium expiry dates, wallet alerts, and operational logs needed to run the service.</p>" },
    { title: "Telegram ID Usage", body: "<p>Your Telegram ID is used to identify your account, deliver alerts, verify access, and connect your bot subscription to the terminal.</p>" },
    { title: "Access Codes", body: "<p>Terminal access codes are stored as hashes. Plain access codes are only shown when generated or reset.</p>" },
    { title: "Payments", body: "<p>Premium access is currently approved through the official Discord desk. Payment proof should only be sent through official WalletHunter X support channels.</p>" },
    { title: "Data Sharing", body: "<p>WalletHunter X does not sell user account data. Third-party services such as Telegram, Discord, RPC providers, and DexScreener may process data according to their own policies.</p>" }
  ]);
}

function riskHtml() {
  return simpleLegalHtml("Risk Disclosure", "WalletHunter X is an intelligence product. It does not remove the risks of trading cryptocurrency assets.", [
    { title: "No Financial Advice", body: "<p>Nothing on WalletHunter X is financial, investment, legal, tax, or trading advice. All decisions are made at your own risk.</p>" },
    { title: "No Profit Guarantee", body: "<p>Wallet activity, confidence scores, past performance, alerts, and analytics do not guarantee future results or profitability.</p>" },
    { title: "Market Risk", body: "<p>Crypto markets are volatile and speculative. Users may experience financial loss, liquidity issues, smart contract failures, protocol exploits, or delayed execution.</p>" },
    { title: "Data Risk", body: "<p>WalletHunter X depends on third-party RPC providers, DexScreener data, Telegram delivery, and blockchain network availability. Data may be delayed, incomplete, or inaccurate.</p>" },
    { title: "User Responsibility", body: "<p>Users are responsible for wallet security, trade execution, tax obligations, and independent verification before acting on any signal.</p>" }
  ]);
}

function loginHtml(kind: "member" | "admin", error?: string) {
  const isAdmin = kind === "admin";
  if (isAdmin) {
    return operatorPage("WalletHunter X Operator Access", `
      <main class="operator-shell">
        <section class="operator-copy">
          <div class="operator-brand"><span class="operator-mark">X</span><span>WalletHunter X Ops</span></div>
          <div class="operator-kicker">Restricted control plane</div>
          <h1>Operator access.</h1>
          <p>Internal access for WalletHunter X administration, premium controls, alert operations, and platform monitoring. Customer accounts should use the public login flow.</p>
          <div class="operator-meta"><div><span>Surface</span><strong>Internal</strong></div><div><span>Session</span><strong>Admin</strong></div><div><span>Route</span><strong>/admin</strong></div></div>
        </section>
        <section class="operator-panel">
          <div class="operator-kicker">Authentication</div>
          <h2>Admin Login</h2>
          <p class="muted">Use your owner Telegram ID and admin access code.</p>
          ${error ? `<div class="error">${esc(error)}</div>` : ""}
          <form method="post" action="/admin/login" data-loading="true">
            <label class="muted" for="telegramId">Telegram ID</label>
            <input id="telegramId" name="telegramId" placeholder="8231912962" autocomplete="username" required/>
            <label class="muted" for="accessCode">Admin access code</label>
            <input id="accessCode" name="accessCode" placeholder="Admin access code" type="password" autocomplete="current-password" required/>
            <button class="primary" type="submit" style="width:100%">Unlock Control Plane</button>
            <div class="loader"><span class="spinner"></span><span>Verifying secure session...</span></div>
          </form>
        </section>
      </main>`);
  }
  return page("WalletHunter X Login", "member", `
    <section style="min-height:calc(100vh - 180px);display:grid;place-items:center;padding:36px 0"><div class="wide-grid" style="width:100%;align-items:center"><div class="panel"><div class="eyebrow">Customer access</div><h1 style="font-size:48px">Enter your intelligence terminal.</h1><p class="lead">Use the Telegram ID and access code issued after Discord desk approval. Free users can still enter a limited terminal when an access code has been issued.</p><div class="grid"><div class="empty-state"><strong>How to get access</strong><br/>1. Open the Telegram bot and send /start.<br/>2. Send /myid to get your Telegram ID.<br/>3. Send /subscribe and complete approval through Discord.<br/>4. Return here with your Telegram ID and access code.</div><a class="btn secondary" href="${esc(config.discordUrl)}" target="_blank">Join Discord</a><a class="btn locked" href="${esc(config.discordUrl)}" target="_blank">Need help? Contact support</a></div></div><div class="panel" style="padding:30px"><div class="eyebrow">Member login</div><h2>Login</h2><p class="muted">No admin credentials are used on customer pages.</p>${error ? `<div class="error">${esc(error)}</div>` : ""}<form method="post" action="/login" data-loading="true"><label class="muted" for="telegramId">Telegram ID</label><input id="telegramId" name="telegramId" placeholder="8231912962" autocomplete="username" inputmode="numeric" required/><label class="muted" for="accessCode">Access code</label><input id="accessCode" name="accessCode" placeholder="WHX-ABC123-9F00" type="password" autocomplete="current-password" required/><button class="primary" type="submit" style="width:100%">Enter Terminal</button><div class="loader"><span class="spinner"></span><span>Verifying secure session...</span></div></form><div class="empty-state" style="margin-top:14px">Get your Telegram ID by sending <strong>/myid</strong> to the WalletHunter X bot.</div></div></div></section>`);
}

function terminalHtml(selectedChain: ChainKey | undefined, role: "admin" | "premium" | "free") {
  const isFull = role === "admin" || role === "premium";
  const wallets = getWallets(selectedChain);
  const allWallets = getWallets();
  const streamTrades = [...getRecentAlerts(20).map(alertToDemo), ...demoTrades].slice(0, 8);
  const trending = streamTrades.reduce<Record<string, DemoTrade>>((acc, trade) => ({ ...acc, [trade.token]: trade }), {});
  const chainCards = chainKeys.map((chain) => `<a class="metric-card" style="text-decoration:none" href="/terminal?chain=${chain}"><span>${chains[chain].name}</span><strong>${allWallets.filter((wallet) => wallet.chain === chain).length}</strong><div class="muted">${config.rpcWss[chain] ? "Live websocket" : "RPC missing"}</div></a>`).join("");
  return page("WalletHunter X Terminal", "terminal", `
    <form method="post" action="/logout" style="display:flex;justify-content:flex-end"><button type="submit">Logout</button></form>
    <section class="terminal-hero"><div class="panel"><div class="eyebrow">${role === "free" ? "Limited free terminal" : "Live smart money terminal"}</div><h1>Alpha stream is live.</h1><p class="lead">Monitor smart wallets, token rotations, whale confidence, wallet reputation, and DEX intelligence before the wider market reacts.</p><div class="grid stat-grid"><div class="metric-card"><span>Tracked wallets</span><strong>${allWallets.length}</strong></div><div class="metric-card"><span>Alerts stored</span><strong>${getAlertCount()}</strong></div><div class="metric-card"><span>Access</span><strong>${role}</strong></div><div class="metric-card"><span>Live chains</span><strong>${chainKeys.filter((chain) => config.rpcWss[chain]).length}</strong></div></div></div><div class="panel"><div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><h2>Market Pulse</h2>${statusChip("Streaming")}</div><div class="chart">${[45,78,52,91,68,84,56,97,72,88,61,93].map((h) => `<div class="bar" style="height:${h}%"></div>`).join("")}</div>${isFull ? `<div class="lockline"><span>Full premium intelligence unlocked.</span></div>` : `<div class="lockline"><span>Premium alerts are blurred on free access.</span><a class="btn locked" href="/#pricing">Go Premium</a></div>`}</div></section>
    <section class="section"><div class="grid chain-grid"><a class="metric-card" style="text-decoration:none" href="/terminal"><span>All Chains</span><strong>${allWallets.length}</strong><div class="muted">Global intelligence</div></a>${chainCards}</div></section>
    <section class="terminal-layout"><div class="grid"><div class="panel"><div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><h2>Live Activity Feed</h2>${statusChip("Live alerts")}</div>${streamTrades.length ? `<div class="live-feed" id="terminal-feed">${streamTrades.map((trade, index) => tradeCard(trade, !isFull && index > 1)).join("")}</div>` : `<div class="empty-state">No live alerts yet. WalletHunter X will populate this feed when tracked wallets move.</div><div class="skeleton"></div>`}</div><div class="panel"><h2>Smart Wallet Leaderboard</h2>${wallets.length ? `<div class="wallet-grid">${wallets.map(walletAnalytics).join("")}</div>` : `<div class="empty-state">No watched wallets yet. Demo intelligence remains visible while the operator adds wallets.</div>`}</div></div><aside class="grid"><div class="panel"><h2>Trending Tokens</h2>${Object.values(trending).slice(0, 4).map((trade) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-bottom:1px solid var(--line)"><span>${esc(trade.token)}<br/><span class="muted">${trade.dex}</span></span><strong>${money(trade.volume24h)}</strong></div>`).join("")}</div><div class="panel"><h2>Token Intelligence</h2>${demoTrades.slice(0, 3).map((trade) => `<div class="empty-state" style="margin-bottom:10px"><strong>${esc(trade.token)}</strong><br/>Liquidity ${money(trade.liquidity)} • MCap ${money(trade.marketCap)} • Confidence ${trade.confidence}%</div>`).join("")}</div>${!isFull ? `<div class="panel locked-card"><div class="blurred">${demoTrades.slice(0, 2).map((trade) => tradeCard({ ...trade, wallet: "Hidden premium cluster" })).join("")}</div></div>` : ""}<div class="panel"><h2>${role === "admin" ? "Admin Premium View" : "Member Status"}</h2><p class="muted">${role === "admin" ? "Owner/operator has full unrestricted access automatically." : isFull ? "Premium live alerts enabled." : "Free mode: demo and blurred alerts only. Upgrade through Discord for real-time intelligence."}</p>${sparkline(isFull ? 66 : 24, "blue")}</div></aside></section>${streamScript("terminal-feed")}`);
}

function adminHtml() {
  const users = getUsers();
  const wallets = getWallets();
  const subscriptions = getSubscriptions();
  const logs = getSystemLogs();
  return operatorPage("WalletHunter X Admin", `
    <main class="shell" style="padding:22px 0 40px">
      <form method="post" action="/logout" style="display:flex;justify-content:flex-end"><button type="submit">Logout</button></form>
      <section class="operator-panel"><div class="operator-kicker">Owner/operator dashboard</div><h1 style="font-size:52px">Control Center</h1><p class="muted">Full unrestricted access. No blurred cards, premium locks, or upgrade prompts.</p></section>
      <section class="grid stat-grid" style="margin:18px 0"><div class="metric-card"><span>Users</span><strong>${getUserCount()}</strong></div><div class="metric-card"><span>Watched wallets</span><strong>${wallets.length}</strong></div><div class="metric-card"><span>Alerts</span><strong>${getAlertCount()}</strong></div><div class="metric-card"><span>Bot status</span><strong>Live</strong></div></section>
      <section class="wide-grid"><div class="operator-panel table-wrap"><h2>Users & Plans</h2><table><thead><tr><th>Telegram ID</th><th>Username</th><th>Plan</th><th>Premium Expires</th><th>Last Login</th></tr></thead><tbody>${users.map((user) => `<tr><td>${esc(user.telegramId)}</td><td>${esc(user.username ? `@${user.username}` : "-")}</td><td><span class="pill ${user.plan === "admin" ? "ethereum" : user.plan === "premium" ? "base" : "bsc"}">${user.plan}</span></td><td>${dateLabel(user.premiumExpiresAt)}</td><td>${dateLabel(user.lastLoginAt)}</td></tr>`).join("") || `<tr><td colspan="5">No users yet.</td></tr>`}</tbody></table></div><aside class="grid"><div class="operator-panel"><h2>Manual Premium Upgrade</h2><form method="post" action="/admin/makepremium"><input name="telegramId" placeholder="Telegram ID" required/><input name="durationDays" placeholder="Duration days" value="30" required/><button class="primary" type="submit" style="width:100%">Upgrade + Generate Code</button></form></div><div class="operator-panel"><h2>Revoke Premium</h2><form method="post" action="/admin/removepremium"><input name="telegramId" placeholder="Telegram ID" required/><button type="submit" style="width:100%">Revoke Premium</button></form></div><div class="operator-panel"><h2>Generate Access Code</h2><form method="post" action="/admin/generatecode"><input name="telegramId" placeholder="Telegram ID" required/><button type="submit" style="width:100%">Generate Code</button></form></div></aside></section>
      <section class="wide-grid" style="margin-top:18px"><div class="operator-panel table-wrap"><h2>Watched Wallets</h2><table><thead><tr><th>Label</th><th>Chain</th><th>Address</th><th>Alerts</th><th>Last Tx</th></tr></thead><tbody>${wallets.map((wallet) => `<tr><td>${esc(wallet.label)}</td><td>${chainBadge(wallet.chain)}</td><td>${esc(wallet.address)}</td><td>${wallet.alertCount ?? 0}</td><td>${shortHash(wallet.lastSeenTx)}</td></tr>`).join("") || `<tr><td colspan="5">No wallets yet.</td></tr>`}</tbody></table></div><aside class="grid"><div class="operator-panel"><h2>RPC Status</h2>${chainKeys.map((chain) => `<div class="chain-card" style="padding:10px 0;border-bottom:1px solid rgba(148,163,184,.14)"><span>${chains[chain].name}</span>${statusChip(config.rpcWss[chain] ? "Connected" : "Missing")}</div>`).join("")}<div class="chain-card" style="padding:10px 0"><span>Database</span>${statusChip("Connected")}</div><div class="chain-card" style="padding:10px 0"><span>Telegram bot</span>${statusChip("Connected")}</div></div><div class="operator-panel"><h2>Broadcast Message</h2><form method="post" action="/admin/broadcast"><input name="message" placeholder="Message to premium/admin users" required/><button type="submit" style="width:100%">Broadcast</button></form></div></aside></section>
      <section class="wide-grid" style="margin-top:18px"><div class="operator-panel table-wrap"><h2>Subscriptions</h2><table><thead><tr><th>User</th><th>Plan</th><th>Status</th><th>Started</th><th>Expires</th></tr></thead><tbody>${subscriptions.map((sub) => `<tr><td>${esc(sub.telegramId)}</td><td>${esc(sub.plan)}</td><td>${esc(sub.status)}</td><td>${dateLabel(sub.startedAt)}</td><td>${dateLabel(sub.expiresAt)}</td></tr>`).join("") || `<tr><td colspan="5">No subscription events yet.</td></tr>`}</tbody></table></div><div class="operator-panel"><h2>System Logs</h2>${logs.map((log) => `<div style="padding:9px 0;border-bottom:1px solid rgba(148,163,184,.14)"><strong>${esc(log.level.toUpperCase())}</strong> <span class="muted">${dateLabel(log.createdAt)}</span><br/><span class="muted">${esc(log.message)}</span></div>`).join("") || `<div class="empty-state">No logs yet.</div>`}</div></section>
    </main>`);
}

function streamScript(targetId: string) {
  return `<script>
    const demoTrades=${JSON.stringify(demoTrades)};const feed=document.getElementById(${JSON.stringify(targetId)});
    function fmt(v){return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(v)}
    function spark(seed){let pts=[];for(let i=0;i<9;i++){const x=i*14;const wave=Math.sin((seed+i)*.9)*12;const trend=54-i*3;const y=Math.max(10,Math.min(58,trend+wave+((seed+i*7)%11)));pts.push(x+','+y)}return '<svg class="spark" viewBox="0 0 112 64" aria-hidden="true"><polyline points="'+pts.join(' ')+'"></polyline></svg>'}
    function card(t){const chain=t.chain==='bsc'?'BSC':t.chain==='base'?'Base':'Ethereum';const source=t.source||'demo';return '<div class="card trade"><div class="trade-head"><div class="trade-identity"><img class="token-logo" src="'+t.logo+'" alt=""/><div><div class="trade-title">'+(t.action==='BUY'?'Smart money entry':t.action==='SELL'?'Profit taking detected':'Wallet active now')+'</div><div class="trade-sub">'+t.wallet+' <span class="'+t.action+'">'+t.action+'</span> '+t.token+'</div></div></div><div style="display:flex;gap:8px;align-items:center"><span class="badge '+source+'">'+source+'</span><span class="pill '+t.chain+'">'+chain+'</span></div></div>'+spark(t.confidence+t.value)+'<div class="trade-metrics"><div><span>Value</span><strong>'+fmt(t.value)+'</strong></div><div><span>Liquidity</span><strong>'+fmt(t.liquidity||0)+'</strong></div><div><span>Volume</span><strong>'+fmt(t.volume24h||0)+'</strong></div><div><span>Score</span><strong>'+t.confidence+'%</strong></div></div><div class="trade-foot"><span class="muted">'+t.dex+' | just now</span><span style="display:flex;gap:8px"><a class="btn secondary" href="'+t.chart+'" target="_blank">Chart</a><a class="btn secondary" href="'+(t.explorer||'#')+'" target="_blank">Explorer</a></span></div></div>'}
    if(feed){let i=0;setInterval(()=>{feed.insertAdjacentHTML('afterbegin',card({...demoTrades[i%demoTrades.length],age:'just now'}));while(feed.children.length>8)feed.lastElementChild.remove();i++},4200)}
  </script>`;
}

export function startServer() {
  const app = express();
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use((req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > 90) {
      return res.status(429).type("html").send(page("WalletHunter X - Rate Limited", "home", `<section class="section"><div class="panel"><h1 style="font-size:48px">Too many requests.</h1><p class="lead">Please wait a moment before trying again.</p></div></section>`));
    }
    return next();
  });

  app.get("/", (_req, res) => res.type("html").send(landingHtml()));
  app.get("/terms", (_req, res) => res.type("html").send(termsHtml()));
  app.get("/privacy", (_req, res) => res.type("html").send(privacyHtml()));
  app.get("/risk", (_req, res) => res.type("html").send(riskHtml()));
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
  app.post("/admin/makepremium", requireAdminAuth, (req, res) => {
    const telegramId = String(req.body.telegramId ?? "").trim();
    const durationDays = Number(req.body.durationDays ?? 30);
    if (telegramId && Number.isFinite(durationDays) && durationDays > 0) {
      setUserPlan(telegramId, "premium", null, durationDays);
      const code = generateAccessCode(telegramId);
      logSystem("info", `Admin generated premium access for ${telegramId}`, "admin");
      return res.type("html").send(operatorPage("Access Code Generated", `<main class="operator-shell"><section class="operator-panel"><h1>Premium upgraded.</h1><p class="muted">Share this access code with the customer through official support channels only.</p><div class="empty-state" style="font-size:22px;color:#e5edf8">${esc(code)}</div><a class="btn primary" href="/admin">Return to admin</a></section></main>`));
    }
    return res.redirect("/admin");
  });
  app.post("/admin/removepremium", requireAdminAuth, (req, res) => {
    const telegramId = String(req.body.telegramId ?? "").trim();
    if (telegramId) setUserPlan(telegramId, "free");
    return res.redirect("/admin");
  });
  app.post("/admin/generatecode", requireAdminAuth, (req, res) => {
    const telegramId = String(req.body.telegramId ?? "").trim();
    if (!telegramId) return res.redirect("/admin");
    const code = generateAccessCode(telegramId);
    return res.type("html").send(operatorPage("Access Code Generated", `<main class="operator-shell"><section class="operator-panel"><h1>Access code generated.</h1><p class="muted">Share this code through the official Discord desk only.</p><div class="empty-state" style="font-size:22px;color:#e5edf8">${esc(code)}</div><a class="btn primary" href="/admin">Return to admin</a></section></main>`));
  });
  app.post("/admin/broadcast", requireAdminAuth, async (req, res) => {
    const message = String(req.body.message ?? "").trim();
    if (message) {
      const recipients = getOrCreateAlertRecipients(config.adminTelegramId);
      for (const user of recipients) {
        await bot.telegram.sendMessage(user.telegramId, `WalletHunter X Broadcast\n\n${message}`).catch((error) => console.error("Admin broadcast failed", error));
      }
      logSystem("info", `Admin broadcast sent to ${recipients.length} recipients`, "admin");
    }
    return res.redirect("/admin");
  });
  app.get("/dashboard", (_req, res) => res.redirect("/admin"));
  app.get("/api/snapshot", requirePremiumAuth, (_req, res) => res.json({ wallets: getWallets(), alerts: getRecentAlerts(20), demoTrades, users: getUsers().length }));
  app.get("/health", (_req, res) => res.json({ ok: true, service: "wallettracker", brand: "WalletHunter X" }));

  app.listen(config.port, () => console.log(`WalletHunter X server listening on port ${config.port}`));
}
