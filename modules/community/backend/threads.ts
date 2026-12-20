import { sql } from "@aihot/backend/db";
import { hashPassword, newId } from "./auth.ts";

export const THREAD_CATEGORIES = [
  { key: "discussion", label: "综合讨论" },
  { key: "models", label: "模型与评测" },
  { key: "tools", label: "工具与玩法" },
  { key: "show", label: "项目分享" },
  { key: "qa", label: "求助问答" },
] as const;

export type ThreadCategory = typeof THREAD_CATEGORIES[number]["key"];

export function isThreadCategory(value: string): value is ThreadCategory {
  return THREAD_CATEGORIES.some((c) => c.key === value);
}

export interface ThreadSummary {
  id: string;
  title: string;
  excerpt: string;
  category: string;
  pinned: boolean;
  replyCount: number;
  lastReplyAt: string;
  createdAt: string;
  authorId: string;
  authorName: string;
}

export interface ThreadReplyView {
  id: string;
  body: string;
  deleted: boolean;
  createdAt: string;
  authorId: string;
  authorName: string;
}

export interface ThreadDetail extends Omit<ThreadSummary, "excerpt"> {
  body: string;
  replies: ThreadReplyView[];
}

export async function listThreads(opts: {
  sort?: "latest" | "hot" | "unanswered";
  q?: string | null;
  category?: string | null;
  page?: number;
  limit?: number;
}) {
  const sort = opts.sort ?? "latest";
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(40, Math.max(1, opts.limit ?? 20));
  const offset = (page - 1) * limit;
  const q = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const category = opts.category && isThreadCategory(opts.category) ? opts.category : null;

  const where = sql`
    t.deleted_at IS NULL
    ${category ? sql`AND t.category = ${category}` : sql``}
    ${sort === "unanswered" ? sql`AND t.reply_count = 0` : sql``}
    ${q ? sql`AND (t.title ILIKE ${q} OR t.body ILIKE ${q} OR u.display_name ILIKE ${q})` : sql``}
  `;

  const order = sort === "hot"
    ? sql`t.pinned DESC, t.reply_count DESC, t.last_reply_at DESC`
    : sort === "unanswered"
      ? sql`t.pinned DESC, t.created_at DESC`
      : sql`t.pinned DESC, t.last_reply_at DESC`;

  const [{ total }] = await sql<{ total: number }[]>`
    SELECT count(*)::int AS total
    FROM community_threads t
    JOIN community_users u ON u.id = t.user_id
    WHERE ${where}`;

  const rows = await sql<{
    id: string;
    title: string;
    body: string;
    category: string;
    pinned: boolean;
    reply_count: number;
    last_reply_at: Date;
    created_at: Date;
    user_id: string;
    display_name: string;
  }[]>`
    SELECT t.id, t.title, t.body, t.category, t.pinned, t.reply_count, t.last_reply_at, t.created_at, t.user_id, u.display_name
    FROM community_threads t
    JOIN community_users u ON u.id = t.user_id
    WHERE ${where}
    ORDER BY ${order}
    LIMIT ${limit} OFFSET ${offset}`;

  const items: ThreadSummary[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    excerpt: r.body.replace(/\s+/g, " ").trim().slice(0, 140),
    category: r.category,
    pinned: r.pinned,
    replyCount: r.reply_count,
    lastReplyAt: r.last_reply_at.toISOString(),
    createdAt: r.created_at.toISOString(),
    authorId: r.user_id,
    authorName: r.display_name,
  }));

  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / limit)) };
}

