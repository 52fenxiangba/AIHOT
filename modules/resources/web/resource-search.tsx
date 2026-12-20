import { useEffect } from "react";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { resourceIndex } from "./resource-index.server.ts";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { Link } from "@aihot/web/lib/link";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("resource-search", "跨目录搜索 AI 工具、开源项目、模型仓库和活动。");
const labels = { tools: "工具", projects: "项目", downloads: "模型", events: "活动" };
type Group = keyof typeof labels;
const size = 20;
const recentSearches = createLocalStore<string[]>("aihot-resource-search-history", raw =>
  Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string").slice(0,3) : [], []);

export async function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 120);
  const group = params.get("group") ?? "";
  const selected = Object.hasOwn(labels, group) ? group : "";
  const counts = { tools: 0, projects: 0, downloads: 0, events: 0 };
  const hits: { group: Group; name: string; detail: string; href: string; score: number }[] = [];
  const index = await resourceIndex();
  const examples = q ? [] : (["projects","downloads","events"] as const).flatMap(group => {
    const row = index.find(r => r.group === group && r.name.trim());
    return row ? [{group,name:row.name.slice(0,120)}] : [];
  });
  if (q) {
    const phrase = q.toLowerCase();
    const words = phrase.split(/\s+/);
    for (const {group,name,detail,href,searchable} of index) {
      const title = name.toLowerCase();
      if (!words.every(word => searchable.includes(word))) continue;
      counts[group]++;
      if (!selected || group === selected) {
        const score = title === phrase ? 3 : title.startsWith(phrase) ? 2 : words.every(word => title.includes(word)) ? 1 : 0;
        hits.push({ group, name, detail, href, score });
      }
    }
    hits.sort((a,b) => b.score - a.score || a.name.localeCompare(b.name, "zh-CN"));
  }
  const pages = Math.max(1, Math.ceil(hits.length / size));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  return { examples, q, selected, counts, page, pages, total: hits.length, rows: hits.slice((page - 1) * size, page * size) };
}

export default function ResourceSearch() {
  const { examples, q, selected, counts, page, pages, total, rows } = useLoaderData<typeof loader>();
  const history = recentSearches.use();
  useEffect(() => {
    if(q) recentSearches.save([q,...recentSearches.fresh().filter(term=>term!==q)].slice(0,3));
  },[q]);
  const link = (group: string, page = 1) => "?" + new URLSearchParams({ q, ...(group && { group }), ...(page > 1 && { page: String(page) }) });
  return <ResourcePage path="resource-search">
    <form method="get" key={q} className="mb-4 flex flex-wrap gap-2">
      <SearchInput name="q" aria-label="资源关键词" defaultValue={q} maxLength={120} placeholder="搜索工具、项目、模型或活动" required />
      {selected && <input type="hidden" name="group" value={selected} />}
      <button className={buttonClass("primary","sm")}>搜索资源</button>
    </form>
    {!q && (history.length || examples.length) > 0 && <section className="my-5">
      <h2 className="mb-2 font-semibold">{history.length ? "最近搜索" : "试试这些资源"}</h2>
      <div className="flex flex-wrap gap-2">{(history.length ? history.map(name=>({name,group:"" as const})) : examples).map(r=>
        <Link className="chip min-h-11" key={r.group+r.name} to={"?"+new URLSearchParams({q:r.name,...(r.group && {group:r.group})})}>{r.group && labels[r.group]+" · "}{r.name}</Link>)}</div>
    </section>}
    {q && <>
      <Link className="chip mb-3" to={"/resource-watch?" + new URLSearchParams({term:q})}>追踪这个关键词</Link>
      <nav aria-label="搜索范围" className="mb-3 flex flex-wrap gap-2">
        {Object.entries({ "": "全部", ...labels }).map(([id, label]) => <Link key={id} to={link(id)} aria-current={selected === id ? "page" : undefined}
          className={buttonClass(selected === id ? "primary" : "secondary","sm")}>{label}（{id ? counts[id as Group] : Object.values(counts).reduce((a,b) => a+b, 0)}）</Link>)}
      </nav>
      {total ? <ul className="divide-y divide-line">{rows.map((row,i) => <li key={i} className="py-3">
        {row.href.startsWith("/") ? <Link className="break-words font-semibold text-accent" to={row.href}>{row.name}</Link> : <ExternalLink href={row.href}>{row.name}</ExternalLink>}
        <p className="break-all text-ui-caption-lg text-ink-3">{labels[row.group]} · {row.detail}</p>
      </li>)}</ul> : <NoResults>此范围内没有匹配的资源。</NoResults>}
      {pages > 1 && <nav aria-label="搜索结果分页" className="flex gap-3 py-3">
        {page > 1 && <Link to={link(selected, page-1)}>上一页</Link>}第 {page} / {pages} 页
        {page < pages && <Link to={link(selected, page+1)}>下一页</Link>}
      </nav>}
    </>}
  </ResourcePage>;
}
