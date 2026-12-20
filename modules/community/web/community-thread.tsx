import { useState } from "react";
import { data, useLoaderData, useRevalidator, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { apiGet, cachedPage } from "@aihot/web/lib/api.server";
import { pageMeta } from "@aihot/web/lib/seo";
import { Link, useNavigate } from "@aihot/web/lib/link";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { fullDateTime } from "@aihot/web/lib/format";
import { apiRequest, useAuthState } from "./client.ts";

const LABELS: Record<string, string> = {
  discussion: "综合讨论",
  models: "模型与评测",
  tools: "工具与玩法",
  show: "项目分享",
  qa: "求助问答",
};

interface ThreadDetail {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  replyCount: number;
  createdAt: string;
  authorId: string;
  authorName: string;
  replies: Array<{
    id: string;
    body: string;
    deleted: boolean;
    createdAt: string;
    authorId: string;
    authorName: string;
  }>;
}

export const handle: Screen = { tab: "sections", name: "帖子详情" };
export { pageHeaders as headers } from "@aihot/web/lib/api.server";

export async function loader({ params, request }: LoaderFunctionArgs) {
  const id = params.id ?? "";
  const thread = await apiGet<ThreadDetail>(`/api/community/threads/${encodeURIComponent(id)}`, { signal: request.signal }).catch(() => null);
  if (!thread) throw data({ message: "not_found" }, { status: 404 });
  return cachedPage(15, { thread });
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const thread = loaderData?.thread;
  if (!thread) return [{ title: "帖子不存在" }];
  return pageMeta({
    locale: "zh",
    title: `${thread.title} · 讨论区`,
    description: thread.body.slice(0, 120),
    path: `/community/${thread.id}`,
  });
};

export default function CommunityThreadPage() {
  const { thread } = useLoaderData<typeof loader>();
  const auth = useAuthState();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDeleteThread = !!auth.user && (auth.user.id === thread.authorId || auth.user.role === "admin");

  async function submitReply(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiRequest(`/api/community/threads/${encodeURIComponent(thread.id)}/replies`, {
        method: "POST",
        body: JSON.stringify({ body: replyBody }),
      });
      setReplyBody("");
      void revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "回复失败");
    } finally {
      setBusy(false);
    }
  }

  async function removeThread() {
    if (!window.confirm("确定要删除这个话题吗？")) return;
    setBusy(true);
    try {
      await apiRequest(`/api/community/threads/${encodeURIComponent(thread.id)}`, { method: "DELETE" });
      navigate("/community");
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(false);
    }
  }

  async function removeReply(replyId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/community/replies/${encodeURIComponent(replyId)}`, { method: "DELETE" });
      void revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除回复失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl pb-14 pt-4 lg:pt-2">
      <PhoneBar back={{ to: "/community", label: "讨论区" }} title={thread.title} />
      <Link to="/community" className="mb-3 inline-block text-ui-label text-ink-3 hover:text-ink">← 返回讨论区</Link>

      <article className="card p-6">
        <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-4">
          {thread.pinned && <span className="rounded-mark bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">置顶</span>}
          <span className="rounded-mark bg-bg-sunk px-1.5 py-0.5 text-ink-3">{LABELS[thread.category] ?? "综合讨论"}</span>
          <span className="font-medium text-ink-2">{thread.authorName}</span>
          <span>·</span>
          <time dateTime={thread.createdAt}>{fullDateTime(thread.createdAt)}</time>
          {canDeleteThread && (
            <button type="button" disabled={busy} onClick={() => void removeThread()} className="ml-auto text-hot hover:underline">
              删除帖子
            </button>
          )}
        </div>
        <h1 data-page-title="" className="mt-3 text-ui-title-4 font-bold leading-snug text-ink">{thread.title}</h1>
        <div className="mt-4 whitespace-pre-wrap break-words text-ui-body leading-[1.8] text-ink-2">{thread.body}</div>
      </article>

      <section className="mt-6 space-y-3">
        <h2 className="text-ui-body-plus font-semibold text-ink">全部回复（{thread.replyCount}）</h2>
        {thread.replies.length === 0 ? (
          <p className="rounded-card border border-line px-4 py-6 text-ui-body-sm text-ink-3">还没有回复，来写第一条回复吧。</p>
        ) : (
          <ul className="space-y-2.5">
            {thread.replies.map((r) => {
              const canDel = !r.deleted && !!auth.user && (auth.user.id === r.authorId || auth.user.role === "admin");
              return (
                <li key={r.id} className="card p-4">
                  <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-4">
                    <span className="font-medium text-ink-2">{r.authorName}</span>
                    <span>·</span>
                    <time dateTime={r.createdAt}>{fullDateTime(r.createdAt)}</time>
                    {canDel && (
                      <button type="button" disabled={busy} onClick={() => void removeReply(r.id)} className="ml-auto text-ink-3 hover:text-hot">
                        删除
                      </button>
                    )}
                  </div>
                  {r.deleted ? (
                    <p className="mt-2 italic text-ui-body-sm text-ink-4">已删除</p>
                  ) : (
                    <p className="mt-2 whitespace-pre-wrap break-words text-ui-body leading-relaxed text-ink-2">{r.body}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-6">
        {auth.loaded && !auth.user ? (
          <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
            <span className="text-ui-body-sm text-ink-3">登录后即可回复话题，与大家一起讨论。</span>
            <Link to={`/login?return=${encodeURIComponent(`/community/${thread.id}`)}`} className={buttonClass("primary", "sm")}>
              登录后参与讨论
            </Link>
          </div>
        ) : (
          <form onSubmit={submitReply} className="card space-y-3 p-5">
            <label className="block">
              <span className="text-ui-label font-medium text-ink">发表回复</span>
              <textarea
                required
                rows={4}
                minLength={2}
                maxLength={5000}
                placeholder="写下你的想法或补充…"
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                className="mt-1.5 w-full rounded-control border border-line-strong bg-surface p-3 text-ui-body text-ink focus:border-accent"
              />
            </label>
            {error && <p role="alert" className="rounded-control bg-hot-soft px-3 py-2 text-ui-label text-hot">{error}</p>}
            <button type="submit" disabled={busy || !auth.loaded} className={buttonClass("primary", "md")}>
              {busy ? "发送中…" : "发布回复"}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
