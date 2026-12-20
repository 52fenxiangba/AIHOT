import { data, Form, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { useState } from "react";
import { Select, ToggleChip } from "@aihot/web/components/ui/Controls";
import { Link } from "@aihot/web/lib/link";
import { pageMeta } from "@aihot/web/lib/seo";
import { readResource } from "./resources.server.ts";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle } from "./shared.tsx";

export const handle = resourceHandle;
export async function loader({ params, request }: LoaderFunctionArgs) {
  const { items, importedAt } = await readResource("epoch");
  const model = items.find(item => item.slug === params.slug);
  if (!model) throw data(null, { status: 404 });
  const target = new URL(request.url).searchParams.get("compare");
  const other = target && target !== model.slug ? items.find(item => item.slug === target) : null;
  const choices = items.filter(item => item.slug !== model.slug).map(({ slug, name, vendor }) => ({ slug, name, vendor }));
  return { model, importedAt, other: other ?? null, missing: Boolean(target && !other), choices };
}
export const meta: MetaFunction<typeof loader> = ({ loaderData }) => loaderData ? pageMeta({
  locale: "zh", title: (loaderData.other ? loaderData.model.name + " 与 " + loaderData.other.name : loaderData.model.name) + " · Epoch AI 能力指数",
  description: "查看模型的 ECI 指数和评测明细。", path: "/leaderboard/epoch/" + loaderData.model.slug,
}) : [];

export default function EpochDetail() {
  const { model, importedAt, other, choices, missing } = useLoaderData<typeof loader>();
  const [query, setQuery] = useState("");
  const results = model.results.filter(r => matchesSearch(query, [r.benchmark, r.version, r.source]));
  return <ResourcePage path="leaderboard" detailTitle={model.name} source="https://epoch.ai/eci" importedAt={importedAt}>
    <p className="text-ui-heading font-bold text-accent">ECI {model.score} · 第 {model.rank} 名</p>
    <p className="my-2 text-ui-body text-ink-3">{[model.vendor, model.country, model.released, model.openWeights && "开放权重"].filter(Boolean).join(" · ")}</p>
    <p className="text-ui-body">官方可信区间 {model.low != null && model.high != null ? model.low + " 至 " + model.high : "未公布"}</p>
    <ExternalLink href="https://epoch.ai/eci">查看指数方法与原始数据</ExternalLink>
    <Link to="/leaderboard/prices" className="ml-3 text-ui-label text-accent hover:underline">查询模型 API 报价</Link>
    {choices.length > 0 && <Form method="get" className="mt-4 flex flex-wrap items-center gap-2">
      <label htmlFor="compare-model" className="text-ui-label">对比型号</label>
      <Select key={model.slug + ":" + (other?.slug ?? "")} id="compare-model" name="compare" className="max-w-full"
        required defaultValue={other?.slug ?? ""}>
        <option value="" disabled>选择另一款模型</option>
        {choices.map(item => <option key={item.slug} value={item.slug}>{item.name}{item.vendor && " · " + item.vendor}</option>)}
      </Select>
      <button className="min-h-11 rounded-full bg-accent px-4 text-ui-label font-medium text-accent-contrast">查看对比</button>
    </Form>}
    {missing && <p role="status" className="mt-2 text-ui-label text-ink-3">请从当前榜单选择另一款可对比的模型。</p>}
    {other && <Comparison key={model.slug + "/" + other.slug} model={model} other={other} />}
    <h2 className="mt-5 text-ui-body-plus font-bold">用于拟合指数的评测明细（{model.results.length}）</h2>
    <ExternalLink href="https://epoch.ai/data/processed_data_for_eci.csv">查看 Epoch 原始评测 CSV</ExternalLink>
    {model.results.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">
      <SearchInput aria-label="搜索评测明细" placeholder="评测名、模型版本或来源" value={query} onChange={e => setQuery(e.target.value)} />
      <span role="status" className="text-ui-caption-lg text-ink-3">{results.length} / {model.results.length} 条</span>
    </div>}
    {!model.results.length && <p className="py-3">本次官方明细中没有与该型号关联的记录。</p>}
    {model.results.length > 0 && !results.length && <NoResults>没有匹配的评测记录。</NoResults>}
    <ul className="divide-y divide-line">{results.map((r, i) => <li key={i} className="py-3">
      <p className="font-semibold">{r.benchmark} · {Number(r.value.toPrecision(6))}</p>
      <p className="break-words text-ui-caption-lg text-ink-3">{[r.version, r.source].filter(Boolean).join(" · ")}</p>
    </li>)}</ul>
    <Link to="/leaderboard" className="text-accent hover:underline">返回官方榜</Link>
  </ResourcePage>;
}

