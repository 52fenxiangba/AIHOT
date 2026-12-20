import { useState } from "react";
import type { MetaFunction } from "react-router";
import { pageMeta } from "@aihot/web/lib/seo";
import { Link, useNavigate } from "@aihot/web/lib/link";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass, Select } from "@aihot/web/components/ui/Controls";
import { apiRequest, useAuthState } from "./client.ts";

export const handle: Screen = { tab: "sections", name: "发帖" };
export const meta: MetaFunction = () => pageMeta({ locale: "zh", title: "发起讨论", description: "在讨论区发起新的话题。", path: "/community/new", noindex: true });

export default function CommunityNewPage() {
  const auth = useAuthState();
  const navigate = useNavigate();
  const [category, setCategory] = useState("discussion");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (auth.loaded && !auth.user) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <PhoneBar back={{ to: "/community", label: "讨论区" }} title="发起讨论" />
        <div className="card space-y-4 p-6">
          <h1 data-page-title="" className="text-ui-heading-lg font-semibold text-ink">登录后才能发帖</h1>
          <p className="text-ui-body text-ink-3">发帖前请先登录或注册一个账号，只需邮箱和密码即可完成。</p>
          <Link to="/login?return=/community/new" className={buttonClass("primary", "md")}>去登录 / 注册</Link>
        </div>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; id: string }>("/api/community/threads", {
        method: "POST",
        body: JSON.stringify({ title, body, category }),
      });
      navigate(`/community/${encodeURIComponent(res.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl pb-14 pt-4">
      <PhoneBar back={{ to: "/community", label: "讨论区" }} title="发起讨论" />
      <div className="mb-4 flex items-center justify-between">
        <h1 data-page-title="" className="text-ui-heading-lg font-bold text-ink">发起讨论</h1>
        <Link to="/community" className="text-ui-label text-ink-3 hover:text-ink">← 返回讨论区</Link>
      </div>

      <form onSubmit={submit} className="card space-y-4 p-6">
        <label className="block">
          <span className="text-ui-label font-medium text-ink">分类</span>
          <Select aria-label="讨论分类" value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 block w-full sm:w-56">
            <option value="discussion">综合讨论</option>
            <option value="models">模型与评测</option>
            <option value="tools">工具与玩法</option>
            <option value="show">项目分享</option>
            <option value="qa">求助问答</option>
          </Select>
        </label>
        <label className="block">
          <span className="text-ui-label font-medium text-ink">标题（3~120 字）</span>
          <input
            type="text"
            required
            minLength={3}
            maxLength={120}
            placeholder="简明扼要地写出你想讨论的主题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-ui-label font-medium text-ink">正文（5~10000 字）</span>
          <textarea
            required
            rows={8}
            minLength={5}
            maxLength={10000}
            placeholder="写下你的观点、实践细节或遇到的问题…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="mt-1 w-full rounded-control border border-line-strong bg-surface p-3 text-ui-body leading-relaxed text-ink focus:border-accent"
          />
        </label>
        {error && <p role="alert" className="rounded-control bg-hot-soft px-3 py-2 text-ui-label text-hot">{error}</p>}
        <button type="submit" disabled={busy || !auth.loaded} className={buttonClass("primary", "md")}>
          {busy ? "发布中…" : "发布话题"}
        </button>
      </form>
    </div>
  );
}
