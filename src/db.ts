import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import initSqlJs, { Database, SqlValue } from "sql.js";
import { AlertRecord, ChainKey, SmartAlert, SubscriptionRecord, SystemLogRecord, UserPlan, UserRecord, WalletRecord } from "./types.js";

const dataDir = path.resolve(process.cwd(), "data");
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, "wallettracker.sqlite");
let db: Database | undefined;

export async function initDb() {
  const SQL = await initSqlJs();
  const existing = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : undefined;
  db = existing ? new SQL.Database(existing) : new SQL.Database();

  db.run(`
    CREATE TABLE IF NOT EXISTS wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      address TEXT NOT NULL,
      label TEXT NOT NULL,
      chain TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      lastSeenTx TEXT,
      alertCount INTEGER NOT NULL DEFAULT 0,
      UNIQUE(chain, address)
    );

    CREATE TABLE IF NOT EXISTS alerts (
      txHash TEXT NOT NULL,
      wallet TEXT NOT NULL,
      walletLabel TEXT,
      token TEXT NOT NULL,
      tokenSymbol TEXT,
      amount TEXT,
      valueUsd REAL,
      chain TEXT NOT NULL,
      type TEXT NOT NULL,
      explorerUrl TEXT,
      chartUrl TEXT,
      liquidityUsd REAL,
      marketCap REAL,
      volume24h REAL,
      dexId TEXT,
      source TEXT NOT NULL DEFAULT 'live',
      createdAt TEXT NOT NULL,
      PRIMARY KEY (txHash, wallet, token, chain, type)
    );

    CREATE TABLE IF NOT EXISTS users (
      telegramId TEXT PRIMARY KEY,
      username TEXT,
      plan TEXT NOT NULL,
      accessCodeHash TEXT,
      premiumExpiresAt TEXT,
      createdAt TEXT NOT NULL,
      lastLoginAt TEXT
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegramId TEXT NOT NULL,
      plan TEXT NOT NULL,
      status TEXT NOT NULL,
      startedAt TEXT NOT NULL,
      expiresAt TEXT,
      source TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS access_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegramId TEXT NOT NULL,
      codeHash TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      expiresAt TEXT,
      revokedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      context TEXT,
      createdAt TEXT NOT NULL
    );
  `);

  migrateWalletSchema();

  ensureColumn("alerts", "walletLabel", "TEXT");
  ensureColumn("alerts", "tokenSymbol", "TEXT");
  ensureColumn("alerts", "amount", "TEXT");
  ensureColumn("alerts", "valueUsd", "REAL");
  ensureColumn("alerts", "explorerUrl", "TEXT");
  ensureColumn("alerts", "chartUrl", "TEXT");
  ensureColumn("alerts", "liquidityUsd", "REAL");
  ensureColumn("alerts", "marketCap", "REAL");
  ensureColumn("alerts", "volume24h", "REAL");
  ensureColumn("alerts", "dexId", "TEXT");
  ensureColumn("alerts", "source", "TEXT NOT NULL DEFAULT 'live'");
  ensureColumn("users", "accessCodeHash", "TEXT");
  ensureColumn("users", "premiumExpiresAt", "TEXT");
  ensureColumn("users", "lastLoginAt", "TEXT");

  persist();
}

