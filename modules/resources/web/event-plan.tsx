import { useEffect, useState, type ReactNode } from "react";
import { useLoaderData, useRevalidator, type LoaderFunctionArgs } from "react-router";
import { addDays, beijingDate, beijingTime, beijingWeekday } from "@aihot/contracts/time";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { Link } from "@aihot/web/lib/link";
import { readResource } from "./resources.server.ts";
import { ExternalLink, ResourcePage, resourceHandle, resourceMeta } from "./shared.tsx";
import { addEvents, planStore, snapshot, type SavedEvent } from "./event-plan-store.tsx";
import { downloadCalendar } from "./event-ics.ts";
import { purpose } from "./purpose.ts";

export const handle = resourceHandle;
export const meta = resourceMeta("event-plan", "按周安排 AI 活动、核对撞期与改期、追踪投稿截止和回放。");
export async function loader({request}: LoaderFunctionArgs) {
  const [events, deadlines] = await Promise.all([readResource("events"), readResource("deadlines")]);
  const papers = new Map(deadlines.items.map(p => [p.id, p]));
  const items = events.items.map(e => {
    const paper = papers.get(e.id);
    return { ...snapshot(e), zh: purpose(e.name,e.zh), officialUrl: e.officialUrl, replay: e.recordUrl,
      deadline: paper ? paper.at : e.deadline ?? null, datesUrl: paper?.url };
  });
  return { items, now: Date.now(), shared: [...new Set(new URL(request.url).searchParams.getAll("event"))] };
}

function Panel({title,children}:{title:string;children:ReactNode}) {
  return <section className="mt-5 rounded-card border border-line bg-surface p-4">
    <h2 className="mb-3 text-ui-body-plus font-semibold">{title}</h2>{children}</section>;
}
const button = buttonClass("secondary","sm");
function dates(e: SavedEvent) { return e.startDate === e.endDate ? e.startDate : e.startDate + " 至 " + e.endDate; }

