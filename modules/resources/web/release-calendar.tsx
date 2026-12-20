import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { beijingTime } from "@aihot/contracts/time";
import { buttonClass, Select } from "@aihot/web/components/ui/Controls";
import { useState } from "react";
import { Link } from "@aihot/web/lib/link";
import { releaseStats } from "./release-analysis.ts";
import { releaseReport } from "./releases.server.ts";
import { ExternalLink, NoResults, ResourcePage, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("release-calendar", "按北京时间浏览本站收录的开源项目正式版，可按仓库订阅 RSS。");
export async function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const { matches, ...filters } = await releaseReport(params);
  const counts = new Map<string, number>();
  for (const r of matches) counts.set(r.repo, (counts.get(r.repo) ?? 0) + 1);
  const ranking = [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,10);
  const pages = Math.max(1, Math.ceil(matches.length / 30));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const highlights = matches.slice(0, 10).map(r => `• ${r.day} · ${r.repo} ${r.tag} · ${r.url}`);
  return { ...filters, highlights, stats: releaseStats(matches), ranking, page, pages, count: matches.length, rows: matches.slice((page-1)*30, page*30) };
}

export default function ReleaseCalendar() {
  const { start,end,owner,owners,step,oldest,latest,highlights,stats,repos, selected, month, q, days, ranking, rows, count, page, pages } = useLoaderData<typeof loader>();
  const [search, setSearch] = useState("");
  const params = new URLSearchParams();
  for (const repo of selected) params.append("repo", repo);
  const feed = "/release-calendar/rss" + (selected.length ? "?" + params : "");
  if (month) params.set("month", month);
  if (q) params.set("q", q);
  if (days) params.set("days", days);
  for (const [key,value] of Object.entries({start,end,owner,step,order:oldest?"oldest":"",latest:latest?"1":""})) if(value) params.set(key,value);
  const pageUrl = (n: number) => "?" + new URLSearchParams([...params, ["page", String(n)]]);
  return <ResourcePage path="release-calendar">
    <Link to="/release-watch" className="chip mb-3">管理关注仓库与未读版本</Link>
    <form method="get" key={params.toString()} className="mb-3 flex flex-wrap items-center gap-2">
      <details className="w-full rounded-card border border-line p-3">
        <summary className="cursor-pointer font-semibold">选择发布仓库 · {selected.length ? "当前 " + selected.length + " 个" : "当前全部"}</summary>
        <input type="search" aria-label="查找仓库" placeholder="搜索账号或仓库名" className="my-2 h-10 w-full border border-line px-2" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="max-h-64 overflow-auto">
          {Array.from(new Set([...selected, ...repos])).map(id => <div key={id} hidden={!id.toLowerCase().includes(search.trim().toLowerCase())}>
            <label className="flex min-h-10 items-center gap-2 break-all"><input type="checkbox" name="repo" value={id} defaultChecked={selected.includes(id)} />{id}</label>
          </div>)}
        </div>
      </details>
      <label>发布月份 <input type="month" name="month" defaultValue={month} /></label>
      <input className="h-10 rounded-control border border-line px-2" type="search" aria-label="检索发布记录" name="q" defaultValue={q} maxLength={120} placeholder="仓库、项目或版本号" />
      <Select name="days" aria-label="近期发布" defaultValue={days}>
        <option value="">不限日期范围</option><option value="1">今天</option><option value="7">近 7 天</option><option value="30">近 30 天</option>
      </Select>
      <label>起始日 <input type="date" name="start" defaultValue={start}/></label>
      <label>截止日 <input type="date" name="end" defaultValue={end}/></label>
      <Select name="owner" aria-label="发布组织" defaultValue={owner}><option value="">全部组织</option>{owners.map(o=><option key={o}>{o}</option>)}</Select>
      <Select name="step" aria-label="版本变化" defaultValue={step}><option value="">全部版本变化</option>{["主版本","次版本","补丁","未分类"].map(s=><option key={s}>{s}</option>)}</Select>
      <Select name="order" aria-label="发布时间排序" defaultValue={oldest?"oldest":""}><option value="">最近优先</option><option value="oldest">最早优先</option></Select>
      <label><input name="latest" type="checkbox" value="1" defaultChecked={latest}/> 每仓库仅最新匹配版</label>
      <button className={buttonClass("primary","sm")}>查看发布记录</button>
      {selected.length > 0 && <Link to="/release-calendar">查看全部发布</Link>}
    </form>
    <a className="text-accent" href={feed}>{selected.length ? "订阅当前 " + selected.length + " 个仓库的 RSS" : "订阅全部发布 RSS"}</a>
    <p className="mb-3 text-ui-caption-lg text-ink-3">{count} 条发布记录 · 北京时间 · 每个仓库保留最近收录的 30 个正式版</p>
    {!count && <NoResults>当前范围暂无已收录的正式版。</NoResults>}
    {count > 0 && <>
      <details className="my-3 rounded-card border border-line p-3"><summary>每日发布分布</summary>{stats.daily.map(([day,n])=><p key={day}>{day} · {n} 次</p>)}</details>
      <details className="my-3 rounded-card border border-line p-3"><summary>仓库发布节奏</summary>{stats.cadence.map(c=><p key={c.repo}>{c.repo} · {c.count} 次 · {c.meanDays === null ? "样本不足两次" : "平均间隔 "+c.meanDays.toFixed(1)+" 天"}</p>)}</details>
      <details className="my-3 rounded-card border border-line p-3"><summary>生成发布简报</summary><textarea aria-label="可复制的发布简报" readOnly className="w-full" rows={5} value={["开源发布简报",count+" 次发布，涉及 "+stats.cadence.length+" 个仓库","按当前排序列出前 "+highlights.length+" 条",...highlights].join("\n")}/></details>
      <a className="text-accent" href={"/release-calendar/export?" + params} download>导出匹配记录 CSV</a>
      <details className="my-3 rounded-card border border-line p-3"><summary className="cursor-pointer">仓库发布次数排行</summary>
        <ol className="list-decimal pl-6">{ranking.map(([id,n]) => <li key={id}>{id} · {n} 次</li>)}</ol>
      </details>
    </>}
    {rows.map((r,i) => <div key={r.url}>
      {rows[i-1]?.day !== r.day && <h2 className="mt-5 font-bold">{r.day}</h2>}
      <div className="flex flex-wrap items-baseline gap-x-4 border-b border-line py-2">
        <time dateTime={r.published}>{beijingTime(r.published)}</time>
        <Link className="break-all" to={"/projects/" + encodeURIComponent(r.slug)}>{r.repo}</Link>{r.zh && <small>{r.zh}</small>}
        <ExternalLink href={r.url}>{r.tag}</ExternalLink>
        <small>{r.step}</small>
        <ExternalLink href={"https://github.com/"+r.repo+"/tree/"+encodeURIComponent(r.tag)}>该版本源码</ExternalLink>
        <ExternalLink href={"https://github.com/"+r.repo+"/archive/refs/tags/"+encodeURIComponent(r.tag)+".zip"}>下载源码 ZIP</ExternalLink>
        {r.compareUrl && <ExternalLink href={r.compareUrl}>与上次收录版本比较</ExternalLink>}
      </div>
    </div>)}
    {pages > 1 && <nav aria-label="发布记录分页" className="mt-3 flex gap-3">{page > 1 && <Link to={pageUrl(page-1)}>上一页</Link>}
      第 {page} / {pages} 页 {page < pages && <Link to={pageUrl(page+1)}>下一页</Link>}</nav>}
  </ResourcePage>;
}
