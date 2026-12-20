import { AddPlanEvent } from "./event-plan-store.tsx";
import { downloadCalendar } from "./event-ics.ts";
import { purpose } from "./purpose.ts";
import { useEffect, useState } from "react";
import { useLoaderData, useSearchParams } from "react-router";
import { addDays, beijingDate, beijingTime } from "@aihot/contracts/time";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { Select, ToggleChip, buttonClass } from "@aihot/web/components/ui/Controls";
import { readResource } from "./resources.server.ts";
import { eventStatus, matchesSearch, type EventStatus } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("events", "按时间查询 AI 会议、峰会、发布会及投稿截止日期。");
export async function loader() {
  const [catalog, deadlines] = await Promise.all([readResource("events"), readResource("deadlines")]);
  return { catalog, deadlines: deadlines.items, initialTime: Date.now() };
}
export const headers = () => edgeTtl(300);

const statuses: Record<EventStatus, string> = { ongoing: "进行中", upcoming: "即将举办", past: "已结束" };
const order: Record<EventStatus, number> = { ongoing: 0, upcoming: 1, past: 2 };
const providers: Record<string, string> = { "https://lfaidata.foundation": "LF AI & Data", "https://gdg.community.dev": "GDG 社区" };
const kinds: Record<string, string> = { community: "社区活动", conf: "学术会议", summit: "峰会", launch: "发布会", workshop: "研讨会", oss: "开源活动", hackathon: "黑客松" };

const regions: Record<string, string> = { cn: "国内", global: "海外", online: "线上", unknown: "地区待确认" };

function relativeDate(start: string, end: string, today: string) {
  if (today === start) return start === end ? "仅今天" : "今天开幕";
  if (today === end) return "今天结束";
  const days = (day: string) => Math.abs(Date.parse(day) - Date.parse(today)) / 86400000;
  if (today < start) return `距开幕 ${days(start)} 天`;
  if (today > end) return `已结束 ${days(end)} 天`;
  return `距结束 ${days(end)} 天`;
}

