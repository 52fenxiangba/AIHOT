import { useState } from "react";
import { useLoaderData, useSearchParams, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { SITE } from "@aihot/site";
import { adminGet } from "@aihot/web/lib/admin.server";
import { useAdminAction } from "@aihot/web/features/admin/action";
import { AdminPage, Badge, Button, Card, Input, Time } from "@aihot/web/features/admin/ui";

interface UsersResponse {
  items: Array<{
    id: string;
    email: string;
    display_name: string;
    disabled: boolean;
    has_password: boolean;
    created_at: string;
    thread_count: number;
  }>;
  total: number;
  page: number;
  pageCount: number;
}

export const meta: MetaFunction = () => [{ title: `用户管理 · ${SITE.name} 后台` }];

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const page = Number(url.searchParams.get("page")) || 1;
  return adminGet<UsersResponse>(request, `/api/community/admin/users?q=${encodeURIComponent(q)}&page=${page}`);
}

export default function AdminUsersPage() {
  const data = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const { run, pending } = useAdminAction();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [editing, setEditing] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [pwdInput, setPwdInput] = useState("");

  return (
    <AdminPage title="用户管理" subtitle={`共 ${data.total} 位注册读者`}>
      <Card className="mb-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const next = new URLSearchParams();
            if (q.trim()) next.set("q", q.trim());
            setParams(next);
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="按邮箱或昵称搜索…" className="max-w-sm" />
          <Button type="submit" tone="primary">搜索</Button>
        </form>
      </Card>

      <Card pad={false}>
        <ul className="divide-y divide-line">
          {data.items.length === 0 ? (
            <li className="p-6 text-center text-ui-body-sm text-ink-3">暂无匹配用户</li>
          ) : data.items.map((u) => (
            <li key={u.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{u.display_name}</span>
                    <span className="text-ui-caption-lg text-ink-3">{u.email}</span>
                    {u.disabled ? <Badge tone="bad">已停用</Badge> : <Badge tone="ok">正常</Badge>}
                    {!u.has_password && <Badge tone="muted">无密码</Badge>}
                  </div>
                  <div className="mt-1 text-ui-caption text-ink-4">
                    发帖 {u.thread_count} 篇 · 注册于 <Time at={u.created_at} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(editing === u.id ? null : u.id);
                      setNameInput(u.display_name);
                      setPwdInput("");
                    }}
                  >
                    {editing === u.id ? "收起编辑" : "编辑资料 / 设密码"}
                  </Button>
                  <Button
                    size="sm"
                    tone={u.disabled ? "primary" : "danger"}
                    busy={pending === `toggle-${u.id}`}
                    onClick={() => void run("PATCH", `/api/community/admin/users/${u.id}`, { disabled: !u.disabled }, {
                      label: `toggle-${u.id}`,
                      success: u.disabled ? "账号已恢复" : "账号已停用并强制下线",
                    })}
                  >
                    {u.disabled ? "启用" : "停用"}
                  </Button>
                </div>
              </div>

              {editing === u.id && (
                <form
                  className="flex flex-wrap items-end gap-3 rounded-control bg-bg-sunk p-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const payload: Record<string, unknown> = { revokeSessions: true };
                    if (nameInput.trim()) payload.displayName = nameInput.trim();
                    if (pwdInput) payload.newPassword = pwdInput;
                    await run("PATCH", `/api/community/admin/users/${u.id}`, payload, {
                      label: `edit-${u.id}`,
                      success: "用户信息已更新并要求其重新登录",
                    });
                    setEditing(null);
                  }}
                >
                  <label className="block">
                    <span className="text-ui-caption text-ink-3">昵称</span>
                    <Input value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={30} className="mt-1" />
                  </label>
                  <label className="block">
                    <span className="text-ui-caption text-ink-3">重设密码（选填，至少 8 位）</span>
                    <Input type="password" value={pwdInput} onChange={(e) => setPwdInput(e.target.value)} minLength={8} maxLength={128} placeholder="留空则不改" className="mt-1" />
                  </label>
                  <Button type="submit" tone="primary" size="sm" busy={pending === `edit-${u.id}`}>保存并要求重登</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </AdminPage>
  );
}