export async function getThreadDetail(id: string): Promise<ThreadDetail | null> {
  const [row] = await sql<{
    id: string;
    title: string;
    body: string;
    category: string;
    pinned: boolean;
    reply_count: number;
    last_reply_at: Date;
    created_at: Date;
    user_id: string;
    display_name: string;
  }[]>`
    SELECT t.id, t.title, t.body, t.category, t.pinned, t.reply_count, t.last_reply_at, t.created_at, t.user_id, u.display_name
    FROM community_threads t
    JOIN community_users u ON u.id = t.user_id
    WHERE t.id = ${id} AND t.deleted_at IS NULL`;
  if (!row) return null;

  const replies = await sql<{
    id: string;
    body: string;
    deleted_at: Date | null;
    created_at: Date;
    user_id: string;
    display_name: string;
  }[]>`
    SELECT r.id, r.body, r.deleted_at, r.created_at, r.user_id, u.display_name
    FROM community_replies r
    JOIN community_users u ON u.id = r.user_id
    WHERE r.thread_id = ${id}
    ORDER BY r.created_at ASC`;

  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: row.category,
    pinned: row.pinned,
    replyCount: row.reply_count,
    lastReplyAt: row.last_reply_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    authorId: row.user_id,
    authorName: row.display_name,
    replies: replies.map((r) => ({
      id: r.id,
      body: r.deleted_at ? "" : r.body,
      deleted: !!r.deleted_at,
      createdAt: r.created_at.toISOString(),
      authorId: r.user_id,
      authorName: r.display_name,
    })),
  };
}

export async function createThread(userId: string, input: { title: string; body: string; category: string }): Promise<string> {
  const id = newId("th");
  const category = isThreadCategory(input.category) ? input.category : "discussion";
  await sql`
    INSERT INTO community_threads (id, user_id, title, body, category)
    VALUES (${id}, ${userId}, ${input.title.trim()}, ${input.body.trim()}, ${category})`;
  return id;
}

export async function deleteThread(id: string, actor: { userId: string; isAdmin: boolean }): Promise<{ ok: true; alreadyDeleted?: boolean }> {
  const [row] = await sql<{ user_id: string; deleted_at: Date | null }[]>`
    SELECT user_id, deleted_at FROM community_threads WHERE id = ${id}`;
  if (!row) throw Object.assign(new Error("帖子不存在"), { statusCode: 404 });
  if (row.deleted_at) return { ok: true, alreadyDeleted: true };
  if (!actor.isAdmin && row.user_id !== actor.userId) {
    throw Object.assign(new Error("只能删除自己发布的帖子"), { statusCode: 403 });
  }
  await sql`UPDATE community_threads SET deleted_at = now(), updated_at = now() WHERE id = ${id} AND deleted_at IS NULL`;
  return { ok: true };
}

export async function createReply(threadId: string, userId: string, body: string): Promise<string> {
  const id = newId("rp");
  return sql.begin(async (tx) => {
    const [thread] = await tx<{ id: string }[]>`
      SELECT id FROM community_threads WHERE id = ${threadId} AND deleted_at IS NULL FOR UPDATE`;
    if (!thread) throw Object.assign(new Error("帖子不存在或已删除"), { statusCode: 404 });
    await tx`
      INSERT INTO community_replies (id, thread_id, user_id, body)
      VALUES (${id}, ${threadId}, ${userId}, ${body.trim()})`;
    await tx`
      UPDATE community_threads
      SET reply_count = reply_count + 1, last_reply_at = now(), updated_at = now()
      WHERE id = ${threadId}`;
    return id;
  });
}

export async function deleteReply(replyId: string, actor: { userId: string; isAdmin: boolean }): Promise<{ ok: true; alreadyDeleted?: boolean }> {
  return sql.begin(async (tx) => {
    const [row] = await tx<{ thread_id: string; user_id: string; deleted_at: Date | null }[]>`
      SELECT thread_id, user_id, deleted_at FROM community_replies WHERE id = ${replyId} FOR UPDATE`;
    if (!row) throw Object.assign(new Error("回复不存在"), { statusCode: 404 });
    // 幂等软删：已删除的回复直接返回成功，不报“不是你发的”也不重复扣减计数。
    if (row.deleted_at) return { ok: true, alreadyDeleted: true };
    if (!actor.isAdmin && row.user_id !== actor.userId) {
      throw Object.assign(new Error("只能删除自己发表的回复"), { statusCode: 403 });
    }
    await tx`UPDATE community_replies SET deleted_at = now() WHERE id = ${replyId} AND deleted_at IS NULL`;
    await tx`UPDATE community_threads SET reply_count = GREATEST(0, reply_count - 1), updated_at = now() WHERE id = ${row.thread_id}`;
    return { ok: true };
  });
}