function migrateWalletSchema() {
  const rows = selectAll<{ name: string }>("PRAGMA table_info(wallets)");
  const hasModernSchema = rows.some((row) => row.name === "id")
    && rows.some((row) => row.name === "lastSeenTx")
    && rows.some((row) => row.name === "alertCount");

  if (hasModernSchema) return;

  const existingWallets = selectAll<Partial<WalletRecord>>("SELECT * FROM wallets");

  database().run("ALTER TABLE wallets RENAME TO wallets_legacy");
  database().run(`
    CREATE TABLE wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      address TEXT NOT NULL,
      label TEXT NOT NULL,
      chain TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      lastSeenTx TEXT,
      alertCount INTEGER NOT NULL DEFAULT 0,
      UNIQUE(chain, address)
    )
  `);

  for (const wallet of existingWallets) {
    if (!wallet.address || !wallet.label || !wallet.chain) continue;
    database().run(`
      INSERT OR IGNORE INTO wallets (address, label, chain, createdAt, lastSeenTx, alertCount)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [
      wallet.address.toLowerCase(),
      wallet.label,
      wallet.chain,
      wallet.createdAt ?? new Date().toISOString(),
      wallet.lastSeenTx ?? null,
      wallet.alertCount ?? 0
    ]);
  }

  database().run("DROP TABLE wallets_legacy");
}

function ensureColumn(table: string, column: string, definition: string) {
  const rows = selectAll<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!rows.some((row) => row.name === column)) {
    database().run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function database(): Database {
  if (!db) throw new Error("Database not initialized");
  return db;
}

function persist() {
  if (!db) return;
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
}

function selectAll<T>(sql: string, params: SqlValue[] = []): T[] {
  const statement = database().prepare(sql);
  statement.bind(params);

  const rows: T[] = [];
  while (statement.step()) {
    rows.push(statement.getAsObject() as T);
  }

  statement.free();
  return rows;
}

function selectOne<T>(sql: string, params: SqlValue[] = []): T | undefined {
  return selectAll<T>(sql, params)[0];
}

export function upsertUser(telegramId: string, username: string | undefined, plan: UserPlan) {
  database().run(`
    INSERT INTO users (telegramId, username, plan, createdAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(telegramId) DO UPDATE SET username = excluded.username, plan = users.plan
  `, [telegramId, username ?? null, plan, new Date().toISOString()]);
  persist();
}

export function addWallet(address: string, label: string, chain: ChainKey) {
  database().run(`
    INSERT INTO wallets (address, label, chain, createdAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(chain, address) DO UPDATE SET label = excluded.label
  `, [address.toLowerCase(), label, chain, new Date().toISOString()]);
  persist();
}

export function removeWallet(address: string, chain: ChainKey) {
  const before = getWallets().length;
  database().run("DELETE FROM wallets WHERE chain = ? AND address = ?", [chain, address.toLowerCase()]);

  persist();
  return before - getWallets().length;
}

export function removeAllWallets(chain?: ChainKey) {
  const before = getWallets().length;
  if (chain) {
    database().run("DELETE FROM wallets WHERE chain = ?", [chain]);
  } else {
    database().run("DELETE FROM wallets");
  }

  persist();
  return before - getWallets().length;
}

export function getWallets(chain?: ChainKey): WalletRecord[] {
  const sql = `
    SELECT
      wallets.*,
      (
        SELECT alerts.txHash
        FROM alerts
        WHERE alerts.wallet = wallets.address AND alerts.chain = wallets.chain
        ORDER BY alerts.createdAt DESC
        LIMIT 1
      ) as computedLastSeenTx,
      (
        SELECT COUNT(*)
        FROM alerts
        WHERE alerts.wallet = wallets.address AND alerts.chain = wallets.chain
      ) as computedAlertCount
    FROM wallets
  `;

  if (chain) {
    return normalizeWalletRows(selectAll<WalletRecord & { computedLastSeenTx?: string | null; computedAlertCount?: number }>(`${sql} WHERE wallets.chain = ? ORDER BY wallets.createdAt DESC`, [chain]));
  }

  return normalizeWalletRows(selectAll<WalletRecord & { computedLastSeenTx?: string | null; computedAlertCount?: number }>(`${sql} ORDER BY wallets.chain, wallets.createdAt DESC`));
}

export function findWallet(address: string, chain: ChainKey): WalletRecord | undefined {
  return selectOne<WalletRecord>("SELECT * FROM wallets WHERE address = ? AND chain = ?", [address.toLowerCase(), chain]);
}

export function alertExists(alert: SmartAlert): boolean {
  const row = selectOne<{ txHash: string }>(`
    SELECT txHash FROM alerts
    WHERE txHash = ? AND wallet = ? AND token = ? AND chain = ? AND type = ?
  `, [alert.txHash, alert.wallet.toLowerCase(), alert.token.toLowerCase(), alert.chain, alert.type]);

  return Boolean(row);
}

export function saveAlert(alert: SmartAlert) {
  database().run(`
    INSERT OR IGNORE INTO alerts (
      txHash, wallet, walletLabel, token, tokenSymbol, amount, valueUsd,
      chain, type, explorerUrl, chartUrl, liquidityUsd, marketCap, volume24h, dexId, source, createdAt
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    alert.txHash,
    alert.wallet.toLowerCase(),
    alert.walletLabel,
    alert.token.toLowerCase(),
    alert.tokenSymbol ?? null,
    alert.amount,
    alert.valueUsd ?? null,
    alert.chain,
    alert.type,
    alert.explorerUrl,
    alert.market?.chartUrl ?? null,
    alert.market?.liquidityUsd ?? null,
    alert.market?.marketCap ?? null,
    alert.market?.volume24h ?? null,
    alert.market?.dexId ?? null,
    alert.source ?? "live",
    alert.createdAt ?? new Date().toISOString()
  ]);
  database().run(`
    UPDATE wallets
    SET lastSeenTx = ?, alertCount = alertCount + 1
    WHERE chain = ? AND address = ?
  `, [alert.txHash, alert.chain, alert.wallet.toLowerCase()]);
  persist();
}

export function getAlertCount(): number {
  return Number(selectOne<{ count: number }>("SELECT COUNT(*) as count FROM alerts")?.count ?? 0);
}

export function getUsersForAlerts(): UserRecord[] {
  return selectAll<UserRecord>("SELECT * FROM users WHERE plan IN ('premium', 'admin')");
}

export function getFreeUsers(): UserRecord[] {
  return selectAll<UserRecord>("SELECT * FROM users WHERE plan = 'free'");
}

export function getOrCreateAlertRecipients(adminTelegramId: string): UserRecord[] {
  const users = getUsersForAlerts();
  if (users.some((user) => user.telegramId === adminTelegramId)) {
    return users;
  }

  return [
    ...users,
    {
      telegramId: adminTelegramId,
      username: null,
      plan: "admin",
      createdAt: new Date().toISOString()
    }
  ];
}

export function getUserCount(): number {
  return Number(selectOne<{ count: number }>("SELECT COUNT(*) as count FROM users")?.count ?? 0);
}

export function getUsers(): UserRecord[] {
  return selectAll<UserRecord>("SELECT * FROM users ORDER BY createdAt DESC");
}

export function getUser(telegramId: string): UserRecord | undefined {
  const user = selectOne<UserRecord>("SELECT * FROM users WHERE telegramId = ?", [telegramId]);
  if (user?.plan === "premium" && user.premiumExpiresAt && new Date(user.premiumExpiresAt).getTime() < Date.now()) {
    setUserPlan(telegramId, "free", user.username);
    logSystem("warn", `Premium expired for ${telegramId}`, "subscription");
    return { ...user, plan: "free", premiumExpiresAt: null };
  }

  return user;
}

export function setUserPlan(telegramId: string, plan: UserPlan, username?: string | null, durationDays?: number) {
  const premiumExpiresAt = plan === "premium" && durationDays
    ? new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString()
    : plan === "premium"
      ? null
      : null;

  database().run(`
    INSERT INTO users (telegramId, username, plan, premiumExpiresAt, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(telegramId) DO UPDATE SET
      plan = excluded.plan,
      premiumExpiresAt = excluded.premiumExpiresAt,
      username = COALESCE(excluded.username, users.username)
  `, [telegramId, username ?? null, plan, premiumExpiresAt, new Date().toISOString()]);

  database().run(`
    INSERT INTO subscriptions (telegramId, plan, status, startedAt, expiresAt, source)
    VALUES (?, ?, ?, ?, ?, ?)
  `, [telegramId, plan, plan === "free" ? "revoked" : "active", new Date().toISOString(), premiumExpiresAt, "manual"]);

  logSystem("info", `Plan changed for ${telegramId} to ${plan}${durationDays ? ` for ${durationDays} days` : ""}`, "subscription");
  persist();
}

export function markUserLogin(telegramId: string) {
  database().run("UPDATE users SET lastLoginAt = ? WHERE telegramId = ?", [new Date().toISOString(), telegramId]);
  persist();
}

export function hashAccessCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

export function generateAccessCode(telegramId: string): string {
  const code = `WHX-${crypto.randomBytes(3).toString("hex").toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const codeHash = hashAccessCode(code);
  const now = new Date().toISOString();

  database().run("UPDATE access_codes SET revokedAt = ? WHERE telegramId = ? AND revokedAt IS NULL", [now, telegramId]);
  database().run(`
    INSERT INTO access_codes (telegramId, codeHash, createdAt)
    VALUES (?, ?, ?)
  `, [telegramId, codeHash, now]);
  database().run(`
    INSERT INTO users (telegramId, username, plan, accessCodeHash, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(telegramId) DO UPDATE SET accessCodeHash = excluded.accessCodeHash
  `, [telegramId, null, "free", codeHash, now]);
  logSystem("info", `Access code generated for ${telegramId}`, "access");
  persist();
  return code;
}

export function verifyAccessCode(telegramId: string, code: string): boolean {
  const user = getUser(telegramId);
  if (!user?.accessCodeHash || !code) return false;
  const incoming = hashAccessCode(code.trim());
  try {
    return crypto.timingSafeEqual(Buffer.from(incoming), Buffer.from(user.accessCodeHash));
  } catch {
    return false;
  }
}

export function getSubscriptions(limit = 20): SubscriptionRecord[] {
  return selectAll<SubscriptionRecord>("SELECT * FROM subscriptions ORDER BY startedAt DESC LIMIT ?", [limit]);
}

export function logSystem(level: "info" | "warn" | "error", message: string, context?: string) {
  if (!db) return;
  database().run(`
    INSERT INTO system_logs (level, message, context, createdAt)
    VALUES (?, ?, ?, ?)
  `, [level, message, context ?? null, new Date().toISOString()]);
  persist();
}

export function getSystemLogs(limit = 40): SystemLogRecord[] {
  return selectAll<SystemLogRecord>("SELECT * FROM system_logs ORDER BY createdAt DESC LIMIT ?", [limit]);
}

export function getRecentAlerts(limit = 25): AlertRecord[] {
  return selectAll<AlertRecord>(`
    SELECT *
    FROM alerts
    ORDER BY createdAt DESC
    LIMIT ?
  `, [limit]);
}

export function getWalletDebug(address: string): WalletRecord[] {
  return normalizeWalletRows(selectAll<WalletRecord & { computedLastSeenTx?: string | null; computedAlertCount?: number }>(`
    SELECT
      wallets.*,
      (
        SELECT alerts.txHash
        FROM alerts
        WHERE alerts.wallet = wallets.address AND alerts.chain = wallets.chain
        ORDER BY alerts.createdAt DESC
        LIMIT 1
      ) as computedLastSeenTx,
      (
        SELECT COUNT(*)
        FROM alerts
        WHERE alerts.wallet = wallets.address AND alerts.chain = wallets.chain
      ) as computedAlertCount
    FROM wallets
    WHERE address = ?
    ORDER BY chain
  `, [address.toLowerCase()]));
}

function normalizeWalletRows(rows: Array<WalletRecord & { computedLastSeenTx?: string | null; computedAlertCount?: number }>): WalletRecord[] {
  return rows.map((row) => ({
    id: Number(row.id),
    address: row.address,
    label: row.label,
    chain: row.chain,
    createdAt: row.createdAt,
    lastSeenTx: row.lastSeenTx ?? row.computedLastSeenTx ?? null,
    alertCount: Number(row.computedAlertCount ?? row.alertCount ?? 0)
  }));
}
