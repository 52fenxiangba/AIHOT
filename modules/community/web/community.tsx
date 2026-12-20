import { useState } from "react";
import { useLoaderData, useSearchParams, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { SITE } from "@aihot/site";
import { apiGet, cachedPage } from "@aihot/web/lib/api.server";
import { pageMeta } from "@aihot/web/lib/seo";
import { Link, useNavigate } from "@aihot/web/lib/link";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { timeAgo } from "@aihot/web/lib/format";

const CATEGORIES = [
  { key: "", label: "全部" },
  { key: "discussion", label: "综合讨论" },
  { key: "models", label: "模型与评测" },
  { key: "tools", label: "工具与玩法" },
  { key: "show", label: "项目分享" },
  { key: "qa", label: "求助问答" },
];
const LABELS = Object.fromEntries(CATEGORIES.filter((c) => c.key).map((c) => [c.key, c.label]));

interface ThreadListResponse {
  items: Array<{
    id: string;
    title: string;
    excerpt: string;
    category: string;
    pinned: boolean;
    replyCount: number;
    lastReplyAt: string;
    createdAt: string;
    authorName: string;
  }>;
  total: number;
  page: number;
  pageCount: number;
}

export const handle: Screen = { tab: "sections", name: "讨论区" };
export { pageHeaders as headers } from "@aihot/web/lib/api.server";

export const meta: MetaFunction = () => pageMeta({
  locale: "zh",
  title: "讨论区",
  description: `在 ${SITE.name} 讨论区交流 AI 模型、工具玩法、开源项目与行业动态。`,
  path: "/community",
});

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const sort = url.searchParams.get("sort") || "latest";
  const category = url.searchParams.get("category") || "";
  const q = url.searchParams.get("q") || "";
  const page = Number(url.searchParams.get("page")) || 1;
  const qs = new URLSearchParams({ sort, page: String(page) });
  if (category) qs.set("category", category);
  if (q.trim()) qs.set("q", q.trim());
  const data = await apiGet<ThreadListResponse>(`/api/community/threads?${qs}`, { signal: request.signal })
    .catch((): ThreadListResponse => ({ items: [], total: 0, page: 1, pageCount: 1 }));
  return cachedPage(15, { data, sort, category, q, page });
}

export default function CommunityPage() {
  const { data, sort, category, q } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState(q);

  function go(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in patch)) next.delete("page");
    const qs = next.toString();
    navigate(qs ? `/community?${qs}` : "/community");
  }

  return (
    <div className="mx-auto max-w-[920px] pb-14 pt-4 lg:pt-2">
      <PhoneBar back={{ to: "/", label: "首页" }} title="讨论区" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 data-page-title="" className="text-ui-heading-lg font-bold text-ink">讨论区</h1>
          <p className="mt-1 text-ui-body-sm text-ink-3">共 {data.total} 个话题，欢迎分享使用心得、开源项目与行业观点</p>
        </div>
        <Link to="/community/new" className={buttonClass("primary", "md")}>发帖</Link>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); go({ q: searchInput.trim() || null }); }}
        className="mb-4 flex flex-wrap items-center gap-2"
      >
        <input
          type="search"
          aria-label="搜索讨论区"
          placeholder="搜索标题、作者或关键词"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent sm:max-w-sm"
        />
        <button type="submit" className={buttonClass("secondary", "sm")}>搜索</button>
        {q && <button type="button" onClick={() => { setSearchInput(""); go({ q: null }); }} className="text-ui-label text-ink-3 hover:text-ink">清空</button>}
      </form>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => {
            const on = category === c.key;
            return (
              <button
                key={c.key || "all"}
                type="button"
                onClick={() => go({ category: c.key || null })}
                className={`rounded-full px-3 py-1 text-ui-label transition-colors ${on ? "bg-accent text-accent-contrast" : "bg-bg-sunk text-ink-3 hover:text-ink"}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <div className="flex gap-1 text-ui-label">
          {[["latest", "最新"], ["hot", "热门"], ["unanswered", "无人回复"]].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => go({ sort: key === "latest" ? null : key })}
              className={`rounded-control px-2.5 py-1 ${sort === key ? "bg-accent-soft font-semibold text-accent" : "text-ink-3 hover:bg-bg-sunk"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {data.items.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-ui-body text-ink-3">还没有符合条件的讨论帖。</p>
          <Link to="/community/new" className={`${buttonClass("primary", "sm")} mt-4`}>发起第一个话题</Link>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {data.items.map((item) => (
            <li key={item.id} className="card card-hover relative p-4">
              <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-4">
                {item.pinned && <span className="rounded-mark bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">置顶</span>}
                <span className="rounded-mark bg-bg-sunk px-1.5 py-0.5 text-ink-3">{LABELS[item.category] ?? "综合讨论"}</span>
                <span className="font-medium text-ink-2">{item.authorName}</span>
                <span>·</span>
                <span suppressHydrationWarning>{timeAgo(item.lastReplyAt, undefined, "zh") || item.lastReplyAt.slice(0, 10)}</span>
                <span className="ml-auto tabular-nums text-ink-3">{item.replyCount} 回复</span>
              </div>
              <h2 className="mt-1.5 text-ui-subheading-sm font-semibold text-ink">
                <Link to={`/community/${encodeURIComponent(item.id)}`} className="after:absolute after:inset-0 after:content-[''] hover:text-accent">
                  {item.title}
                </Link>
              </h2>
              {item.excerpt && <p className="mt-1 line-clamp-2 text-ui-body-sm text-ink-3">{item.excerpt}</p>}
            </li>
          ))}
        </ul>
      )}

      {data.pageCount > 1 && (
        <nav aria-label="讨论区分页" className="mt-5 flex items-center gap-3 text-ui-label text-ink-3">
          <button type="button" disabled={data.page <= 1} onClick={() => go({ page: String(data.page - 1) })} className={buttonClass("secondary", "sm")}>上一页</button>
          <span>第 {data.page} / {data.pageCount} 页</span>
          <button type="button" disabled={data.page >= data.pageCount} onClick={() => go({ page: String(data.page + 1) })} className={buttonClass("secondary", "sm")}>下一页</button>
        </nav>
      )}
    </div>
  );
}
