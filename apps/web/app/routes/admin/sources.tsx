import { useEffect, useState } from "react";
import { SITE } from "@aihot/site";
import { Form, useRevalidator, useSearchParams } from "react-router";
import type { Route } from "./+types/sources";
import type { AdminSources } from "@aihot/contracts/admin";
import { SELECTION, selectionThreshold } from "@aihot/industry/selection";
import { adminGet } from "../../lib/admin.server";
import { num } from "../../features/admin/format";
import { HEALTH_LABEL, KIND_LABEL, MODE_LABEL, TIER_LABEL } from "../../features/admin/labels";
import { AdminPage, Badge, ButtonLink, Card, DataTable, Dot, FilterChips, healthTone, Input, Pager, Select, Stat, Time } from "../../features/admin/ui";
import { Link, useNavigate } from "../../lib/link";



export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const list = await adminGet<AdminSources>(request, `/api/admin/sources${url.search}`);
  if (!url.searchParams.has("insights")) return { ...list, inventory: null, asOf: 0 };
  const inventory = [];
  const query = new URLSearchParams(url.search);
  for (let page = 1; ; page++) {
    query.set("page", String(page));
    const batch = page === list.page ? list : await adminGet<AdminSources>(request, `/api/admin/sources?${query}`);
    inventory.push(...batch.rows);
    if (batch.rows.length < 100) break;
  }
  return { ...list, inventory: [...new Map(inventory.map(r => [r.id, r])).values()], asOf: Date.now() };
}

export const meta: Route.MetaFunction = () => [{ title: `信源 · ${SITE.name} 后台` }];