export default function EventPlan() {
  const {items, now, shared} = useLoaderData<typeof loader>();
  const refresh = useRevalidator();
  useEffect(() => {
    const update = () => { if (document.visibilityState === "visible" && refresh.state === "idle") void refresh.revalidate(); };
    const timer = window.setInterval(update, 300000);
    document.addEventListener("visibilitychange",update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange",update); };
  }, [refresh.revalidate, refresh.state]);
  const saved = planStore.use();
  const lookup = new Map(items.map(e => [e.id,e]));
  const baselines = new Map(saved.map(e => [e.id,e]));
  const live = items.filter(e => baselines.has(e.id)).sort((a,b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
  const missing = saved.filter(e => !lookup.has(e.id));
  const incoming = shared.flatMap(id => lookup.get(id) ?? []);
  const today = beijingDate(now);
  const [start,setStart] = useState("");
  const first = start || today;
  const days = Array.from({length:7},(_,i) => addDays(first,i));
  const week = days.map(day => ({day, entries: live.filter(e => e.startDate <= day && day <= e.endDate)}));
  const free = week.filter(d => !d.entries.length);
  const [gapDays,setGapDays] = useState(2);
  let openFrom = first;
  for (const e of live) {
    if (e.endDate < openFrom) continue;
    if (e.startDate > addDays(openFrom,gapDays - 1)) break;
    openFrom = addDays(e.endDate,1);
  }
  const venues = new Map<string, typeof live>();
  for (const e of live) {
    const place = e.location.trim() || "地点待确认";
    if (!venues.has(place)) venues.set(place,[]);
    venues.get(place)!.push(e);
  };
  const conflicts = live.flatMap((a,i) => live.slice(i+1).filter(b => b.startDate <= a.endDate).map(b => ({
    a,b,from:b.startDate,to:a.endDate < b.endDate ? a.endDate : b.endDate,
  })));
  const changes = live.filter(e => {
    const old = baselines.get(e.id)!;
    return e.startDate !== old.startDate || e.endDate !== old.endDate || e.location !== old.location;
  });
  const due = live.flatMap(e => {
    if (!e.deadline) return [];
    const exact = e.deadline.includes("T");
    if (exact ? !(Date.parse(e.deadline) >= now) : e.deadline < today) return [];
    const day = exact ? beijingDate(e.deadline) : e.deadline;
    return [{e, day, time:exact ? beijingTime(e.deadline) : "时间待确认"}];
  }).sort((a,b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time));
  const [message,setMessage] = useState("");
  const [sharing,setSharing] = useState(false);
  function change(id:string, fn:(e:SavedEvent)=>SavedEvent|null) {
    const next = planStore.fresh().flatMap(e => e.id === id ? fn(e) ?? [] : [e]);
    setMessage(planStore.save(next) ? "" : "浏览器仅在本次访问保存");
  }
  return <ResourcePage path="event-plan">
    <p><Link to="/events" className="text-accent">去活动日历选择活动</Link></p>
    {shared.length > 0 && <Panel title="收到的参会清单"><ul>{incoming.map(e => <li key={e.id}>{e.name} · {dates(e)}</li>)}</ul>
      {shared.length > incoming.length && <p>{shared.length-incoming.length} 场已不在当前目录中。</p>}
      {incoming.length>0 && <button className={button} onClick={() => setMessage(addEvents(incoming) ? "已合并到我的计划" : "仅在本次访问保存")}>合并到我的计划</button>}</Panel>}
    <p role="status">{message}</p>
    {!saved.length ? <p className="mt-5">计划为空。在活动日历点「加入参会计划」即可开始安排。</p> : <>
    <Panel title="我的活动"><ul className="divide-y divide-line">{saved.map(s => {
      const e=lookup.get(s.id) ?? s;
      return <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div><strong>{e.name}</strong>
        {lookup.get(s.id)?.zh && <p>{lookup.get(s.id)?.zh}</p>}
        <p>{dates(e)} · {e.location || "地点待确认"}</p></div>
        <button className={button} onClick={() => change(s.id,() => null)}>移除 {s.name}</button></li>;
    })}</ul>
    <div className="flex flex-wrap gap-2"><button className={button} onClick={() => setSharing(!sharing)}>分享我的计划</button>
    {live.length>0 && <button className={button} onClick={() => downloadCalendar(live,"aihot-plan.ics")}>导出个人日历 ICS</button>}</div>
    {sharing && <label>复制分享地址<input className="block w-full" readOnly value={window.location.origin+"/event-plan?"+new URLSearchParams(saved.map(s => ["event",s.id]))} onFocus={e=>e.target.select()}/></label>}</Panel>
    <Panel title="七日行程"><div className="flex flex-wrap items-center gap-2">
      <label>起始日期 <input type="date" value={first} onChange={e => setStart(e.target.value)}/></label>
      <button className={button} onClick={() => setStart(addDays(first,-7))}>上一周</button>
      <button className={button} onClick={() => setStart("")}>从今天起</button>
      <button className={button} onClick={() => setStart(addDays(first,7))}>下一周</button></div>
      <ul>{week.map(d => <li key={d.day} className="py-1">{d.day} {beijingWeekday(d.day)} · {d.entries.map(e=>e.name).join("、") || "无安排"}</li>)}</ul>
      <p>可安排日期（{free.length} 天）：{free.map(d=>d.day).join("、") || "本周已排满"}</p></Panel>
    <Panel title="查找连续空档"><label>所需连续天数 <select value={gapDays} onChange={e=>setGapDays(Number(e.target.value))}>
      {[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n} 天</option>)}</select></label>
      <p>从 {first} 起首个空档：{openFrom} 至 {addDays(openFrom,gapDays-1)}</p></Panel>
    <Panel title="按地点安排行程">{Array.from(venues,([place,events]) => <div key={place} className="py-2">
      <h3 className="font-semibold">{place}</h3><ul>{events.map(e => <li key={e.id}>{dates(e)} · {e.name} {e.officialUrl && <ExternalLink href={e.officialUrl}>主办方页面</ExternalLink>}</li>)}</ul>
    </div>)}</Panel>
    <Panel title="日期冲突">{conflicts.length ? <ul>{conflicts.map(({a,b,from,to})=><li key={JSON.stringify([a.id,b.id])}>{a.name} / {b.name} · {from} 至 {to}</li>)}</ul> : "已选活动没有日期重叠。"}</Panel>
    <Panel title="投稿待办">{due.length ? <ul>{due.map(({e,day,time})=><li key={e.id}>{day} {time}（北京时间） · {e.name} {e.datesUrl && <ExternalLink href={e.datesUrl}>官方日期表</ExternalLink>}</li>)}</ul> : "暂无已公布且尚未截止的投稿。"}</Panel>
    <Panel title="日期与地点变更">{changes.length ? changes.map(e => {
      const old=baselines.get(e.id)!;
      return <div key={e.id} className="py-2"><strong>{e.name}</strong><p>原安排：{dates(old)} · {old.location || "待定"}</p>
        <p>现安排：{dates(e)} · {e.location || "待定"}</p><button className={button} onClick={()=>change(e.id,s=>({...snapshot(e),watched:s.watched}))}>确认新安排</button></div>;
    }) : "当前目录中的活动暂无日期或地点变化。"}
    {missing.map(e=><p key={e.id}>{e.name} · 当前目录未收录，已保留上次安排。排期、冲突检测和日历导出仅计算当前目录中的活动。</p>)}</Panel>
    <Panel title="活动回放清单">{live.some(e=>e.replay) ? live.filter(e=>e.replay).map(e=><div key={e.id} className="flex flex-wrap items-center gap-2">
      <ExternalLink href={e.replay!}>{e.name} · 查看回放</ExternalLink>
      <label><input type="checkbox" checked={!!baselines.get(e.id)?.watched} onChange={()=>change(e.id,s=>({...s,watched:!s.watched}))}/> 已看完</label></div>) : "所选活动暂无回放链接。"}</Panel>
    </>}
  </ResourcePage>;
}
