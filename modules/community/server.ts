import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { sql } from "@aihot/backend/db";
import { defineServerModule } from "@aihot/backend/modules";
import { sessionPrincipal } from "@aihot/backend/admin/auth";
import {
  clearSessionCookieHeader,
  createSession,
  defaultDisplayName,
  emailCodeEnabled,
  hashPassword,
  hitRateLimit,
  newId,
  normalizeEmail,
  readSession,
  revokeOtherSessions,
  revokeSession,
  sendEmailCode,
  sessionCookieHeader,
  verifyEmailCode,
  verifyPassword,
  type CommunitySession,
} from "./backend/auth.ts";
import { loadSyncDoc, mergeAndSaveSyncDoc } from "./backend/sync.ts";
import {
  adminListThreads,
  adminListUsers,
  adminUpdateThread,
  adminUpdateUser,
  createReply,
  createThread,
  deleteReply,
  deleteThread,
  getThreadDetail,
  listThreads,
} from "./backend/threads.ts";

const secure = (req: FastifyRequest) => req.protocol === "https";
const ipOf = (req: FastifyRequest) => req.ip || "unknown";

function replyError(reply: FastifyReply, status: number, error: string, code = "invalid_request") {
  return reply.code(status).header("Cache-Control", "no-store").send({ error, code });
}

async function handleRoute(req: FastifyRequest, reply: FastifyReply, fn: () => Promise<unknown>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => i.message).join("；").slice(0, 200) || "参数校验失败";
      return replyError(reply, 400, msg, "invalid_request");
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return replyError(reply, status, (err as Error).message, "request_rejected");
    }
    req.log.error({ err, path: req.url.split("?")[0] }, "community api error");
    return replyError(reply, 500, "服务暂不可用，请稍后重试", "internal_error");
  }
}

async function requireUser(req: FastifyRequest, reply: FastifyReply, needCsrf = true): Promise<CommunitySession | null> {
  const session = await readSession(req.headers.cookie);
  if (!session) {
    replyError(reply, 401, "请先登录账号", "unauthorized");
    return null;
  }
  if (needCsrf && req.headers["x-csrf-token"] !== session.csrf) {
    replyError(reply, 403, "页面状态已过期，请刷新后重试", "forbidden");
    return null;
  }
  return session;
}

async function requireAdmin(req: FastifyRequest, reply: FastifyReply, needCsrf = false) {
  const admin = await sessionPrincipal(req.headers.cookie);
  if (!admin) {
    replyError(reply, 401, "请先登录管理后台", "unauthorized");
    return null;
  }
  if (needCsrf && req.headers["x-csrf-token"] !== admin.csrf) {
    replyError(reply, 403, "CSRF 校验失败，请刷新后台页面", "forbidden");
    return null;
  }
  return admin;
}