export async function adminListUsers(q: string | null, page = 1) {
  const limit = 30;
  const offset = (Math.max(1, page) - 1) * limit;
  const pattern = q?.trim() ? `%${q.trim()}%` : null;
  const where = pattern ? sql`email ILIKE ${pattern} OR display_name ILIKE ${pattern}` : sql`true`;
  const [{ total }] = await sql<{ total: number }[]>`SELECT count(*)::int AS total FROM community_users WHERE ${where}`;
  const items = await sql<{
    id: string;
    email: string;
    display_name: string;
    disabled: boolean;
    has_password: boolean;
    created_at: Date;
    thread_count: number;
  }[]>`
    SELECT u.id, u.email, u.display_name, u.disabled, (u.password_hash IS NOT NULL) AS has_password, u.created_at,
      (SELECT count(*)::int FROM community_threads t WHERE t.user_id = u.id AND t.deleted_at IS NULL) AS thread_count
    FROM community_users u
    WHERE ${where}
    ORDER BY u.created_at DESC
    LIMIT ${limit} OFFSET ${offset}`;
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / limit)) };
}

export async function adminUpdateUser(id: string, input: {
  displayName?: string;
  newPassword?: string;
  disabled?: boolean;
  revokeSessions?: boolean;
}) {
  return sql.begin(async (tx) => {
    const [existing] = await tx<{ id: string }[]>`SELECT id FROM community_users WHERE id = ${id} FOR UPDATE`;
    if (!existing) throw Object.assign(new Error("用户不存在"), { statusCode: 404 });
    const passwordHash = input.newPassword ? hashPassword(input.newPassword) : undefined;
    await tx`
      UPDATE community_users
      SET display_name = COALESCE(${input.displayName?.trim() || null}, display_name),
          password_hash = COALESCE(${passwordHash ?? null}, password_hash),
          disabled = COALESCE(${input.disabled ?? null}, disabled),
          updated_at = now()
      WHERE id = ${id}`;
    if (input.revokeSessions || input.newPassword || input.disabled) {
      await tx`DELETE FROM community_sessions WHERE user_id = ${id}`;
    }
    return { ok: true };
  });
}

export async function adminListThreads(q: string | null, includeDeleted = false, page = 1) {
  const limit = 30;
  const offset = (Math.max(1, page) - 1) * limit;
  const pattern = q?.trim() ? `%${q.trim()}%` : null;
  const where = sql`
    ${includeDeleted ? sql`true` : sql`t.deleted_at IS NULL`}
    ${pattern ? sql`AND (t.title ILIKE ${pattern} OR u.display_name ILIKE ${pattern} OR u.email ILIKE ${pattern})` : sql``}
  `;
  const [{ total }] = await sql<{ total: number }[]>`
    SELECT count(*)::int AS total FROM community_threads t JOIN community_users u ON u.id = t.user_id WHERE ${where}`;
  const items = await sql<{
    id: string;
    title: string;
    category: string;
    pinned: boolean;
    deleted_at: Date | null;
    reply_count: number;
    created_at: Date;
    author_name: string;
    author_email: string;
  }[]>`
    SELECT t.id, t.title, t.category, t.pinned, t.deleted_at, t.reply_count, t.created_at,
      u.display_name AS author_name, u.email AS author_email
    FROM community_threads t
    JOIN community_users u ON u.id = t.user_id
    WHERE ${where}
    ORDER BY t.pinned DESC, t.created_at DESC
    LIMIT ${limit} OFFSET ${offset}`;
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / limit)) };
}

export async function adminUpdateThread(id: string, input: { pinned?: boolean; deleted?: boolean }) {
  const [row] = await sql<{ id: string }[]>`SELECT id FROM community_threads WHERE id = ${id}`;
  if (!row) throw Object.assign(new Error("帖子不存在"), { statusCode: 404 });
  await sql`
    UPDATE community_threads
    SET pinned = COALESCE(${input.pinned ?? null}, pinned),
        deleted_at = CASE
          WHEN ${input.deleted ?? null}::boolean IS TRUE THEN COALESCE(deleted_at, now())
          WHEN ${input.deleted ?? null}::boolean IS FALSE THEN NULL
          ELSE deleted_at
        END,
        updated_at = now()
    WHERE id = ${id}`;
  return { ok: true };
}
