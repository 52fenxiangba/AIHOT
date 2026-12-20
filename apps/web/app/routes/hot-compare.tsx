import { useEffect, useState } from "react";
import { useLoaderData, useSearchParams } from "react-router";
import type { HotResponse } from "@aihot/contracts/site";
import { loadOr404, cachedPage } from "../lib/api.server";
import { siteUrl, pageMeta } from "../lib/seo";
import { Link } from "../lib/link";
import { PhoneBar } from "../components/shell/PhoneBar";
import { CopyButton } from "../features/agent/CodeBlock";
import { compareHours } from "../features/hot/comparison";
import { monthDayTime } from "../lib/format";
import { navUp } from "../components/shell/nav";

export const handle = { tab: navUp("/hot").tab, name: "热点对比" };
export { pageHeaders as headers } from "../lib/api.server";
const endpoint = "/api/site/hot";
export async function loader({ request }: { request: Request }) {
  const headers = new Headers();
  const hot = await loadOr404<HotResponse>(endpoint, { signal: request.signal, responseHeaders: headers });
  return cachedPage(30, { hot, base: siteUrl() }, headers);
}
export const meta = () => pageMeta({ locale: "zh", path: "/hot/compare", title: "热点对比", description: "对读两个上榜事件的逐小时热度、共同报道来源和最近进展。" });
export const shouldRevalidate = ({currentUrl, nextUrl, defaultShouldRevalidate}: {currentUrl: URL; nextUrl: URL; defaultShouldRevalidate: boolean}) =>
  currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate;

const control = "min-h-11 max-w-full rounded-control border border-line bg-surface px-3 py-2";
const score = (value: number | null | undefined) => value == null ? "—" : String(Math.round(value * 100) / 100);

export default function HotCompare() {
  const { hot: initial, base } = useLoaderData<typeof loader>();
  const [hot, setHot] = useState(initial);
  const [failed, setFailed] = useState(false);
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    setHot(initial);
    setFailed(false);
    const controller = new AbortController();
    let busy = false;
    async function refresh() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) throw Error(String(response.status));
        const next: HotResponse = await response.json();
        if (!controller.signal.aborted) { setHot(next); setFailed(false); }
      } catch { if (!controller.signal.aborted) setFailed(true); }
      finally { busy = false; }
    }
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [initial]);
  const entries = hot.entries;
  const a = params.get("a") ?? entries[0]?.story.publicId ?? "";
  const b = params.get("b") ?? entries.find(e => e.story.publicId !== a)?.story.publicId ?? "";
  const hours = [6,12,24].find(n => String(n) === params.get("hours")) ?? 24;
  const left = entries.find(e => e.story.publicId === a);
  const right = entries.find(e => e.story.publicId === b);
  const comparison = left && right && a !== b && hot.computedAt ? compareHours(left,right,hours,hot.computedAt) : null;
  const query = (a: string,b: string,h: number) => new URLSearchParams({a,b,hours:String(h)});
  const update = (first: string, second: string, h: number) => setParams(query(first, second, h), { preventScrollReset: true });
  function download() {
    if (!comparison || !left || !right) return;
    const lines = [`甲：${left.story.title}`, `乙：${right.story.title}`, `榜单时间：${hot.computedAt}`,
      "北京时间\t甲热度\t乙热度", ...comparison.rows.map(r => [monthDayTime(r.at),score(r.a),score(r.b)].join("\t"))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], {type:"text/plain;charset=utf-8"}));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "热点逐小时对比.txt"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="mx-auto max-w-5xl space-y-5 pb-10">
    <PhoneBar title="热点对比" back={{to:"/hot",label:"热点榜"}} />
    <header><h1 data-page-title="" className="text-ui-title-4 font-bold">热点对比</h1>
      <p className="mt-2 text-ui-label text-ink-3" role="status">{failed ? "刷新失败，暂时显示上次取得的榜单。" : "页面打开时每分钟检查榜单。"} {hot.computedAt && `榜单时间 ${monthDayTime(hot.computedAt)}（北京时间）`}</p>
    </header>
    <div className="card grid gap-4 p-4 sm:grid-cols-2">
      {[a,b].map((value,i) => <label key={i} className="grid min-w-0 gap-1 text-ui-label">{i ? "事件乙" : "事件甲"}
        <select aria-label={i ? "事件乙" : "事件甲"} value={value} className={control} onChange={e => i ? update(a,e.target.value,hours) : update(e.target.value,b,hours)}>
          {!entries.some(e => e.story.publicId === value) && <option value={value}>{value ? "所选事件已离榜或不可用" : "暂无事件"}</option>}
          {entries.map(e => <option key={e.story.publicId} value={e.story.publicId} disabled={e.story.publicId === (i ? a : b)}>{e.rank}. {e.story.title}</option>)}
        </select></label>)}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <select aria-label="对比时段" className={control} value={hours} onChange={e => update(a,b,Number(e.target.value))}>
          {[6,12,24].map(h => <option key={h} value={h}>近 {h} 小时</option>)}</select>
        <button className={control} disabled={!comparison} onClick={() => update(b,a,hours)}>交换事件</button>
        {comparison && <CopyButton label="复制对比链接" text={base + "/hot/compare?" + query(a,b,hours)} />}
      </div>
    </div>
    {comparison && left && right ? <>
      <div className="grid gap-3 sm:grid-cols-2">{[left,right].map((e,i) => {
        const peak = i ? comparison.peakB : comparison.peakA;
        return <article key={e.story.publicId} className="card space-y-2 p-4">
          <p className="text-ui-caption text-ink-3">事件{i ? "乙" : "甲"} · 当前第 {e.rank} 名</p>
          <h2 className="font-bold"><Link to={"/story/"+e.story.publicId} className="text-accent">{e.story.title}</Link></h2>
          <p>当前热度 {score(e.heat)} · {e.sourceCount} 个来源</p>
          <p className="text-ui-label">时段峰值 {peak ? score(i ? peak.b : peak.a) + " · " + monthDayTime(peak.at) : "暂无观测"}</p>
          {e.latest && <p className="text-ui-label text-ink-3">最新进展 · {e.latest}</p>}
        </article>;
      })}</div>
      <section className="card space-y-2 p-4"><h2 className="font-bold">共同报道来源</h2>
        <p>{comparison.common.join("、") || "当前榜单没有记录共同报道来源。"}</p></section>
      <section className="card space-y-3 p-4"><h2 className="font-bold">逐小时热度</h2>
        <p>{comparison.paired ? `可比时点 ${comparison.paired} 个，甲领先 ${comparison.leading} 次，乙领先 ${comparison.trailing} 次，持平 ${comparison.tied} 次。` : "所选时段缺少双方同时有记录的时点。"}</p>
        <p className="text-ui-label text-ink-3">横杠表示该时点缺少观测。时间均为北京时间。</p>
        <button className={control} onClick={download}>导出逐小时明细</button>
        <table className="w-full text-left text-ui-label"><thead><tr><th>时间</th><th>甲热度</th><th>乙热度</th></tr></thead>
          <tbody>{comparison.rows.slice().reverse().map(r => <tr key={r.at} className="border-t border-line-soft"><th className="py-2 font-normal">{monthDayTime(r.at)}</th><td>{score(r.a)}</td><td>{score(r.b)}</td></tr>)}</tbody>
        </table></section>
    </> : <p role="status">需要两个不同的在榜事件才能对比。{entries.length >= 2 ? "请重新选择事件。" : "榜单更新后会自动检查。"}</p>}
  </div>;
}
