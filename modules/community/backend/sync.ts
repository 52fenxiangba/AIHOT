import { mergeEntries, readEntries, type Entries, type StarredItem } from "@aihot/contracts/sync";
import { ARTICLE_ID_PATTERN } from "@aihot/contracts/taxonomy";
import { isValidDate } from "@aihot/contracts/time";
import { sql } from "@aihot/backend/db";

const MAX_STARS = 500;
const MAX_CLAIMS = 2000;

export interface ClaimSyncValue {
  id: string;
  day: string;
  title: string;
  label: string;
}

export interface SyncDocument {
  stars: Entries<StarredItem>;
  claims: Entries<ClaimSyncValue>;
}

function readStarredItem(v: unknown, key: string): StarredItem | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.title !== "string" || !o.title.trim()) return null;
  const id = typeof o.id === "string" && ARTICLE_ID_PATTERN.test(o.id) ? o.id : ARTICLE_ID_PATTERN.test(key) ? key : null;
  if (!id) return null;
  return {
    id,
    title: o.title.slice(0, 300),
    summary: typeof o.summary === "string" ? o.summary.slice(0, 1000) : null,
    sourceName: typeof o.sourceName === "string" ? o.sourceName.slice(0, 120) : "",
    savedAt: typeof o.savedAt === "string" ? o.savedAt : new Date().toISOString(),
    publishedAt: typeof o.publishedAt === "string" ? o.publishedAt : null,
    score: typeof o.score === "number" && Number.isFinite(o.score) ? o.score : null,
    aiSelected: o.aiSelected === true,
  };
}

function readClaimValue(v: unknown, key: string): ClaimSyncValue | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.day !== "string" || !isValidDate(o.day)) return null;
  const id = typeof o.id === "string" && o.id.trim() ? o.id.slice(0, 120) : key.slice(0, 120);
  if (!id) return null;
  return {
    id,
    day: o.day,
    title: typeof o.title === "string" ? o.title.slice(0, 200) : id,
    label: typeof o.label === "string" ? o.label.slice(0, 80) : "",
  };
}

function capEntries<T>(entries: Entries<T>, max: number): Entries<T> {
  const list = Object.entries(entries);
  if (list.length <= max) return entries;
  list.sort((a, b) => b[1].t - a[1].t);
  return Object.fromEntries(list.slice(0, max));
}

export function normalizeSyncDoc(raw: unknown): SyncDocument {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    stars: capEntries(readEntries(o.stars, readStarredItem), MAX_STARS),
    claims: capEntries(readEntries(o.claims, readClaimValue), MAX_CLAIMS),
  };
}

export function mergeSyncDocs(cloudRaw: unknown, incomingRaw: unknown): SyncDocument {
  const cloud = normalizeSyncDoc(cloudRaw);
  const incoming = normalizeSyncDoc(incomingRaw);
  return {
    stars: capEntries(mergeEntries(cloud.stars, incoming.stars), MAX_STARS),
    claims: capEntries(mergeEntries(cloud.claims, incoming.claims), MAX_CLAIMS),
  };
}

export async function loadSyncDoc(userId: string): Promise<SyncDocument> {
  const [row] = await sql<{ doc: unknown }[]>`SELECT doc FROM community_sync_docs WHERE user_id = ${userId}`;
  return normalizeSyncDoc(row?.doc);
}

export async function mergeAndSaveSyncDoc(userId: string, incomingRaw: unknown): Promise<SyncDocument> {
  return sql.begin(async (tx) => {
    await tx`INSERT INTO community_sync_docs (user_id, doc) VALUES (${userId}, '{}'::jsonb) ON CONFLICT (user_id) DO NOTHING`;
    const [row] = await tx<{ doc: unknown }[]>`SELECT doc FROM community_sync_docs WHERE user_id = ${userId} FOR UPDATE`;
    const merged = mergeSyncDocs(row?.doc, incomingRaw);
    await tx`UPDATE community_sync_docs SET doc = ${tx.json(merged as never)}, updated_at = now() WHERE user_id = ${userId}`;
    return merged;
  });
}
