import { useState } from "react";
import { useLoaderData, useSearchParams, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { SITE } from "@aihot/site";
import { adminGet } from "@aihot/web/lib/admin.server";
import { useAdminAction } from "@aihot/web/features/admin/action";
import { AdminPage, Badge, Button, Card, Input, Time } from "@aihot/web/features/admin/ui";

interface ThreadsResponse {
  items: Array<{
    id: string;
    title: string;
    category: string;
    pinned: boolean;
    deleted_at: string | null;
    reply_count: number;
    created_at: string;
    author_name: string;
    author_email: string;
  }>;
  total: number;
  page: number;
  pageCount: number;
}

export const meta: MetaFunction = () => [{ title: `讨论区管理 · ${SITE.name} 后台` }];

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const deleted = url.searchParams.get("deleted") === "1" ? "1" : "0";
  const page = Number(url.searchParams.get("page")) || 1;
  return adminGet<ThreadsResponse>(request, `/api/community/admin/threads?q=${encodeURIComponent(q)}&deleted=${deleted}&page=${page}`);
}

export default function AdminThreadsPage() {
  const data = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const { run, pending } = useAdminAction();
  const [q, setQ] = useState(params.get("q") ?? "");
  const includeDeleted = params.get("deleted") === "1";

  return (
    <AdminPage title="讨论区管理" subtitle={`共 ${data.total} 条帖子`}>
      <Card className="mb-4">
        <form
          className="flex flex-wrap items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const next = new URLSearchParams();
            if (q.trim()) next.set("q", q.trim());
            if (includeDeleted) next.set("deleted", "1");
            setParams(next);
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="按标题或作者搜索…" className="max-w-sm" />
          <label className="inline-flex items-center gap-2 text-ui-label text-ink-2">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                if (e.target.checked) next.set("deleted", "1");
                else next.delete("deleted");
                setParams(next);
              }}
            />
            包含已删除
          </label>
          <Button type="submit" tone="primary">搜索</Button>
        </form>
      </Card>

      <Card pad={false}>
        <ul className="divide-y divide-line">
          {data.items.length === 0 ? (
            <li className="p-6 text-center text-ui-body-sm text-ink-3">暂无帖子</li>
          ) : data.items.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`/community/${encodeURIComponent(t.id)}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:text-accent">
                    {t.title}
                  </a>
                  {t.pinned && <Badge tone="accent">置顶</Badge>}
                  {t.deleted_at && <Badge tone="bad">已删除</Badge>}
                </div>
                <div className="mt-1 text-ui-caption text-ink-4">
                  {t.author_name}（{t.author_email}）· {t.reply_count} 回复 · <Time at={t.created_at} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  busy={pending === `pin-${t.id}`}
                  onClick={() => void run("PATCH", `/api/community/admin/threads/${t.id}`, { pinned: !t.pinned }, {
                    label: `pin-${t.id}`,
                    success: t.pinned ? "已取消置顶" : "已置顶",
                  })}
                >
                  {t.pinned ? "取消置顶" : "置顶"}
                </Button>
                <Button
                  size="sm"
                  tone={t.deleted_at ? "primary" : "danger"}
                  busy={pending === `del-${t.id}`}
                  onClick={() => void run("PATCH", `/api/community/admin/threads/${t.id}`, { deleted: !t.deleted_at }, {
                    label: `del-${t.id}`,
                    success: t.deleted_at ? "已恢复帖子" : "已删除帖子",
                  })}
                >
                  {t.deleted_at ? "恢复" : "删除"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </AdminPage>
  );
}