export default function EventsPage() {
  const { catalog, deadlines, initialTime } = useLoaderData<typeof loader>();
  const [now, setNow] = useState(initialTime);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const next = deadlines.map(r => r.at ? Date.parse(r.at) - time : 0).filter(t => t > 0);
      timer = window.setTimeout(update, Math.min(60000 - time % 60000, ...next));
    }
    update();
    window.addEventListener("focus", update);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", update); };
  }, [deadlines]);
  const today = beijingDate(now);
  const lastDay = addDays(today, 6);
  const [params] = useSearchParams();
  const choice = (key: string, choices: object) => Object.hasOwn(choices, params.get(key) ?? "") ? params.get(key)! : "";
  const [kind, setKind] = useState(() => choice("kind", kinds));
  const [region, setRegion] = useState(() => choice("region", regions));
  const [month, setMonth] = useState(() => /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") ?? "") ? params.get("month")! : "");
  const [dueOnly, setDueOnly] = useState(params.get("due") === "1");
  const [replayOnly, setReplayOnly] = useState(params.get("replay") === "1");
  const [limit, setLimit] = useState(30);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [provider, setProvider] = useState(() => catalog.source === "organizer-calendars" ? choice("provider", { ...providers, legacy: true }) : "");
  const [status, setStatus] = useState(() => choice("status", statuses));
  const share = new URLSearchParams();
  for (const [key, value] of Object.entries({ q: query, kind, region, month, status, provider, due: dueOnly ? "1" : "", replay: replayOnly ? "1" : "" })) {
    if (value) share.set(key, value);
  }
  const byId = new Map(deadlines.map(r => [r.id, r]));
  const matching = catalog.items.map(event => {
    const paper = byId.get(event.id);
    const deadline = paper ? (paper.at ? beijingDate(paper.at) : null) : event.deadline;
    const dueSoon = !!deadline && deadline >= today && deadline <= lastDay && (!paper?.at || Date.parse(paper.at) > now);
    const place = event.provider ? event.venueRegion ?? "unknown" : event.region;
    return { ...event, paper, deadline, dueSoon, place, status: eventStatus(event.startDate, event.endDate, today) };
  }).filter(event =>
    (!provider || (event.provider ?? "legacy") === provider) && (!replayOnly || !!event.recordUrl) &&
    (!kind || event.eventType === kind) && (!region || event.place === region) && (!dueOnly || event.dueSoon) &&
    (!month || (event.startDate.slice(0, 7) <= month && event.endDate.slice(0, 7) >= month)) &&
    matchesSearch(query, [event.name, event.location, ...event.aliases])
  );
  const counts = { ongoing: 0, upcoming: 0, past: 0 };
  for (const event of matching) counts[event.status]++;
  const items = matching.filter(event => !status || event.status === status)
    .sort((a, b) => (dueOnly ? (a.deadline ?? "").localeCompare(b.deadline ?? "") || (a.paper?.at ?? "~").localeCompare(b.paper?.at ?? "~") : 0) ||
    order[a.status] - order[b.status] || (a.status === "past" ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)));
  const sections = new Map<string, { total: number; visible: typeof items }>();
  for (const [i, event] of items.entries()) {
    const date = dueOnly ? event.deadline! : event.startDate;
    const title = `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月 · ${dueOnly ? "投稿截止" : statuses[event.status]}`;
    let section = sections.get(title);
    if (!section) {
      section = { total: 0, visible: [] };
      sections.set(title, section);
    }
    section.total++;
    if (i < limit) section.visible.push(event);
  }

  return (
    <ResourcePage path="events" source={catalog.source} importedAt={catalog.importedAt}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput aria-label="搜索活动" placeholder="搜索名称或地点" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} />
        {catalog.source === "organizer-calendars" && <Select aria-label="活动来源" value={provider} onChange={e => { setProvider(e.target.value); setLimit(30); }}>
          <option value="">全部来源</option>
          {Object.entries(providers).map(([url, label]) => <option key={url} value={url}>{label}</option>)}
          <option value="legacy">历史收录</option>
        </Select>}
        <Select aria-label="活动类型" value={kind} onChange={e => { setKind(e.target.value); setLimit(30); }}>
          <option value="">全部类型</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select aria-label="活动地区" value={region} onChange={e => { setRegion(e.target.value); setLimit(30); }}>
          <option value="">全部地区</option>
          {Object.entries(regions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <label className="text-ui-label text-ink-3">举办月份 <input type="month" value={month} className="h-11 rounded-control border border-line bg-surface px-2" onChange={e => { setMonth(e.target.value); setLimit(30); }} /></label>
        <ToggleChip on={dueOnly} onToggle={() => { setDueOnly(!dueOnly); setLimit(30); }}>7 日内投稿截止</ToggleChip>
        <ToggleChip on={replayOnly} onToggle={() => { setReplayOnly(!replayOnly); setLimit(30); }}>仅看有回放</ToggleChip>
        <Select aria-label="活动状态" value={status} onChange={e => { setStatus(e.target.value); setLimit(30); }}>
          <option value="">全部状态（{matching.length}）</option>
          {(Object.keys(statuses) as EventStatus[]).map(key => <option key={key} value={key}>{statuses[key]}（{counts[key]}）</option>)}
        </Select>
        {share.size > 0 && <>
          <a href={"?" + share.toString()} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>打开可分享的筛选链接</a>
          <button type="button" className={buttonClass("secondary", "sm")} onClick={() => {
            setKind(""); setRegion(""); setMonth(""); setStatus(""); setProvider(""); setQuery(""); setDueOnly(false); setReplayOnly(false); setLimit(30);
          }}>清空筛选</button>
        </>}
      </div>
      <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{items.length} / {catalog.items.length} 场活动 · 按北京时间日期显示</p>
      {items.length > 0 && <button className={buttonClass("secondary", "sm")} onClick={() => downloadCalendar(items, "aihot-events.ics")}>导出当前结果（{items.length} 场）</button>}
      {items.length === 0 ? <NoResults /> : Array.from(sections, ([title, section]) => section.visible.length > 0 && <section key={title} className="mt-5">
        <h2 className="mb-2 text-ui-body-plus font-bold">{title}<span className="ml-2 text-ui-caption-lg font-normal text-ink-3">{section.total} 场</span></h2>
        <ol className="divide-y divide-line border-t border-line">
          {section.visible.map((event) => (
            <li key={event.id} className="grid gap-1 py-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
              <div className="num text-ui-label-lg text-ink-3">
                <time dateTime={event.startDate}>{event.startDate}</time>
                {event.startDate !== event.endDate && <> 至 <time dateTime={event.endDate}>{event.endDate}</time></>}
                <p className="text-ui-caption-lg">{relativeDate(event.startDate, event.endDate, today)}</p>
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h3 className="break-words text-ui-body-plus font-semibold text-ink">{event.name}</h3>{!/[\u3400-\u9fff]/.test(event.name) && <p>{purpose(event.name.replace(/\b20\d{2}\b/g,"").trim(),event.zh) || (kinds[event.eventType] || "活动")+"，具体议程见主办方页面。"}</p>}
                  <span className={event.status === "past" ? "text-ui-label text-ink-4" : "text-ui-label font-medium text-accent"}>{statuses[event.status]}</span>
                </div>
                <div className="mt-1 text-ui-label text-ink-3">{kinds[event.eventType] ?? event.eventType} · {event.location} · {regions[event.place] ?? "地区待确认"}{catalog.source === "organizer-calendars" && " · " + (providers[event.provider ?? ""] ?? "历史收录")}</div>
                {event.paper ? <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-ui-caption-lg text-ink-3">
                  {event.paper.at ? <span>完整论文截止 <time dateTime={event.paper.at}>{event.deadline} {beijingTime(event.paper.at)}:{event.paper.at.slice(17, 19)}（北京时间）</time></span> : <span>主办方暂未公布完整论文截止时间</span>}
                  <ExternalLink href={event.paper.url}>官方日期表</ExternalLink><span>核对于 {event.paper.checked}</span>
                </p> : event.deadline && <p className="mt-1 text-ui-caption-lg text-ink-3">投稿截止参考日期 <time dateTime={event.deadline}>{event.deadline}</time></p>}
                {event.dueSoon && <p className="text-ui-label font-semibold text-accent">{event.deadline === today ? "今天截止" : "7 日内截止"}</p>}
                <div className="flex flex-wrap gap-2">
                  <AddPlanEvent event={event} />
                  <button className={buttonClass("secondary", "sm")} onClick={() => downloadCalendar([event], "aihot-event.ics")}>导出活动日程</button>
                  {event.paper?.at && <button className={buttonClass("secondary", "sm")} onClick={() => downloadCalendar([event], "aihot-deadline.ics", event.paper!.at!)}>导出投稿截止时间</button>}
                </div>
                {(event.officialUrl || event.recordUrl) && (
                  <div className="flex flex-wrap gap-x-4">
                    {event.officialUrl && <ExternalLink href={event.officialUrl}>活动官网</ExternalLink>}
                    {event.recordUrl && <ExternalLink href={event.recordUrl}>活动回放</ExternalLink>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>)}
      {items.length > limit && <button type="button" className="mt-3 text-ui-label text-accent" onClick={() => setLimit(limit + 30)}>显示更多活动（已显示 {limit} / {items.length}）</button>}
    </ResourcePage>
  );
}