export const communityServer = defineServerModule({
  name: "community",
  http(app: FastifyInstance) {
    app.get("/api/community/me", async (req, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const session = await readSession(req.headers.cookie);
      return {
        user: session?.user ?? null,
        csrf: session?.csrf ?? null,
        emailCodeEnabled: emailCodeEnabled(),
      };
    });

    app.post("/api/community/auth/register", async (req, reply) =>
      handleRoute(req, reply, async () => {
        if (hitRateLimit(`reg:${ipOf(req)}`, 15, 15 * 60_000)) {
          return replyError(reply, 429, "操作过于频繁，请稍后再试", "rate_limited");
        }
        const body = z.object({
          email: z.string(),
          password: z.string().min(8, "密码至少 8 位").max(128, "密码过长"),
          displayName: z.string().trim().max(30).optional(),
        }).parse(req.body);
        const email = normalizeEmail(body.email);
        if (!email) return replyError(reply, 400, "请输入有效的邮箱地址");
        const displayName = body.displayName?.trim() || defaultDisplayName(email);
        const id = newId("usr");
        const passwordHash = hashPassword(body.password);
        try {
          await sql`
            INSERT INTO community_users (id, email, display_name, password_hash)
            VALUES (${id}, ${email}, ${displayName}, ${passwordHash})`;
        } catch (err) {
          if ((err as { code?: string }).code === "23505") {
            return replyError(reply, 409, "该邮箱已注册，请直接登录", "conflict");
          }
          throw err;
        }
        const session = await createSession(id);
        reply.header("Set-Cookie", sessionCookieHeader(session.token, secure(req)));
        reply.header("Cache-Control", "private, no-store");
        return {
          user: { id, email, displayName, hasPassword: true, role: "user" },
          csrf: session.csrf,
        };
      }),
    );

    app.post("/api/community/auth/login", async (req, reply) =>
      handleRoute(req, reply, async () => {
        if (hitRateLimit(`login:${ipOf(req)}`, 20, 15 * 60_000)) {
          return replyError(reply, 429, "尝试次数过多，请稍后再试", "rate_limited");
        }
        const body = z.object({ email: z.string(), password: z.string().min(1, "请输入密码") }).parse(req.body);
        const email = normalizeEmail(body.email);
        if (!email) return replyError(reply, 400, "请输入有效的邮箱地址");
        const [user] = await sql<{
          id: string;
          email: string;
          display_name: string;
          password_hash: string | null;
          role: string;
          disabled: boolean;
        }[]>`SELECT id, email, display_name, password_hash, role, disabled FROM community_users WHERE email = ${email}`;
        if (!user || !verifyPassword(body.password, user.password_hash)) {
          return replyError(reply, 401, "邮箱或密码不正确", "invalid_credentials");
        }
        if (user.disabled) return replyError(reply, 403, "账号已被停用，请联系管理员", "disabled");
        const session = await createSession(user.id);
        reply.header("Set-Cookie", sessionCookieHeader(session.token, secure(req)));
        reply.header("Cache-Control", "private, no-store");
        return {
          user: { id: user.id, email: user.email, displayName: user.display_name, hasPassword: true, role: user.role },
          csrf: session.csrf,
        };
      }),
    );

    app.post("/api/community/auth/send-code", async (req, reply) =>
      handleRoute(req, reply, async () => {
        if (!emailCodeEnabled()) {
          return replyError(reply, 501, "本站暂未配置邮箱验证码服务，请直接使用「邮箱 + 密码」注册或登录", "not_configured");
        }
        if (hitRateLimit(`code:${ipOf(req)}`, 10, 15 * 60_000)) {
          return replyError(reply, 429, "发送过于频繁，请稍后再试", "rate_limited");
        }
        const body = z.object({ email: z.string(), purpose: z.enum(["login", "reset"]).default("login") }).parse(req.body);
        const email = normalizeEmail(body.email);
        if (!email) return replyError(reply, 400, "请输入有效的邮箱地址");
        await sendEmailCode(email, body.purpose);
        return { ok: true };
      }),
    );

    app.post("/api/community/auth/code-login", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const body = z.object({ email: z.string(), code: z.string().trim().min(4).max(12) }).parse(req.body);
        const email = normalizeEmail(body.email);
        if (!email) return replyError(reply, 400, "请输入有效的邮箱地址");
        const ok = await verifyEmailCode(email, "login", body.code);
        if (!ok) return replyError(reply, 401, "验证码无效或已过期", "invalid_code");
        let [user] = await sql<{
          id: string;
          email: string;
          display_name: string;
          password_hash: string | null;
          role: string;
          disabled: boolean;
        }[]>`SELECT id, email, display_name, password_hash, role, disabled FROM community_users WHERE email = ${email}`;
        if (!user) {
          const id = newId("usr");
          const displayName = defaultDisplayName(email);
          await sql`INSERT INTO community_users (id, email, display_name) VALUES (${id}, ${email}, ${displayName})`;
          user = { id, email, display_name: displayName, password_hash: null, role: "user", disabled: false };
        }
        if (user.disabled) return replyError(reply, 403, "账号已被停用，请联系管理员", "disabled");
        const session = await createSession(user.id);
        reply.header("Set-Cookie", sessionCookieHeader(session.token, secure(req)));
        reply.header("Cache-Control", "private, no-store");
        return {
          user: { id: user.id, email: user.email, displayName: user.display_name, hasPassword: !!user.password_hash, role: user.role },
          csrf: session.csrf,
        };
      }),
    );

    app.post("/api/community/auth/reset-password", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const body = z.object({
          email: z.string(),
          code: z.string().trim().min(4).max(12),
          newPassword: z.string().min(8, "新密码至少 8 位").max(128),
        }).parse(req.body);
        const email = normalizeEmail(body.email);
        if (!email) return replyError(reply, 400, "请输入有效的邮箱地址");
        const ok = await verifyEmailCode(email, "reset", body.code);
        if (!ok) return replyError(reply, 401, "验证码无效或已过期", "invalid_code");
        const [user] = await sql<{ id: string; disabled: boolean }[]>`SELECT id, disabled FROM community_users WHERE email = ${email}`;
        if (!user) return replyError(reply, 404, "该邮箱尚未注册", "not_found");
        if (user.disabled) return replyError(reply, 403, "账号已被停用", "disabled");
        await sql`UPDATE community_users SET password_hash = ${hashPassword(body.newPassword)}, updated_at = now() WHERE id = ${user.id}`;
        await revokeOtherSessions(user.id);
        return { ok: true };
      }),
    );

    const logout = async (req: FastifyRequest, reply: FastifyReply) => {
      const session = await readSession(req.headers.cookie);
      if (session) await revokeSession(session.tokenHash);
      reply.header("Set-Cookie", clearSessionCookieHeader(secure(req)));
      reply.header("Cache-Control", "private, no-store");
      if (req.method === "GET") return reply.redirect("/");
      return { ok: true };
    };
    app.post("/api/community/auth/logout", logout);
    app.get("/api/community/auth/logout", logout);

    app.patch("/api/community/account", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const session = await requireUser(req, reply, true);
        if (!session) return;
        const body = z.object({
          displayName: z.string().trim().min(1, "昵称不能为空").max(30, "昵称最多 30 字").optional(),
          newPassword: z.string().min(8, "新密码至少 8 位").max(128).optional(),
        }).parse(req.body);
        const passwordHash = body.newPassword ? hashPassword(body.newPassword) : null;
        await sql`
          UPDATE community_users
          SET display_name = COALESCE(${body.displayName ?? null}, display_name),
              password_hash = COALESCE(${passwordHash}, password_hash),
              updated_at = now()
          WHERE id = ${session.user.id}`;
        if (passwordHash) await revokeOtherSessions(session.user.id, session.tokenHash);
        const updated = await readSession(req.headers.cookie);
        return { ok: true, user: updated?.user ?? session.user };
      }),
    );

    app.get("/api/community/sync", async (req, reply) =>
      handleRoute(req, reply, async () => {
        reply.header("Cache-Control", "private, no-store");
        const session = await requireUser(req, reply, false);
        if (!session) return;
        return loadSyncDoc(session.user.id);
      }),
    );

    app.post("/api/community/sync", async (req, reply) =>
      handleRoute(req, reply, async () => {
        reply.header("Cache-Control", "private, no-store");
        const session = await requireUser(req, reply, true);
        if (!session) return;
        return mergeAndSaveSyncDoc(session.user.id, req.body);
      }),
    );

    app.get("/api/community/threads", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const q = req.query as Record<string, string | undefined>;
        const sort = q.sort === "hot" || q.sort === "unanswered" ? q.sort : "latest";
        const page = Number(q.page) || 1;
        reply.header("Cache-Control", "public, max-age=15");
        return listThreads({ sort, q: q.q ?? null, category: q.category ?? null, page });
      }),
    );

    app.get("/api/community/threads/:id", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const id = (req.params as { id: string }).id;
        const detail = await getThreadDetail(id);
        if (!detail) return replyError(reply, 404, "帖子不存在或已删除", "not_found");
        reply.header("Cache-Control", "public, max-age=15");
        return detail;
      }),
    );

    app.post("/api/community/threads", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const session = await requireUser(req, reply, true);
        if (!session) return;
        if (hitRateLimit(`thread:${session.user.id}`, 8, 10 * 60_000)) {
          return replyError(reply, 429, "发帖过于频繁，请稍后再试", "rate_limited");
        }
        const body = z.object({
          title: z.string().trim().min(3, "标题至少 3 个字").max(120, "标题最多 120 个字"),
          body: z.string().trim().min(5, "正文至少 5 个字").max(10000, "正文最多 10000 个字"),
          category: z.string().default("discussion"),
        }).parse(req.body);
        const id = await createThread(session.user.id, body);
        return { ok: true, id };
      }),
    );

    app.delete("/api/community/threads/:id", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const session = await requireUser(req, reply, true);
        if (!session) return;
        const id = (req.params as { id: string }).id;
        return deleteThread(id, { userId: session.user.id, isAdmin: session.user.role === "admin" });
      }),
    );

    app.post("/api/community/threads/:id/replies", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const session = await requireUser(req, reply, true);
        if (!session) return;
        if (hitRateLimit(`reply:${session.user.id}`, 20, 10 * 60_000)) {
          return replyError(reply, 429, "回复过于频繁，请稍后再试", "rate_limited");
        }
        const id = (req.params as { id: string }).id;
        const body = z.object({
          body: z.string().trim().min(2, "回复至少 2 个字").max(5000, "回复最多 5000 个字"),
        }).parse(req.body);
        const replyId = await createReply(id, session.user.id, body.body);
        return { ok: true, id: replyId };
      }),
    );

    app.delete("/api/community/replies/:id", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const session = await requireUser(req, reply, true);
        if (!session) return;
        const id = (req.params as { id: string }).id;
        return deleteReply(id, { userId: session.user.id, isAdmin: session.user.role === "admin" });
      }),
    );

    // 后台用户管理与讨论区管理（复用主站管理员会话与 CSRF）
    app.get("/api/community/admin/users", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const admin = await requireAdmin(req, reply, false);
        if (!admin) return;
        const q = req.query as Record<string, string | undefined>;
        return adminListUsers(q.q ?? null, Number(q.page) || 1);
      }),
    );

    app.patch("/api/community/admin/users/:id", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const admin = await requireAdmin(req, reply, true);
        if (!admin) return;
        const id = (req.params as { id: string }).id;
        const body = z.object({
          displayName: z.string().trim().min(1).max(30).optional(),
          newPassword: z.string().min(8).max(128).optional(),
          disabled: z.boolean().optional(),
          revokeSessions: z.boolean().optional(),
        }).parse(req.body);
        return adminUpdateUser(id, body);
      }),
    );

    app.get("/api/community/admin/threads", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const admin = await requireAdmin(req, reply, false);
        if (!admin) return;
        const q = req.query as Record<string, string | undefined>;
        return adminListThreads(q.q ?? null, q.deleted === "1", Number(q.page) || 1);
      }),
    );

    app.patch("/api/community/admin/threads/:id", async (req, reply) =>
      handleRoute(req, reply, async () => {
        const admin = await requireAdmin(req, reply, true);
        if (!admin) return;
        const id = (req.params as { id: string }).id;
        const body = z.object({
          pinned: z.boolean().optional(),
          deleted: z.boolean().optional(),
        }).parse(req.body);
        return adminUpdateThread(id, body);
      }),
    );
  },
});
