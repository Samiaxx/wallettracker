# WalletHunter X

WalletHunter X is a customer-ready crypto intelligence SaaS for tracking high-conviction wallet activity across Base, BSC, and Ethereum. It combines a public marketing site, member terminal, Telegram bot, Discord-led premium approval flow, and internal operator dashboard.

## Product Surface

- Public homepage with hero, live terminal preview, supported chains, features, pricing, FAQ, risk disclaimer, and premium footer.
- Member login with Telegram ID plus hashed access-code authentication.
- Terminal dashboard with DEMO/LIVE alert labels, smart wallet leaderboard, chain filters, trending tokens, token intelligence, premium locks for free users, and unrestricted admin view.
- Internal admin dashboard at `/admin` with users, plans, subscriptions, watched wallets, alerts, bot/RPC/database status, premium upgrade/revoke, access-code generation, broadcast, and system logs.
- Styled legal pages: `/terms`, `/privacy`, and `/risk`.

## Customer Flow

1. User opens the Telegram bot.
2. User sends `/start`.
3. User sends `/myid`.
4. User sends `/subscribe`.
5. User completes payment through the official Discord desk and submits proof.
6. Operator approves premium access with `/makepremium telegramId durationDays` or the admin dashboard.
7. User receives an access code.
8. User logs into `/login` with Telegram ID and access code.

Premium access is currently approved through the official Discord desk. Stripe, crypto payment, and automated checkout are prepared as future payment paths.

## Plans

Free:
- Demo alerts
- Delayed or blurred intelligence
- Limited wallet and terminal view

Premium:
- Real-time alerts
- Token intelligence
- Wallet reputation
- Chart and explorer links
- Full terminal access

Private Desk:
- Custom wallet lists
- Private bot setup
- Custom alerts
- Group access

## Telegram Commands

User commands:

```text
/start
/help
/myid
/myplan
/plans
/subscribe
/accesscode
/resetaccesscode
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
/makepremium telegramId durationDays
/removepremium telegramId
/testalert
/debugwallet 0x...
/broadcast message
```

## Data Model

Core tables:

- `users`: Telegram account, plan, hashed access code, premium expiry, created time, last login.
- `wallets`: watched wallets, unique by `chain + address`.
- `alerts`: saved wallet alerts with action, token, market data, chart, explorer, and DEMO/LIVE source.
- `subscriptions`: manual subscription events.
- `access_codes`: access-code hashes and revocation history.
- `system_logs`: operator and system activity.

## Environment Variables

Copy `.env.example` to `.env` and fill the values:

```env
TELEGRAM_BOT_TOKEN=
ADMIN_TELEGRAM_ID=
ADMIN_ACCESS_CODE=
SESSION_SECRET=
DISCORD_URL=
TWITTER_URL=
PAYMENT_URL=
BASE_RPC_WSS=
BSC_RPC_WSS=
ETH_RPC_WSS=
ETHERSCAN_API_KEY=
BSCSCAN_API_KEY=
BASESCAN_API_KEY=
PORT=3000
```

Use WebSocket RPC URLs, not HTTPS URLs.

## Local Development

```bash
npm install
npm run build
npm run dev
```

Open:

- Homepage: `http://localhost:3000/`
- Member login: `http://localhost:3000/login`
- Terminal: `http://localhost:3000/terminal`
- Admin login: `http://localhost:3000/admin/login`
- Admin dashboard: `http://localhost:3000/admin`
- Terms: `http://localhost:3000/terms`
- Privacy: `http://localhost:3000/privacy`
- Risk: `http://localhost:3000/risk`
- Health: `http://localhost:3000/health`

## Render Deployment

1. Push the project to GitHub.
2. Create a Render Web Service or use `render.yaml`.
3. Use:
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - Health Check Path: `/health`
4. Add every variable from `.env.example` in Render environment variables.
5. Deploy.

## Security Notes

- Never commit `.env`.
- Access codes are hashed before storage.
- Sessions are signed with `SESSION_SECRET`.
- Admin login requires `ADMIN_TELEGRAM_ID` and `ADMIN_ACCESS_CODE`.
- Admin access is not promoted in the public navbar.
- Free users see limited/demo data; premium and admin users see full terminal data.
- DEMO alerts are labeled DEMO and real saved alerts are labeled LIVE.
- Rotate Telegram, RPC, and admin secrets if exposed.

## Legal

WalletHunter X is an informational and analytical platform. It is not financial advice, investment advice, trading advice, legal advice, or tax advice. Crypto markets are volatile and users are responsible for their own decisions.
