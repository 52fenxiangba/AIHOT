import { useState } from "react";
import type { Route } from "./+types/reports";
import type { AdminReports } from "@aihot/contracts/admin";
import { isReportKey, REPORT_NAMES } from "@aihot/contracts/reports";
import { SITE } from "@aihot/site";
import { useAdminAction } from "../../features/admin/action";
import { bj } from "../../features/admin/format";
import { AdminPage, Button, Card, DataTable, Empty, Field, FilterChips, Input, ReasonDialog } from "../../features/admin/ui";
import { toast } from "../../features/admin/toast";
import { adminGet } from "../../lib/admin.server";
import { Link } from "../../lib/link";

export async function loader({ request }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  return adminGet<AdminReports>(request, `/api/admin/reports?${query}`);
}

export const meta: Route.MetaFunction = () => [{ title: `报刊管理 · ${SITE.name} 后台` }];

const EXAMPLE = { daily: "2026-11-27", weekly: "2026-W48", monthly: "2026-11" };

export default function ReportsAdmin({ loaderData: data }: Route.ComponentProps) {
  const { run, busy } = useAdminAction();
  const [target, setTarget] = useState<{ kind: AdminReports["kind"]; key: string; label: string } | null>(null);
  const pageLink = (page: number, issue?: string) => {
    const params = new URLSearchParams({ page: String(page) });
    if (data.kind !== "daily") params.set("kind", data.kind);
    if (issue) params.set("issue", issue);
    return `/admin/reports?${params}`;
  };

  return (
    <AdminPage title="报刊管理" subtitle="查看已发布期刊和历史版本，或按日期补刊。生成任务交给 Worker。"
      actions={<FilterChips param="kind" resets={["page", "issue"]} options={Object.entries(REPORT_NAMES).map(([value, label]) => ({ value: value === "daily" ? "" : value, label }))} />}
    >
      <Card title={`补刊 · ${REPORT_NAMES[data.kind]}`}>
        <form key={data.kind} className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault();
          const key = String(new FormData(event.currentTarget).get("key") ?? "").trim();
          if (!isReportKey(data.kind, key)) return toast("期刊编号格式不正确", "error");
          setTarget({ kind: data.kind, key, label: "补刊或重生成" });
        }}>
          <Field label="期刊编号">
            <Input name="key" placeholder={EXAMPLE[data.kind]} maxLength={10} required />
          </Field>
          <Button type="submit" tone="primary">提交补刊</Button>
          <Link to="/admin/runs" className="py-2 text-ui-label text-accent hover:underline">查看任务运行记录</Link>
        </form>
      </Card>

      <Card title="已发布期刊" className="mt-5" pad={false}>
        {data.issues.length === 0 ? <Empty>暂无期刊</Empty> : (
          <DataTable rows={data.issues} rowKey={(issue) => issue.key} columns={[
            { key: "issue", label: "期刊", render: (issue) => <Link className="text-accent hover:underline" to={`/${data.kind}/${issue.key}`}>{issue.key}</Link> },
            { key: "number", label: "期号", render: (issue) => issue.issueNumber ?? "—" },
            { key: "revision", label: "当前版本", render: (issue) => issue.revision },
            { key: "generated", label: "生成时间", render: (issue) => bj(issue.generatedAt) },
            { key: "actions", label: "操作", render: (issue) => (
              <div className="flex flex-wrap items-center gap-3">
                <Link className="text-accent hover:underline" to={pageLink(data.page, issue.key)}>历史版本</Link>
                <Button size="sm" onClick={() => setTarget({ kind: data.kind, key: issue.key, label: "重新生成" })}>重新生成</Button>
              </div>
            ) },
          ]} />
        )}
        {(data.page > 1 || data.hasMore) && (
          <nav aria-label="期刊分页" className="flex gap-4 px-4 py-3 text-ui-label text-accent">
            {data.page > 1 && <Link to={pageLink(data.page - 1)}>上一页</Link>}
            <span className="text-ink-3">第 {data.page} 页</span>
            {data.hasMore && <Link to={pageLink(data.page + 1)}>下一页</Link>}
          </nav>
        )}
      </Card>

      {data.history && (
        <Card title={`${data.history.key} · 历史版本`} className="mt-5" pad={false}>
          {data.history.revisions.length === 0 ? <Empty>暂无旧版</Empty> : (
            <DataTable rows={data.history.revisions} rowKey={(version) => String(version.revision)} columns={[
              { key: "revision", label: "版本", render: (version) => version.revision },
              { key: "generated", label: "生成时间", render: (version) => bj(version.generatedAt) },
              { key: "reason", label: "归档原因", render: (version) => version.reason ?? "—" },
              { key: "content", label: "内容", render: (version) => (
                <a href={`/api/admin/reports/${data.kind}/${data.history!.key}/revisions/${version.revision}`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">查看原始内容</a>
              ) },
            ]} />
          )}
        </Card>
      )}

      <ReasonDialog
        open={!!target}
        title={target && `${target.label} ${target.key}`}
        description="已有期刊会在新版本生成成功后归档。周报和月报可能调用模型。"
        confirmLabel="加入队列"
        busy={busy}
        onClose={() => setTarget(null)}
        onSubmit={async (reason) => !!target && (await run("POST", `/api/admin/reports/${target.kind}/regenerate`, { key: target.key, reason }, { success: "已加入队列，可在「运行」查看结果" })) !== null}
      />
    </AdminPage>
  );
}
