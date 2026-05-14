import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import { generateAccessCode, getUser, markUserLogin, setUserPlan, verifyAccessCode } from "./db.js";

export type SessionRole = "admin" | "premium" | "free";

export interface SessionPayload {
  telegramId: string;
  role: SessionRole;
  exp: number;
}

const cookieName = "whx_session";
const maxAgeSeconds = 60 * 60 * 12;

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function sign(value: string): string {
  return crypto.createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};

  return Object.fromEntries(header.split(";").map((part) => {
    const [rawKey, ...rawValue] = part.trim().split("=");
    return [rawKey, decodeURIComponent(rawValue.join("="))];
  }));
}

function createSession(telegramId: string, role: SessionRole): string {
  const payload: SessionPayload = {
    telegramId,
    role,
    exp: Math.floor(Date.now() / 1000) + maxAgeSeconds
  };
  const encoded = base64url(JSON.stringify(payload));
  return `${encoded}.${sign(encoded)}`;
}

export function readSession(req: Request): SessionPayload | undefined {
  const token = parseCookies(req)[cookieName];
  if (!token) return undefined;

  const [encoded, signature] = token.split(".");
  const expected = sign(encoded ?? "");
  if (!encoded || !signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return undefined;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return undefined;
    return payload;
  } catch {
    return undefined;
  }
}

function setSession(res: Response, telegramId: string, role: SessionRole) {
  res.cookie(cookieName, createSession(telegramId, role), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: maxAgeSeconds * 1000,
    path: "/"
  });
}

export function setAdminSession(res: Response, telegramId: string) {
  setSession(res, telegramId, "admin");
}

export function setMemberSession(res: Response, telegramId: string, role: "free" | "premium") {
  setSession(res, telegramId, role);
}

export function clearSession(res: Response) {
  res.clearCookie(cookieName, { path: "/" });
}

export function isAdminLogin(telegramId: string, accessCode: string): boolean {
  return telegramId === config.adminTelegramId && accessCode === config.adminAccessCode;
}

export function memberLoginRole(telegramId: string, accessCode: string): "free" | "premium" | undefined {
  if (!telegramId || !accessCode) return undefined;

  const user = getUser(telegramId);
  if (!user) {
    setUserPlan(telegramId, "free");
    generateAccessCode(telegramId);
    return undefined;
  }

  if (!verifyAccessCode(telegramId, accessCode)) return undefined;

  markUserLogin(telegramId);

  return user.plan === "premium" || user.plan === "admin" ? "premium" : "free";
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (session?.role === "admin" && session.telegramId === config.adminTelegramId) {
    return next();
  }

  if (req.path.startsWith("/api/")) {
    return res.status(401).json({ ok: false, error: "Admin authentication required" });
  }

  return res.redirect(`/admin/login?error=${encodeURIComponent("Admin access required")}`);
}

export function requireMemberAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (session?.role === "admin" || session?.role === "premium" || session?.role === "free") {
    return next();
  }

  if (req.path.startsWith("/api/")) {
    return res.status(401).json({ ok: false, error: "Member authentication required" });
  }

  return res.redirect(`/login?error=${encodeURIComponent("Member login required")}`);
}

export function requirePremiumAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (session?.role === "admin" || session?.role === "premium") {
    return next();
  }

  if (req.path.startsWith("/api/")) {
    return res.status(401).json({ ok: false, error: "Premium authentication required" });
  }

  return res.redirect(`/login?error=${encodeURIComponent("Premium access required")}`);
}
