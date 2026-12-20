import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { sql } from "@aihot/backend/db";
import { SITE } from "@aihot/site";

export const USER_SESSION_COOKIE = "aihot_user_session";
export const SESSION_DAYS = 30;
const CODE_TTL_MINUTES = 10;
const CODE_COOLDOWN_MS = 60_000;

export interface CommunityUser {
  id: string;
  email: string;
  displayName: string;
  hasPassword: boolean;
  role: string;
}

export interface CommunitySession {
  user: CommunityUser;
  csrf: string;
  tokenHash: string;
}

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

export function defaultDisplayName(email: string): string {
  const local = email.split("@")[0] ?? "user";
  const cleaned = local.replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, 24);
  return cleaned || "AI读者";
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashPassword(password: string): string {
  if (password.length < 8 || password.length > 128) throw new Error("密码长度需在 8 到 128 位之间");
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored || !password) return false;
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  try {
    const derived = scryptSync(password, salt, 64);
    const expected = Buffer.from(hex, "hex");
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function sessionCookieHeader(token: string, secure: boolean, maxAgeSeconds = SESSION_DAYS * 86400): string {
  const parts = [
    `${USER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookieHeader(secure: boolean): string {
  return sessionCookieHeader("", secure, 0);
}

const rateBuckets = new Map<string, number[]>();
export function hitRateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateBuckets.size > 5000) rateBuckets.clear();
  const list = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  rateBuckets.set(key, list);
  return list.length > max;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(10).toString("hex")}`;
}

export async function createSession(userId: string): Promise<{ token: string; csrf: string; tokenHash: string }> {
  const token = randomBytes(32).toString("hex");
  const csrf = randomBytes(24).toString("hex");
  const tokenHash = sha256Hex(token);
  await sql`
    INSERT INTO community_sessions (token_hash, user_id, csrf_token, expires_at)
    VALUES (${tokenHash}, ${userId}, ${csrf}, now() + ${`${SESSION_DAYS} days`}::interval)`;
  return { token, csrf, tokenHash };
}

export async function readSession(cookieHeader: string | undefined): Promise<CommunitySession | null> {
  const token = parseCookie(cookieHeader, USER_SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const [row] = await sql<{
    id: string;
    email: string;
    display_name: string;
    has_password: boolean;
    role: string;
    csrf_token: string;
  }[]>`
    SELECT u.id, u.email, u.display_name, (u.password_hash IS NOT NULL) AS has_password, u.role, s.csrf_token
    FROM community_sessions s
    JOIN community_users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash} AND s.expires_at > now() AND NOT u.disabled`;
  if (!row) return null;
  return {
    user: {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      hasPassword: row.has_password,
      role: row.role,
    },
    csrf: row.csrf_token,
    tokenHash,
  };
}

export async function revokeSession(tokenHash: string): Promise<void> {
  await sql`DELETE FROM community_sessions WHERE token_hash = ${tokenHash}`;
}

export async function revokeOtherSessions(userId: string, keepTokenHash?: string): Promise<void> {
  if (keepTokenHash) {
    await sql`DELETE FROM community_sessions WHERE user_id = ${userId} AND token_hash <> ${keepTokenHash}`;
  } else {
    await sql`DELETE FROM community_sessions WHERE user_id = ${userId}`;
  }
}

export function emailCodeEnabled(): boolean {
  return !!(process.env.RESEND_API_KEY?.trim() || process.env.EMAIL_CODE_WEBHOOK_URL?.trim());
}

async function deliverEmailCode(email: string, code: string, purpose: "login" | "reset"): Promise<void> {
  const subject = purpose === "reset" ? `${SITE.name} 找回密码验证码` : `${SITE.name} 登录验证码`;
  const text = `您的${purpose === "reset" ? "密码重置" : "登录"}验证码为：${code}（${CODE_TTL_MINUTES} 分钟内有效，请勿泄露给他人）。`;
  const webhook = process.env.EMAIL_CODE_WEBHOOK_URL?.trim();
  if (webhook) {
    const r = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to: email, subject, text, code, purpose }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`邮件网关返回 HTTP ${r.status}`);
    return;
  }
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) throw new Error("站点尚未配置邮箱发信服务");
  const from = process.env.EMAIL_FROM?.trim() || `${SITE.name} <noreply@${new URL(process.env.SITE_URL || "https://localhost").hostname}>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject, text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`邮件发送失败（HTTP ${r.status}）`);
}

export async function sendEmailCode(email: string, purpose: "login" | "reset"): Promise<void> {
  const [recent] = await sql<{ created_at: Date }[]>`
    SELECT created_at FROM community_codes
    WHERE email = ${email} AND purpose = ${purpose} AND created_at > now() - interval '60 seconds'
    ORDER BY created_at DESC LIMIT 1`;
  if (recent && Date.now() - recent.created_at.getTime() < CODE_COOLDOWN_MS) {
    throw Object.assign(new Error("发送过于频繁，请 1 分钟后再试"), { statusCode: 429 });
  }
  const code = String(randomInt(100000, 1000000));
  const codeHash = sha256Hex(`${email}:${purpose}:${code}`);
  const id = newId("code");
  await sql`
    INSERT INTO community_codes (id, email, purpose, code_hash, expires_at)
    VALUES (${id}, ${email}, ${purpose}, ${codeHash}, now() + ${`${CODE_TTL_MINUTES} minutes`}::interval)`;
  await deliverEmailCode(email, code, purpose);
}

export async function verifyEmailCode(email: string, purpose: "login" | "reset", code: string): Promise<boolean> {
  const hash = sha256Hex(`${email}:${purpose}:${code.trim()}`);
  const rows = await sql<{ id: string }[]>`
    UPDATE community_codes
    SET consumed_at = now()
    WHERE id = (
      SELECT id FROM community_codes
      WHERE email = ${email} AND purpose = ${purpose} AND code_hash = ${hash}
        AND consumed_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1
    )
    RETURNING id`;
  return rows.length > 0;
}
