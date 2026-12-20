// About-page maker and contact settings. Uploaded images use content-hashed paths.
// The site pack supplies the default contact codes and can provide a fallback avatar source.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { ABOUT } from "@aihot/site";
import type { SiteContact } from "@aihot/contracts/site";
import { audit } from "../audit.ts";
import { REPO_ROOT } from "../config.ts";
import { sql } from "../db.ts";
import { proxiedImage } from "../media/imgproxy.ts";


const PACK_CODES = path.join(REPO_ROOT, "site/brand/contact");

/** The pack's code for a slot, served under /contact/; none when the pack ships no such file. */
function packCode(slot: "wechat" | "feishu"): string | null {
  const file = existsSync(PACK_CODES) ? readdirSync(PACK_CODES).sort().find((f) => f.startsWith(`qr-${slot}`) && /^[\w.-]+\.(png|jpe?g|webp)$/.test(f)) : undefined;
  return file ? `/contact/${file}` : null;
}

const DEFAULTS: SiteContact = { wechatQr: packCode("wechat"), feishuQr: packCode("feishu"), wechatGroupQr: null, makerAvatar: null, maker: null };

export async function loadContact(): Promise<SiteContact> {
  const [row] = await sql<{ value: Partial<SiteContact> }[]>`SELECT value FROM settings WHERE key = 'contact_qr'`;
  return { ...DEFAULTS, ...(row?.value ?? {}) };
}

/** Save one form or image without overwriting concurrent changes to other contact fields. */
export async function saveContact(patch: Partial<SiteContact>, actor: string, action: string): Promise<SiteContact> {
  return sql.begin(async (tx) => {
    await tx`INSERT INTO settings (key, value, updated_by) VALUES ('contact_qr', '{}'::jsonb, ${actor}) ON CONFLICT (key) DO NOTHING`;
    const [row] = await tx<{ value: Partial<SiteContact> }[]>`SELECT value FROM settings WHERE key = 'contact_qr' FOR UPDATE`;
    const before = { ...DEFAULTS, ...row!.value };
    const [after] = await tx<{ value: Partial<SiteContact> }[]>`
      UPDATE settings SET value = value || ${tx.json({ ...patch } as never)}::jsonb, updated_by = ${actor}, updated_at = now()
      WHERE key = 'contact_qr' RETURNING value`;
    const previous = Object.fromEntries((Object.keys(patch) as Array<keyof SiteContact>).map((key) => [key, before[key]]));
    await audit(actor, action, "settings:contact_qr", null, previous, patch, { db: tx });
    return { ...DEFAULTS, ...after!.value };
  });
}

/** The maker's avatar at 400px through the image proxy, or null without a maker source or icon. */
export async function loadMakerAvatar(): Promise<string | null> {
  const sourceId = ABOUT.maker?.avatarSourceId;
  if (!sourceId) return null;
  const [row] = await sql<{ icon_url: string | null }[]>`SELECT icon_url FROM sources WHERE id = ${sourceId}`;
  const icon = row?.icon_url?.replace(/_(normal|bigger|mini)(\.\w+)$/, "_400x400$2") ?? null;
  return proxiedImage(icon, "thumb");
}
