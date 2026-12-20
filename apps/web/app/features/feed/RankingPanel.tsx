import { useState } from "react";
import { DEFAULT_RANKING_PANEL, type HomeRankings, type RankingTab } from "@aihot/contracts/site";
import { Link } from "../../lib/link";
import { formatCount } from "../../lib/format";

export function RankingPanel({ rankings, skills }: {
  rankings: HomeRankings | null;
  skills: { date: string; rows: Array<{ repo: string; stars: number; zh?:string }> } | null;
}) {
  const panel = rankings?.panel ?? DEFAULT_RANKING_PANEL;
  const [selected, select] = useState<RankingTab | null>(null);
  const tab = selected && panel.tabs.includes(selected) ? selected : panel.defaultTab;
  const isSkill = tab === "Skill 榜";
  const rows = tab === "本周关注"
    ? (rankings?.companies ?? []).map(c => ({
        name: c.name, url: "/topics/" + encodeURIComponent(c.slug), value: String(c.count),
        detail: `近七天 ${c.count} 篇，上个七天 ${c.previous} 篇`, trend: c.count > c.previous ? "↑" : c.count < c.previous ? "↓" : "→",
      }))
    : tab === "话题热度"
      ? (rankings?.tags ?? []).map(t => ({ name: t.name, url: "/all?tag=" + encodeURIComponent(t.tag), value: t.count + " 篇", trend: "", detail: "近七天精选报道" }))
      : (skills?.rows ?? []).map(s => ({ name: s.repo, url: "https://github.com/" + s.repo, value: "★ " + formatCount(s.stars), detail: s.zh || "GitHub 星数 " + s.stars, trend: "" }));
  return (
    <section aria-label={panel.title} className="card mb-4 hidden min-w-0 px-4 py-3 md:block lg:mb-6">
      <header className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-words text-ui-body-sm font-semibold">{panel.title}</h2>
        <Link to={isSkill ? "/skills" : tab === "本周关注" ? "/topics" : "/all"} className="text-ui-caption-lg text-accent hover:underline">
          {isSkill ? "查看 Skill 精选" : tab === "本周关注" ? "浏览主题" : "浏览全部动态"} →
        </Link>
      </header>
      <div role="group" aria-label="切换榜单" className="my-2 flex flex-wrap gap-1">
        {panel.tabs.map(label => <button type="button" key={label} aria-pressed={tab === label} onClick={() => select(label)}
          className="rounded-control px-2 py-1 text-ui-label text-ink-3 aria-pressed:bg-accent-soft aria-pressed:text-accent">{label}</button>)}
      </div>
      {rows.length ? <ol>
        {rows.slice(0, panel.limit).map((row, index) => <li key={row.url} className="flex min-w-0 items-center gap-2 border-t border-line-soft py-1 text-ui-label">
          <span className="num text-ink-4">{index + 1}</span>
          {isSkill ? <a className="min-w-0 flex-1 hover:text-accent" href={row.url} target="_blank" rel="noopener noreferrer"><span className="block truncate">{row.name}</span><small className="block truncate text-ink-3">{row.detail}</small></a>
            : <Link className="truncate hover:text-accent" to={row.url}>{row.name}</Link>}
          <span className="num ml-auto shrink-0 text-ink-3" title={row.detail} aria-label={row.detail}>{row.value} {row.trend}</span>
        </li>)}
      </ol> : <p role="status" className="py-3 text-ui-caption-lg text-ink-3">{isSkill ? "暂无 GitHub 榜单数据" : rankings ? "近七天没有符合条件的精选报道" : "榜单数据暂时无法加载"}</p>}
      {isSkill && skills && <p className="mt-1 text-ui-caption text-ink-4">GitHub · {skills.date}</p>}
    </section>
  );
}
