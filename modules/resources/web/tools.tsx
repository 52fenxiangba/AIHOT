import { purpose } from "./purpose.ts";
import { Link, useLoaderData } from "react-router";
import { apiGet, edgeTtl } from "@aihot/web/lib/api.server";
import { useState } from "react";
import { Select } from "@aihot/web/components/ui/Controls";
import { readResource } from "./resources.server.ts";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

type Coverage = Record<string, { total: number; recent: { id: string; title: string }[] }>;
export async function loader() {
  const [catalog, coverage] = await Promise.all([readResource("tools"), apiGet<Coverage>("/api/site/tool-coverage").catch(() => null)]);
  return { ...catalog, coverage };
}
export const handle = resourceHandle;
export const headers = () => edgeTtl(300);
export const meta = resourceMeta("tools", "查找 AI 对话、编程、图像、视频、语音、智能体和本地部署工具。");

const categories: Record<string, string> = {
  chat: "AI 对话", code: "AI 编程", image: "图像", video: "视频", audio: "语音",
  agent: "智能体", local: "本地部署", api: "模型 API", writing: "写作",
};
const prices: Record<string, string> = { free: "免费", freemium: "有免费档", paid: "付费" };

export default function ToolsPage() {
  const catalog = useLoaderData<typeof loader>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [pricing, setPricing] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const items = catalog.items.filter((tool) =>
    (!category || tool.category === category) && (!pricing || tool.pricing === pricing) &&
    (!openOnly || tool.openSource) && matchesSearch(query, [tool.name, tool.slug, ...tool.aliases, categories[tool.category]])
  );
  return (
    <ResourcePage path="tools" source={catalog.source} importedAt={catalog.importedAt}>
      {catalog.notices && catalog.notices.length > 0 && (
        <section className="mb-6 rounded-card border border-line bg-surface px-4 py-3">
          <h2 className="mb-2 text-ui-body-plus font-semibold">厂商官网动态</h2>
          <ul className="divide-y divide-line">
            {catalog.notices.slice(0, 3).map(article => (
              <li key={article.url} className="py-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="text-ui-caption-lg text-ink-3">{article.vendor} · {article.date.slice(0, 10)}</span>
                  <ExternalLink href={article.url}>{article.title}</ExternalLink>
                </div>
                {article.zh && <p className="mt-0.5 text-ui-caption-lg text-ink-3">{article.zh}</p>}
              </li>
            ))}
          </ul>
          {catalog.notices.length > 3 && (
            <details className="mt-2 text-ui-caption-lg">
              <summary className="cursor-pointer select-none text-accent hover:underline">展开全部 {catalog.notices.length} 条厂商动态</summary>
              <ul className="mt-1 divide-y divide-line">
                {catalog.notices.slice(3).map(article => (
                  <li key={article.url} className="py-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="text-ui-caption-lg text-ink-3">{article.vendor} · {article.date.slice(0, 10)}</span>
                      <ExternalLink href={article.url}>{article.title}</ExternalLink>
                    </div>
                    {article.zh && <p className="mt-0.5 text-ui-caption-lg text-ink-3">{article.zh}</p>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput aria-label="搜索工具" placeholder="搜索工具名称" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select aria-label="工具分类" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">全部分类</option>
          {Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select aria-label="收费方式" value={pricing} onChange={(e) => setPricing(e.target.value)}>
          <option value="">全部收费方式</option>
          {Object.entries(prices).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <label className="inline-flex min-h-11 items-center gap-2 px-1 text-ui-label text-ink-3">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> 仅开源
        </label>
      </div>
      <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{items.length} / {catalog.items.length} 个工具</p>
      {items.length === 0 ? <NoResults /> : (
        <ul className="grid gap-x-5 sm:grid-cols-2">
          {items.map((tool) => (
            <li key={tool.slug} className="flex min-w-0 items-center justify-between gap-3 border-t border-line py-3">
              <div className="min-w-0">
                <h2 className="break-words text-ui-body-plus font-semibold text-ink">{tool.name}</h2><p>{purpose(tool.slug) || categories[tool.category]+"工具"}</p>
                <p className="mt-1 text-ui-caption-lg text-ink-3">{categories[tool.category] ?? tool.category} · {prices[tool.pricing] ?? tool.pricing}{tool.openSource && " · 开源"}</p>
                {catalog.coverage?.[tool.slug] ? (
                  <details className="mt-1 text-ui-caption-lg">
                    <summary>本站报道 {catalog.coverage[tool.slug].total} 篇</summary>
                    <ul>{catalog.coverage[tool.slug].recent.map(r => <li key={r.id}><Link className="text-accent" to={`/items/${r.id}`}>{r.title}</Link></li>)}</ul>
                  </details>
                ) : <p className="text-ui-caption-lg text-ink-4">{catalog.coverage ? "本站报道 0 篇" : "本站报道数暂不可用"}</p>}
              </div>
              {tool.homepage && <ExternalLink href={tool.homepage}>官网<span className="sr-only"> · {tool.name}</span></ExternalLink>}
            </li>
          ))}
        </ul>
      )}
    </ResourcePage>
  );
}