export default function Sources({ loaderData }: Route.ComponentProps) {
  const { rows, totals, page, useLabels } = loaderData;
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const pick = (param: string, value: string) => {
    const next = new URLSearchParams(sp);
    if (value) next.set(param, value);
    else next.delete(param);
    next.delete("page");
    navigate(`?${next}`, { preventScrollReset: true });
  };
  return (
    <AdminPage
      title="信源"
      subtitle="列表按健康度排序：失败的在最前。点进详情可以预览抓取、手动采集、调整频率与参与方式。"
      actions={<ButtonLink to="/admin/sources/new" tone="primary">新建信源</ButtonLink>}
    >
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="全部" value={num(totals.total)} />
        <Stat label="启用" value={num(totals.enabled)} />
        <Stat label="失败" value={num(totals.failing)} tone={totals.failing ? "bad" : "ok"} />
        <Stat label="不稳定" value={num(totals.degraded)} tone={totals.degraded ? "warn" : undefined} />
      </div>
      <div className="mb-4">
        <button className="chip" onClick={() => pick("insights", loaderData.inventory ? "" : "1")}>{loaderData.inventory ? "收起信源分析" : "打开信源分析"}</button>
        {loaderData.inventory && <Insights rows={loaderData.inventory} asOf={loaderData.asOf} />}
      </div>
      <Card pad={false}>
        <div className="flex flex-col gap-3 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
          <Form method="get" className="flex w-full max-w-md gap-2" preventScrollReset>
            {["insights", "kind", "tier", "health", "mode", "use", "enabled"].map((k) => sp.get(k) && <input key={k} type="hidden" name={k} value={sp.get(k)!} />)}
            <Input name="q" defaultValue={sp.get("q") ?? ""} placeholder="名称、标签、ID 或地址" aria-label="搜索信源" />
          </Form>
          <div className="flex flex-wrap items-center gap-3">
            <FilterChips param="health" options={[{ value: "", label: "全部" }, { value: "failing", label: "失败" }, { value: "degraded", label: "不稳定" }, { value: "paused", label: "暂停" }]} />
            <Select aria-label="信源等级" className="!w-auto" value={sp.get("tier") ?? ""} onChange={(e) => pick("tier", e.target.value)}>
              <option value="">全部等级</option>
              {Object.entries(TIER_LABEL).map(([k, v]) => <option key={k} value={k}>{k === "T1" ? "T1 · 一手" : v}</option>)}
            </Select>
            <Select aria-label="类型" className="!w-auto" value={sp.get("kind") ?? ""} onChange={(e) => pick("kind", e.target.value)}>
              <option value="">全部类型</option>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
            {Object.keys(useLabels).length > 0 && (
              <Select aria-label="用途" className="!w-auto" value={sp.get("use") ?? ""} onChange={(e) => pick("use", e.target.value)}>
                <option value="">全部用途</option>
                {Object.entries(useLabels).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            )}
          </div>
        </div>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/admin/sources/${encodeURIComponent(r.id)}`)}
          columns={[
            {
              key: "name",
              label: "信源",
              render: (r) => (
                <div className="min-w-[220px]">
                  <Link to={`/admin/sources/${encodeURIComponent(r.id)}`} className="font-medium text-ink hover:text-accent" onClick={(e) => e.stopPropagation()}>
                    {r.name}
                  </Link>
                  <div className="font-mono text-ui-caption-md text-ink-4">{r.id}</div>
                  {r.health === "failing" && r.last_error && <div className="mt-1 line-clamp-1 text-ui-caption text-hot">{r.last_error}</div>}
                </div>
              ),
            },
            { key: "kind", label: "类型", render: (r) => <Badge>{KIND_LABEL[r.kind] ?? r.kind}</Badge> },
            {
              key: "threshold",
              label: "精选门槛",
              render: (r) => {
                const threshold = r.participation_mode === "editorial"
                  ? selectionThreshold({ tier: r.tier, selectionClass: r.selection_class, thresholdOverride: r.selection_threshold })
                  : null;
                if (threshold === null) return "不参与";
                return <span className="whitespace-nowrap">{threshold} 分{r.selection_threshold === threshold && <span className="ml-1 text-ink-4">覆盖</span>}</span>;
              },
            },
            {
              key: "mode",
              label: "参与",
              render: (r) => (
                <div className="flex gap-1">
                  <Badge tone={r.participation_mode === "editorial" ? "accent" : "muted"}>{MODE_LABEL[r.participation_mode] ?? r.participation_mode}</Badge>
                  {r.uses.map((u) => <Badge key={u} tone="info">{useLabels[u] ?? u}</Badge>)}
                  <Badge tone="info">{r.tier.replace("_", ".")}</Badge>
                  {r.selection_class && <Badge tone="muted">{SELECTION.classes[r.selection_class]?.label ?? r.selection_class}</Badge>}
                  {r.first_party && <Badge tone="ok">一手</Badge>}
                </div>
              ),
            },
            {
              key: "health",
              label: "健康",
              render: (r) => (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Dot tone={r.enabled ? healthTone(r.health) : "muted"} />
                  {r.enabled ? HEALTH_LABEL[r.health] ?? r.health : "已暂停"}
                  {r.fail_count > 0 && <span className="num text-ui-caption-md text-ink-4">×{r.fail_count}</span>}
                </span>
              ),
            },
            { key: "ok", label: "上次成功", render: (r) => <Time at={r.last_ok_at} /> },
            { key: "interval", label: "频率", align: "right", render: (r) => `${r.interval_minutes} 分` },
            { key: "items", label: "7 天条目", align: "right", render: (r) => num(r.items_7d) },
            { key: "sel", label: "30 天精选", align: "right", render: (r) => num(r.selected_30d) },
          ]}
        />
      </Card>
      <Pager page={page} hasMore={rows.length === 100} />
    </AdminPage>
  );
}

type Inventory = AdminSources["rows"];
const views = ["渠道覆盖", "一手来源占比", "七天产出排行", "月度精选排行", "七天静默信源", "从未成功采集", "超期未成功", "采集请求预算", "双信源对比"] as const;

function Insights({ rows, asOf }: { rows: Inventory; asOf: number }) {
  const [view, setView] = useState<string>(views[0]);
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const refresh = useRevalidator();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && refresh.state === "idle") refresh.revalidate();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const active = rows.filter(r => r.enabled);
  const first = active.filter(r => r.first_party).length;
  let result = rows;
  if (view === "七天产出排行") result = [...rows].sort((a,b) => b.items_7d - a.items_7d);
  if (view === "月度精选排行") result = [...rows].sort((a,b) => b.selected_30d - a.selected_30d);
  if (view === "七天静默信源") result = active.filter(r => r.items_7d === 0);
  if (view === "从未成功采集") result = active.filter(r => !r.last_ok_at);
  if (view === "超期未成功") result = active.filter(r => r.last_ok_at && asOf - Date.parse(r.last_ok_at) > 2 * r.interval_minutes * 60000);
  if (view === "采集请求预算") result = active.filter(r => r.interval_minutes > 0).sort((a,b) => a.interval_minutes - b.interval_minutes);
  if (view === "双信源对比") result = rows.filter(r => r.id === left || r.id === right);
  const channels = new Map<string, number>();
  for (const row of rows) channels.set(row.kind, (channels.get(row.kind) ?? 0) + 1);
  function download() {
    const fields = [["ID","名称","类型","启用","等级","间隔分钟","七天条目","三十天精选"], ...rows.map(r => [r.id,r.name,r.kind,r.enabled ? "是" : "否",r.tier,r.interval_minutes,r.items_7d,r.selected_30d])];
    const csv = fields.map(line => line.map(value => {
      const text = String(value);
      return '"' + (/^[\s]*[=+@-]/.test(text) ? "'" : "") + text.replaceAll('"','""') + '"';
    }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF",csv], {type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = "aihot-source-inventory.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="mt-3 rounded-control border border-line p-4">
    <div className="flex flex-wrap items-center gap-3">
      <Select aria-label="分析项目" value={view} onChange={e => setView(e.target.value)}>{views.map(v => <option key={v}>{v}</option>)}</Select>
      <button className="chip" onClick={download}>导出匹配的 {rows.length} 个信源</button>
      <button className="chip" disabled={refresh.state !== "idle"} onClick={() => refresh.revalidate()}>刷新统计</button>
    </div>
    {view === "渠道覆盖" ? <ul className="mt-3">{[...channels].map(([k,n]) => <li key={k}>{KIND_LABEL[k] ?? k} · {n} 个</li>)}{!rows.length && <li>暂无匹配信源</li>}</ul>
    : view === "一手来源占比" ? <p className="mt-3">已启用 {active.length} 个，其中一手 {first} 个，占 {active.length ? Math.round(first * 100 / active.length) + "%" : "—"}。</p>
    : <>
      {view === "双信源对比" && <div className="mt-3 flex flex-wrap gap-2">{[left,right].map((v,i) => <Select key={i} aria-label={i ? "第二个信源" : "第一个信源"} value={v} onChange={e => (i ? setRight : setLeft)(e.target.value)}><option value="">选择信源</option>{rows.map(r => <option key={r.id} value={r.id} disabled={r.id === (i ? left : right)}>{r.name}</option>)}</Select>)}</div>}
      {view === "采集请求预算" && <p>按配置间隔估算每日 {Math.round(result.reduce((sum,r) => sum + 1440 / r.interval_minutes, 0))} 次调度，实际请求量随分片和重试变化。</p>}
      {view === "超期未成功" && <p>距离上次成功已超过两个配置周期。</p>}
      <div className="mt-3 max-h-96 overflow-auto"><DataTable rows={result} rowKey={r => r.id} columns={[
        {key:"name",label:"信源",render:r => <Link to={`/admin/sources/${encodeURIComponent(r.id)}`}>{r.name}</Link>},
        {key:"interval",label:"间隔（分）",render:r => r.interval_minutes},
        {key:"items",label:"7 天条目",render:r => r.items_7d},
        {key:"selected",label:"30 天精选",render:r => r.selected_30d},
        {key:"ok",label:"上次成功",render:r => <Time at={r.last_ok_at} />},
      ]}/></div>
    </>}
  </section>;
}
