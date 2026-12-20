import { useState } from "react";
import { Form, useLocation } from "react-router";
import type { ReportIndexEntry } from "@aihot/contracts/reports";
import type { compareIssues } from "./issue-comparison";
import { Link } from "../../lib/link";
import { useLocale, useT } from "../../lib/i18n";

type Comparison = { dates: string[]; events: ReturnType<typeof compareIssues> };
export function IssueComparison({ index, comparison, failed }: { index: ReportIndexEntry[]; comparison: Comparison | null; failed: boolean }) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const t = useT();
  const locale = useLocale();
  const [group, setGroup] = useState("");
  const [source, setSource] = useState("");
  const [query, setQuery] = useState("");
  const [official, setOfficial] = useState(false);
  if (index.length < 2) return null;
  const first = params.get("from") ?? index[1].key;
  const second = params.get("to") ?? index[0].key;
  const sources = [...new Set(comparison?.events.flatMap(e => [...e.earlier, ...e.later].map(c => c.sourceName)).filter(Boolean))].sort();
  const labels = { new: t("仅后一期", "Later issue only"), both: t("两期共有", "Both issues"), previous: t("仅前一期", "Earlier issue only") };
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = comparison?.events.filter(e => (!group || group === e.group) && [...e.later, ...e.earlier].some(c =>
    (!source || c.sourceName === source) && (!official || c.firstParty) && terms.every(term => [c.title, c.summary, c.sourceName].join(" ").toLowerCase().includes(term))
  )) ?? [];
  const labelFor = (kind: string) => labels[kind as keyof typeof labels];
  const field = "max-w-full rounded-control border border-line bg-surface px-2 py-2";
  function download() {
    if (!comparison) return;
    const body = visible.map(e => [labelFor(e.group), ...[e.earlier,e.later].flatMap((entries,i) =>
      entries.map(c => [comparison.dates[i], c.title, c.sourceName, c.itemId ? new URL((locale === "en" ? "/en" : "") + "/items/" + c.itemId, window.location.origin).href : c.sourceUrl].join(" · ")))].join("\n"));
    const url = URL.createObjectURL(new Blob([[comparison.dates.join(" / "), ...body].join("\n\n")], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "daily-" + comparison.dates.join("_") + ".txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="my-5 space-y-4 rounded-card border border-line bg-surface p-4" aria-labelledby="compare-title">
    <h2 id="compare-title" className="text-ui-heading-sm font-semibold">{t("日报跨期对读", "Compare daily issues")}</h2>
    <Form key={search} method="get" action={pathname} className="flex flex-wrap items-end gap-3">
      {["from", "to"].map((name,i) => <label key={name} className="grid gap-1 text-ui-label">{i ? t("第二期", "Second issue") : t("第一期", "First issue")}
        <select name={name} className={field} defaultValue={i ? second : first}>{index.map(e => <option key={e.key} value={e.key}>{e.key}</option>)}</select>
      </label>)}
      <button className="rounded-control bg-accent px-4 py-2 text-white">{t("对比两期", "Compare issues")}</button>
    </Form>
    {failed && <p role="status">{t("请选两期不同的已发布日报。如果日期正确，请稍后重试。", "Choose two different published issues. If the dates are correct, try again later.")}</p>}
    {comparison && <>
      <p className="text-ui-label">{comparison.dates.join(" → ")} · {t("复制当前网址可分享这两期对读。", "Share this pair by copying its address.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t("事件范围", "Event group")} className={field} value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">{t("全部事件", "All events")}</option>{Object.entries(labels).map(([v,label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <input type="search" aria-label={t("搜索对读结果", "Search comparison")} placeholder={t("搜索标题、摘要或来源", "Search title, summary or source")} className={field} value={query} onChange={e => setQuery(e.target.value)} />
        <select className={field} aria-label={t("报道来源", "Source")} value={source} onChange={e => setSource(e.target.value)}><option value="">{t("全部来源", "All sources")}</option>{sources.map(s => <option key={s}>{s}</option>)}</select>
        <label><input type="checkbox" checked={official} onChange={e => setOfficial(e.target.checked)} /> {t("含一手报道", "Includes first-party coverage")}</label>
      </div>
      <div className="flex flex-wrap gap-4 text-ui-label"><span role="status">{t(`匹配 ${visible.length} 个事件`, `${visible.length} matching events`)}</span>
        {!!visible.length && <button type="button" className="text-accent" onClick={download}>{t("导出对读清单", "Export comparison")}</button>}
      </div>
      {visible.map(e => <article key={e.key} className="space-y-2 border-t border-line py-3">
        <h3 className="font-semibold">{(e.later[0] ?? e.earlier[0]).title}</h3>
        <span className="text-ui-caption text-ink-3">{labelFor(e.group)}</span>
        {[e.earlier,e.later].map((entries,i) => entries.length > 0 && <ul key={i}>{entries.map((c,j) => <li key={c.itemId ?? j} className="text-ui-label">
          <span className="text-ink-3">{comparison.dates[i]} · {c.sourceName} · </span>{c.itemId ? <Link className="text-accent" to={`/items/${c.itemId}`}>{c.title}</Link> : c.title}
        </li>)}</ul>)}
      </article>)}
    </>}
  </section>;
}
