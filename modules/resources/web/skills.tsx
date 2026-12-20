import { purpose } from "./purpose.ts";
import { useLoaderData, useLocation, type MetaFunction } from "react-router";
import { useState } from "react";
import { Link } from "@aihot/web/lib/link";
import { Select } from "@aihot/web/components/ui/Controls";
import { readResource } from "./resources.server.ts";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export async function loader() {
  const { items, importedAt, source, board, newest } = await readResource("skills");
  return { items: items.filter(item => item.slug !== "aikuaixun"), importedAt, source, board, newest };
}
export const handle = resourceHandle;
export const meta: MetaFunction = ({ location }) => resourceMeta("skills", "查找 Agent Skill、MCP 服务和提示词模板。")().map((tag) =>
  location.pathname === "/skills/github" && "title" in tag && typeof tag.title === "string" ? { title: tag.title.replace("Skill 精选", "GitHub Skill 榜单") } :
  location.pathname === "/skills/github" && "tagName" in tag && tag.rel === "canonical" && typeof tag.href === "string" ? { ...tag, href: tag.href.replace(/\/skills$/, "/skills/github") } : tag,
);

const kinds: Record<string, string> = { skill: "Skill", mcp: "MCP", prompt: "提示词模板" };
const categories: Record<string, string> = {
  other: "其他", search: "搜索", create: "创作", code: "编程", data: "数据", automation: "自动化", office: "办公",
};

export default function SkillsPage() {
  const catalog = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const isGithubBoard = pathname === "/skills/github";
  const [ranking, setRanking] = useState<"top" | "growth" | "new">("top");
  const [showAll, setShowAll] = useState(isGithubBoard);
  const { board, newest } = catalog;
  const rows = ranking === "new" ? newest?.rows : ranking === "growth" ? board?.growth : board?.rows;
  const date = ranking === "new" ? newest?.date : board?.date;
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const items = catalog.items.filter((item) =>
    (!kind || item.kind === kind) && (!category || item.category === category) &&
    matchesSearch(query, [item.name, purpose(item.slug,item.zh,item.description), item.slug, item.publisher, ...item.aliases, categories[item.category], kinds[item.kind]]),
  );

  return (
    <ResourcePage path="skills" detailTitle={isGithubBoard ? "GitHub Skill 榜单" : undefined} source={catalog.source} importedAt={catalog.importedAt}>
      {catalog.source === "https://github.com/topics/agent-skills" && (
        <section className="mb-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-ui-heading font-semibold">GitHub Skill 仓库榜</h2>
            {isGithubBoard
              ? <Link to="/skills" className="text-ui-label text-accent hover:underline">返回 Skill 精选</Link>
              : <Link to="/skills/github" className="text-ui-label text-accent hover:underline">独立榜单页 →</Link>}
          </div>
          <Select aria-label="选择 Skill 榜单" value={ranking} onChange={e => { setRanking(e.target.value as typeof ranking); setShowAll(false); }}>
            <option value="top">按总星数</option><option value="growth">七天涨星</option><option value="new">近七天新建</option>
          </Select>
          {date && <p className="mt-2 text-ui-caption-lg text-ink-3">agent-skills 主题 · 采集日期 {date}</p>}
          {rows?.length ? <ol className="my-2 grid gap-x-5 sm:grid-cols-2">
            {(showAll ? rows : rows.slice(0, 5)).map((row, i) => <li key={row.id} className="flex items-center justify-between gap-2 border-b border-line">
              <div><ExternalLink href={"https://github.com/" + row.repo}>{i + 1}. {row.repo}</ExternalLink><p className="mb-2 text-ui-caption-lg text-ink-3">{purpose(row.repo,row.zh,row.description) || "该仓库已进入技能榜，具体用法请查阅项目说明。"} </p>{!purpose(row.repo,row.zh,row.description) && row.description && <small>{row.description}</small>}</div>
              <span className="shrink-0 whitespace-nowrap text-ui-caption-lg">{ranking === "growth" && "gain" in row ? "+" + row.gain : "★ " + row.stars.toLocaleString("zh-CN")}</span>
            </li>)}
          </ol> : <p className="my-3 text-ui-caption-lg text-ink-3">{!date ? "本榜等待 GitHub 首次同步。" : ranking === "growth" && !board?.hasBaseline ? "积累七天前的星数记录后显示涨幅。" : "本次没有符合条件的仓库。"}</p>}
          {rows && rows.length > 5 && <button type="button" className="text-ui-label text-accent" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? "收起榜单" : "查看全部 " + rows.length + " 个仓库"}</button>}
        </section>
      )}
      {!isGithubBoard && <>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <SearchInput aria-label="搜索 Skill" placeholder="搜索名称或用途" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Select aria-label="资源类型" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">全部类型</option>
            {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
          <Select aria-label="资源分类" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">全部分类</option>
            {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
        </div>
        <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{items.length} / {catalog.items.length} 项资源</p>
        {items.length ? (
          <ul className="grid gap-x-5 sm:grid-cols-2">
            {items.map((item) => (
              <li key={item.slug} className="flex min-w-0 items-center justify-between gap-3 border-t border-line py-3">
                <div className="min-w-0">
                  <h2 className="break-words text-ui-body-plus font-semibold text-ink">{item.name}</h2><p>{purpose(item.slug,item.zh,item.description) || item.description || "作者尚未提供用途说明。"}</p>
                  <p className="mt-1 text-ui-caption-lg text-ink-3">{item.publisher ? item.publisher + " · " : catalog.source.startsWith("https://github.com/") ? "历史收录 · " : ""}{kinds[item.kind]} · {categories[item.category]}{item.openSource && " · 开源"}</p>
                </div>
                <ExternalLink href={item.homepage}>项目主页<span className="sr-only"> · {item.name}</span></ExternalLink>
              </li>
            ))}
          </ul>
        ) : <NoResults />}
      </>}
    </ResourcePage>
  );
}
