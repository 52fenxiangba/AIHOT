import { purpose } from "./purpose.ts";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { Link } from "@aihot/web/lib/link";
import { addDays, beijingDate } from "@aihot/contracts/time";
import { readResource } from "./resources.server.ts";
import { ResourcePage, resourceHandle, resourceMeta, NoResults } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("project-insights", "查看本站收录仓库的发布账号、主要语言、许可证、共享主题与维护活动。");
const views = {
  owner: "发布账号图谱",
  language: "语言分布",
  license: "许可证盘点",
  topic: "跨仓库主题",
  activity: "维护活跃度",
};
type View = keyof typeof views;
const descriptions: Record<View,string> = {
  owner: "按 GitHub 账号归集本站收录的仓库，可查看每个账号维护的项目。",
  language: "按仓库主要语言统计项目数量，缺少语言记录的项目单独列出。",
  license: "按仓库声明的许可证统计，未取得明确标识的项目归入「未标明」。",
  topic: "列出至少两个收录仓库共同使用的 GitHub 主题，可查看关联项目。",
  activity: "按北京时间统计最后推送距今的天数。已归档的仓库单列。",
};
const href = (view: View, group?: string) => "/project-insights?" + new URLSearchParams(group === undefined ? {view} : {view,group});

export async function loader({request}: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const key = params.get("view") ?? "";
  const view: View = Object.hasOwn(views,key) ? key as View : "owner";
  const group = params.get("group");
  const catalog = await readResource("projects");
  const today = beijingDate(Date.now());
  const week = addDays(today,-6), month = addDays(today,-29), quarter = addDays(today,-89);
  const groups = new Map<string,number>();
  const rows = [];
  for (const p of catalog.items) {
    let labels: string[];
    switch (view) {
      case "owner": labels = [p.repo.split("/")[0]!.toLowerCase()]; break;
      case "language": labels = [p.language || "未标明"]; break;
      case "license": labels = [p.license && p.license !== "NOASSERTION" ? p.license : "未标明"]; break;
      case "topic": labels = [...new Set((p.topics ?? []).map(t => t.trim().toLowerCase()).filter(Boolean))]; break;
      case "activity": {
        const date = p.pushedAt && Number.isFinite(Date.parse(p.pushedAt)) ? beijingDate(p.pushedAt) : "";
        let bucket = "缺少有效推送日期";
        if (p.archived) bucket = "已归档";
        else if (date && date <= today) {
          if (date >= week) bucket = "0–6 天";
          else if (date >= month) bucket = "7–29 天";
          else if (date >= quarter) bucket = "30–89 天";
          else bucket = "90 天及以上";
        }
        labels = [bucket];
        break;
      }
    }
    for (const label of labels) groups.set(label,(groups.get(label) ?? 0) + 1);
    if (group && labels.includes(group)) rows.push({zh:purpose(p.slug,p.zh,p.description ?? ""),slug:p.slug, repo:p.repo, stars:p.stars});
  }
  const summary = [...groups].filter(([,n]) => view !== "topic" || n >= 2)
    .sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
  const matches = summary.some(([label]) => label === group) ? rows.sort((a,b) =>
    (b.stars ?? -1)-(a.stars ?? -1) || a.repo.localeCompare(b.repo)) : [];
  return {view, group, summary, matches, total:catalog.items.length, source:catalog.source, importedAt:catalog.importedAt};
}

export default function ProjectInsights() {
  const {view,group,summary,matches,total,source,importedAt} = useLoaderData<typeof loader>();
  return <ResourcePage path="project-insights" source={source} importedAt={importedAt}>
    <nav aria-label="观察维度" className="mb-4 flex flex-wrap gap-3">{(Object.keys(views) as View[]).map(id =>
      <Link key={id} to={href(id)} aria-current={view === id ? "page" : undefined}
        className={view === id ? "font-bold underline" : "text-accent"}>{views[id]}</Link>)}</nav>
    <h2 className="text-ui-heading font-bold">{views[view]}</h2>
    <p className="my-3 text-ink-3">共收录 {total} 个项目。{descriptions[view]}</p>
    {group !== null ? <>
      <Link className="text-accent" to={href(view)}>返回分组列表</Link>
      <h3 className="my-3 font-semibold">{group} · {matches.length} 个仓库</h3>
      {matches.length === 0 && <NoResults>当前快照没有匹配的分组。</NoResults>}
      <ul>{matches.map(p => <li key={p.repo} className="flex justify-between gap-3 border-b border-line py-2">
        <div><Link className="break-all text-accent" to={"/projects/" + encodeURIComponent(p.slug)}>{p.repo}</Link><p>{p.zh}</p></div>
        <span>{p.stars == null ? "星数未知" : "★ " + p.stars.toLocaleString("zh-CN")}</span></li>)}</ul>
    </> : summary.length ? <ul className="grid gap-x-6 sm:grid-cols-2">{summary.map(([label,n]) =>
      <li key={label}><Link className="flex justify-between gap-3 border-b border-line py-2 text-accent" to={href(view,label)}>
        <span className="break-all">{label}</span><span>{n} 个仓库</span></Link></li>)}</ul>
      : <NoResults>当前快照暂无符合条件的分组。</NoResults>}
  </ResourcePage>;
}