type Model = Awaited<ReturnType<typeof loader>>["model"];

function Comparison({ model, other }: { model: Model; other: Model }) {
  const [sharedOnly, setSharedOnly] = useState(true);
  const groups = new Map<string, { left: Model["results"]; right: Model["results"] }>();
  for (const [side, records] of [["left", model.results], ["right", other.results]] as const) {
    for (const record of records) {
      let group = groups.get(record.benchmark);
      if (!group) {
        group = { left: [], right: [] };
        groups.set(record.benchmark, group);
      }
      group[side].push(record);
    }
  }
  const rows = [...groups.entries()].filter(([, group]) => !sharedOnly || (group.left.length && group.right.length))
    .sort(([a], [b]) => a.localeCompare(b, "en"));
  return <section aria-label="模型对比" className="my-5 rounded-card border border-line p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-ui-body-plus font-bold">模型对比</h2>
      <Link to={`/leaderboard/epoch/${model.slug}`} className="text-ui-label text-accent hover:underline">结束对比</Link>
    </div>
    <div className="my-3 grid grid-cols-2 gap-3">
      {[model, other].map(m => <div key={m.slug} className="min-w-0">
        <h3 className="break-words font-semibold">{m.name}</h3>
        <p className="tabular-nums text-accent">ECI {m.score} · 第 {m.rank} 名</p>
        <p className="text-ui-caption-lg text-ink-3">区间 {m.low != null && m.high != null ? m.low + " 至 " + m.high : "未公布"}</p>
      </div>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <ToggleChip on={sharedOnly} onToggle={() => setSharedOnly(!sharedOnly)}>仅看共同评测</ToggleChip>
      <span role="status" className="text-ui-caption-lg text-ink-3">{rows.length} 项评测</span>
    </div>
    {!rows.length && <p className="py-3 text-ui-label">{sharedOnly ? "两款模型没有同名评测，可关闭筛选查看各自的记录。" : "官方数据尚未提供这两款模型的评测明细。"}</p>}
    {rows.length > 0 && <table className="mt-3 w-full table-fixed text-left text-ui-label">
      <caption className="sr-only">两款模型的原始评测成绩、版本及来源</caption>
      <thead><tr>{[model, other].map(m => <th key={m.slug} scope="col" className="break-words pb-2 pr-2">{m.name}</th>)}</tr></thead>
      {rows.map(([benchmark, group]) => <tbody key={benchmark} className="border-t border-line">
        <tr><th scope="rowgroup" colSpan={2} className="break-words py-2">{benchmark}</th></tr>
        <tr>{[group.left, group.right].map((records, side) => <td key={side} className="align-top break-words pb-2 pr-2">
          {records.length ? records.map((r, index) => <div key={index} className="mb-1">
            <span className="tabular-nums">{Number(r.value.toPrecision(6))}</span>
            <div className="text-ui-caption-lg text-ink-3">{[r.version, r.source].filter(Boolean).join(" · ")}</div>
          </div>) : "未收录"}
        </td>)}</tr>
      </tbody>)}
    </table>}
  </section>;
}
