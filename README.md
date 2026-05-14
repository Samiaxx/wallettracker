# WalletHunter X

WalletHunter X is a premium Telegram smart money tracker for EVM chains. It monitors watched wallets on Base, BSC, and Ethereum, classifies BUY / SELL / TRANSFER activity, enriches alerts with DexScreener market data, and sends real-time Telegram alerts to premium users.

## Product Features

- Premium Telegram alert experience
- Real-time WebSocket tracking for Base, BSC, and Ethereum
- Watched-wallet ERC20 transfer subscriptions
- Native ETH/BNB transfer detection
- Receipt-level BUY / SELL / TRANSFER classification
- DexScreener token name, symbol, price, liquidity, market cap, DEX, and chart links
- SQLite MVP database with wallets, alerts, and users
- Premium access model with free, premium, and admin plans
- Admin commands for wallet management, premium upgrades, broadcasts, and test alerts
- Modern dashboard at `/`
- Health endpoint at `/health`
- Render-ready deployment config

## Telegram Commands

User commands:

```text
/start
/help
/myplan
/plans
/premium
/demo
/status
```

Admin commands:

```text
/setchain base|bsc|ethereum
/addwallet 0x... label
/addwalletchain base|bsc|ethereum 0x... label
/removewallet 0x...
/removewalletchain base|bsc|ethereum 0x...
/removeallwallets [base|bsc|ethereum]
/listwallets
/makepremium telegramId
/removepremium telegramId
/testalert
/debugwallet 0x...
/broadcast message
```

## Alert Format

Premium users receive alerts like:

```text
🚨 WalletHunter X Smart Money Alert

Wallet: SmartWallet1
Action: BUY
Chain: BSC
Token: PEPE
Contract: 0x...
Amount: 2,500,000 PEPE
Value: $143.20
Liquidity: $82,000
Market Cap: $540,000
DEX: PancakeSwap
Chart: DexScreener link
Tx: BscScan link
```

Free users only receive demo and delayed limited alerts.

## Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Then fill:

```env
TELEGRAM_BOT_TOKEN=
ADMIN_TELEGRAM_ID=
ADMIN_ACCESS_CODE=
MEMBER_ACCESS_CODE=
SESSION_SECRET=
BASE_RPC_WSS=
BSC_RPC_WSS=
ETH_RPC_WSS=
ETHERSCAN_API_KEY=
BSCSCAN_API_KEY=
BASESCAN_API_KEY=
PORT=3000
```

Use WebSocket RPC URLs, not HTTPS URLs. For Alchemy, convert:

```text
https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY
```

to:

```text
wss://eth-mainnet.g.alchemy.com/v2/YOUR_KEY
```

## Local Development

```bash
npm install
npm run build
npm start
```

Open:

- Public landing page: `http://localhost:3000/`
- Member login: `http://localhost:3000/login`
- Member terminal: `http://localhost:3000/terminal`
- Admin login: `http://localhost:3000/admin/login`
- Admin dashboard: `http://localhost:3000/admin`
- Health: `http://localhost:3000/health`

For development reload:

```bash
npm run dev
```

## Render Deployment

1. Push the project to GitHub.
2. Create a new Render Web Service.
3. Use:
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - Health Check Path: `/health`
4. Add every variable from `.env.example` in Render Environment Variables.
5. Deploy.

`render.yaml` is included for blueprint-style setup.

## Operating The Bot

1. Start the bot in Telegram with `/start`.
2. Add yourself as admin using `ADMIN_TELEGRAM_ID`.
3. Select a default chain for normal wallet additions:

```text
/setchain bsc
```

4. Add wallets:

```text
/addwallet 0xWalletAddress SmartWallet1
```

You can also add or remove a wallet on a specific chain without relying on the selected default:

```text
/addwalletchain bsc 0xWalletAddress SmartWallet1
/removewalletchain bsc 0xWalletAddress
```

Wallets are tracked as a unique `chain + address` pair. The same address can be tracked separately on Base, BSC, and Ethereum.

5. Upgrade paid users:

```text
/makepremium 123456789
```

6. Test the alert format:

```text
/testalert
```

## Security

- Never commit `.env`.
- Rotate any Telegram or RPC API key that has been pasted into chat or logs.
- Use premium/admin plan checks before sending full real-time alert data.
- Keep Render environment variables private.
- Admin dashboard login requires both `ADMIN_TELEGRAM_ID` and `ADMIN_ACCESS_CODE`.
- Member login uses `MEMBER_ACCESS_CODE`; free members see limited terminal data and premium/admin sessions see full terminal data.
- Set a long random `SESSION_SECRET` in production so signed web sessions cannot be forged.
