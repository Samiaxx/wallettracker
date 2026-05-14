import fs from "node:fs";
import path from "node:path";
import initSqlJs, { Database, SqlValue } from "sql.js";
import { AlertRecord, ChainKey, SmartAlert, UserPlan, UserRecord, WalletRecord } from "./types.js";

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
      createdAt TEXT NOT NULL,
      PRIMARY KEY (txHash, wallet, token, chain, type)
    );

    CREATE TABLE IF NOT EXISTS users (
      telegramId TEXT PRIMARY KEY,
      username TEXT,
      plan TEXT NOT NULL,
      premiumExpiresAt TEXT,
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
  ensureColumn("users", "premiumExpiresAt", "TEXT");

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
      chain, type, explorerUrl, chartUrl, createdAt
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    new Date().toISOString()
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
    return { ...user, plan: "free", premiumExpiresAt: null };
  }

  return user;
}

export function setUserPlan(telegramId: string, plan: UserPlan, username?: string | null) {
  database().run(`
    INSERT INTO users (telegramId, username, plan, createdAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(telegramId) DO UPDATE SET plan = excluded.plan, username = COALESCE(excluded.username, users.username)
  `, [telegramId, username ?? null, plan, new Date().toISOString()]);
  persist();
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
