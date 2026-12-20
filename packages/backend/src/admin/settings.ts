// Operator settings: about-page QR codes (replaced without a release), notification targets
// (switching a group on records enabled_at so older content is never back-filled) and per-service
// request budgets (the circuit breaker paid calls check before sending).
import type { AdminBudget, AdminNotifyTarget, AdminSettings, BeforeJson } from "@aihot/contracts/admin";
import type { ContactImageSlot, MakerProfile } from "@aihot/contracts/site";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { config } from "../config.ts";
import { sql } from "../db.ts";
import { sha256 } from "../lib/ids.ts";
import { loadContact, saveContact } from "../site/contact.ts";
import { loadRankingPanel } from "../site/ranking-panel.ts";
import { audit } from "../audit.ts";
import { pushEnabled } from "../notify/deliver.ts";

import { xDay, xSpend } from "../providers/receipts.ts";

export async function saveXLimit(usd: unknown, actor: string) {
  if (usd !== null && (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0 || usd > 10000 || Number(usd.toFixed(4)) !== usd))
    throw Object.assign(new Error("请填写 0 至 10000 美元，最多四位小数"), { statusCode: 400 });
  return sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('budget:socialdata'))`;
    const [before] = await tx`SELECT value FROM settings WHERE key='socialdata.daily'`;
    await tx`INSERT INTO settings(key,value,updated_by) VALUES ('socialdata.daily',${tx.json({usd})},${actor})
      ON CONFLICT (key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=now()`;
    await audit(actor,"budget.update","budget:socialdata.daily","X 每日费用上限",before?.value ?? null,{usd},{db:tx});
    return {usd};
  });
}

export async function xOverview() {
  const spend = await xSpend(sql);
  const authors = await sql<{name:string; posts:number; usd:number}[]>`
    SELECT item.key AS name, sum(item.value::int)::int AS posts,
      sum(a.cost * item.value::int / nullif((a.usage->>'tweets')::int,0))::float8 AS usd
    FROM receipt_attempts a CROSS JOIN LATERAL jsonb_each_text(a.usage->'authors') item
    WHERE a.service='socialdata' AND a.origin='live' AND a.status='received' AND a.started_at >= ${xDay}
    GROUP BY item.key ORDER BY usd DESC, name`;
  return {...spend, authors: Array.from(authors)};
}

const MAX_CONTACT_IMAGE_BYTES = 2 * 1024 * 1024;

const CONTACT_IMAGE_NAMES: Record<ContactImageSlot, string> = {
  wechatQr: "qr-wechat",
  feishuQr: "qr-feishu",
  wechatGroupQr: "qr-wechat-group",
  makerAvatar: "maker-avatar",
};

export async function replaceContactQr(input: { slot: ContactImageSlot; data: Buffer }, actor: string) {
  if (!Object.hasOwn(CONTACT_IMAGE_NAMES, input.slot)) throw new Error("未知的图片类型");
  if (input.data.length > MAX_CONTACT_IMAGE_BYTES) throw new Error("图片最大 2MB");
  const meta = await sharp(input.data).metadata().catch(() => null);
  if (!meta || !["png", "jpeg", "webp"].includes(meta.format ?? "")) throw new Error("需要 PNG、JPG 或 WebP 图片");
  if ((meta.width ?? 0) < 120 || (meta.height ?? 0) < 120) throw new Error("图片至少需要 120 × 120 像素");
  const ext = meta.format === "jpeg" ? "jpg" : meta.format!;
  const name = `${CONTACT_IMAGE_NAMES[input.slot]}-${sha256(input.data).slice(0, 8)}.${ext}`;
  const dir = path.join(config.dataDir, "uploads");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), input.data);
  return saveContact({ [input.slot]: `/contact/${name}` }, actor, "settings.contact_qr");
}

export function validateFriendLinks(input: unknown) {
  function invalid(message: string): never {
    throw Object.assign(new Error(message), { statusCode: 400 });
  }
  if (!Array.isArray(input) || input.length > 100) return invalid("最多添加 100 个友情链接");
  const seen = new Set<string>();
  return input.map((row, index) => {
    const prefix = "第 " + (index + 1) + " 个友情链接";
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    const description = typeof row?.description === "string" ? row.description.trim() : "";
    if (!name || name.length > 60 || description.length > 160) invalid(prefix + "名称或简介长度无效");
    const url = typeof row?.url === "string" ? URL.parse(row.url.trim()) : null;
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048)
      return invalid(prefix + "请填写完整的 HTTP 或 HTTPS 网址");
    if (seen.has(url.href)) invalid(prefix + "网址重复");
    seen.add(url.href);
    return { name, url: url.href, description };
  });
}

export function saveFriendLinks(input: unknown, actor: string) {
  return saveContact({ friendLinks: validateFriendLinks(input) }, actor, "settings.friend_links");
}

export async function saveMakerProfile(input: Partial<Record<keyof MakerProfile, unknown>>, actor: string) {
  const fields = { name: 60, intro: 2000, wechatTitle: 60, wechatNote: 200, groupTitle: 60, groupNote: 200 };
  const profile = {} as MakerProfile;
  for (const field of Object.keys(fields) as Array<keyof MakerProfile>) {
    const value = input[field];
    if (typeof value !== "string" || value.trim().length > fields[field]) {
      throw Object.assign(new Error(`作者资料字段无效或超过长度限制：${field}`), { statusCode: 400 });
    }
    profile[field] = value.trim();
  }
  if (!profile.name && Object.values(profile).some(Boolean)) {
    throw Object.assign(new Error("请填写作者名称"), { statusCode: 400 });
  }
  return saveContact({ maker: profile.name ? profile : null }, actor, "settings.maker_profile");
}

/** The settings page: contact QR codes, content push targets and paid-service budgets. */
export async function settingsOverview(): Promise<BeforeJson<AdminSettings>> {
  const [contact, targets, budgets, rankingPanel, xSpend] = await Promise.all([loadContact(), listTargets(), listBudgets(), loadRankingPanel(), xOverview()]);
  return { contact, targets, budgets, rankingPanel, xSpend };
}

export async function listTargets(): Promise<BeforeJson<AdminNotifyTarget>[]> {
  return sql<BeforeJson<AdminNotifyTarget>[]>`
    SELECT t.key, t.purpose, t.kind, t.enabled, t.enabled_at, t.config_ref, t.note, t.updated_at,
           (SELECT count(*)::int FROM deliveries d WHERE d.target_key = t.key AND d.created_at > now() - interval '7 days') AS deliveries_7d,
           (SELECT max(d.sent_at) FROM deliveries d WHERE d.target_key = t.key) AS last_sent_at
    FROM notify_targets t ORDER BY t.purpose, t.key`;
}

export async function setTargetEnabled(key: string, enabled: boolean, reason: string, actor: string) {
  if (!reason?.trim()) throw new Error("reason is required");
  const [before] = await sql`SELECT enabled, enabled_at FROM notify_targets WHERE key = ${key}`;
  if (!before) return null;
  const [after] = await sql`
    UPDATE notify_targets SET enabled = ${enabled}, enabled_at = CASE WHEN ${enabled} AND NOT enabled THEN now() ELSE enabled_at END, updated_at = now()
    WHERE key = ${key} RETURNING key, enabled, enabled_at, kind`;
  await audit(actor, enabled ? "notify.enable" : "notify.disable", `notify-target:${key}`, reason, before, after);
  return { ...after, pushEnabledHere: pushEnabled(after.kind) };
}

export async function listBudgets(): Promise<BeforeJson<AdminBudget>[]> {
  return sql<BeforeJson<AdminBudget>[]>`
    SELECT b.service, b.per_minute, b.per_hour, b.per_day, b.note, b.updated_at,
           (SELECT count(*)::int FROM receipt_attempts a WHERE a.service = b.service AND a.origin = 'live' AND a.started_at > now() - interval '1 day') AS used_day,
           (SELECT count(*)::int FROM receipt_attempts a WHERE a.service = b.service AND a.origin = 'live' AND a.started_at > now() - interval '1 hour') AS used_hour
    FROM budgets b ORDER BY b.service`;
}

export async function updateBudget(service: string, input: { perMinute: number; perHour: number; perDay: number; reason: string }, actor: string) {
  if (!input.reason?.trim()) throw new Error("reason is required");
  for (const v of [input.perMinute, input.perHour, input.perDay]) if (!Number.isInteger(v) || v < 0) throw new Error("budgets are non-negative integers (0 stops the service)");
  const [before] = await sql`SELECT per_minute, per_hour, per_day FROM budgets WHERE service = ${service}`;
  const [after] = await sql`
    INSERT INTO budgets (service, per_minute, per_hour, per_day, note) VALUES (${service}, ${input.perMinute}, ${input.perHour}, ${input.perDay}, ${input.reason})
    ON CONFLICT (service) DO UPDATE SET per_minute = EXCLUDED.per_minute, per_hour = EXCLUDED.per_hour, per_day = EXCLUDED.per_day, note = EXCLUDED.note, updated_at = now()
    RETURNING service, per_minute, per_hour, per_day`;
  await audit(actor, "budget.update", `budget:${service}`, input.reason, before ?? null, after);
  return after;
}
