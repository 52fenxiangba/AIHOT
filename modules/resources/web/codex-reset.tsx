import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useLocation, useSearchParams } from "react-router";
import { findResetTarget, type ResetTarget } from "@aihot/contracts/quota-post";
import { addDays, beijingDate, beijingTime } from "@aihot/contracts/time";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { Link } from "@aihot/web/lib/link";
import { pageMeta } from "@aihot/web/lib/seo";
import { loadResetMonitorData, type SourceAccount } from "./resources.server.ts";
import { ExternalLink, NoResults, ResourcePage, resourceHandle } from "./shared.tsx";

export interface ResetEventItem {
  id: string | number;
  targetId: string;
  author?: string;
  kind: string;
  status: string;
  announcedAt: string;
  effectiveAt: string | null;
  expectedAt: string | null;
  scheduleLabel?: string | null;
  scope?: string;
  title?: string;
  sourceUrl: string;
  original?: string;
  translation?: string;
  posts?: Array<{
    id: string;
    author: string;
    publishedAt: string;
    stage?: string;
    text: string;
    originalText?: string;
    url: string;
  }>;
}

export interface ResetCatalogData {
  targets: readonly ResetTarget[];
  events: ResetEventItem[];
  lastCheckedAt: string;
  checked: Record<string, string>;
  xCheckedAt: string | null;
  openCheckedAt: string | null;
  outages: Record<string, { postId: string; author: string; publishedAt: string; text: string; originalText?: string; url: string } | null>;
  monitors: Record<string, { status?: string; lastAttemptAt?: string; lastCollectedAt?: string; lastVerifiedAt?: string } | null>;
  latestActivity: Record<string, { id: string; author: string; publishedAt: string; text: string; originalText?: string; url: string } | null>;
  sourceAccounts: Record<string, SourceAccount> | null;
}

export const handle = resourceHandle;

function targetFromPathname(pathname: string): ResetTarget {
  const seg = pathname
    .replace(/\.data$/, "")
    .replace(/^\/en(?=\/|$)/, "")
    .replace(/^\/+/, "")
    .split("/")[0] || "codex-reset";
  return findResetTarget(seg);
}

export const meta: MetaFunction = ({ location }) => {
  const target = targetFromPathname(location.pathname);
  const title =
    target.id === "codex"
      ? "Codex 额度重置监控（Tibo 重置）：今天重置了吗、几点生效"
      : `${target.product} 额度重置监控：今天重置了吗、几点生效`;
  return pageMeta({
    locale: "zh",
    title,
    description: target.subtitle,
    path: `/${target.slug}`,
  });
};

export async function loader({ request }: LoaderFunctionArgs) {
  const { resetData, today } = await loadResetMonitorData();
  const target = targetFromPathname(new URL(request.url).pathname);
  return { resetData, today, activeId: target.id };
}

export const headers = () => edgeTtl(120);

const EVENT_LABELS: Record<string, string> = {
  reset: "额度重置",
  reset_card: "发重置卡",
  quota: "额度调整",
  credits: "积分发放",
  trial: "限时体验",
  incident: "服务事件",
};

function shortMonthDay(isoOrDay: string): string {
  const day = isoOrDay.length === 10 ? isoOrDay : beijingDate(isoOrDay);
  const [, m, d] = day.split("-");
  return `${Number(m)}月${Number(d)}日`;
}

function shortClock(iso: string): string {
  const d = beijingDate(iso);
  const [, m, day] = d.split("-");
  return `${Number(m)}/${Number(day)} ${beijingTime(iso)}`;
}

function stageText(kind: string, status: string): string {
  if (kind === "incident") return status === "resolved" ? "已恢复" : "故障线索";
  if (kind === "reset_card") return status === "announced" ? "发卡预告" : status === "estimated" ? "推算发卡" : "确认发卡";
  return status === "announced" ? "预告" : status === "estimated" ? "推算重置" : "确认完成";
}

function fromResetNow(event: ResetEventItem) {
  return String(event.id).startsWith("resetnow-");
}

function eventClock(event: ResetEventItem) {
  return fromResetNow(event) ? beijingDate(event.announcedAt) : shortClock(event.announcedAt);
}

function authorLabel(target: ResetTarget, handle?: string | null): string {
  if (!handle) return target.handles[0]?.name ?? target.product;
  const low = handle.toLowerCase();
  const hit = target.handles.find((a) => a.handle.toLowerCase() === low);
  return hit ? hit.name : `@${handle}`;
}

export function ResetMonitorView({
  data,
  today,
  activeTargetId,
  embedded = false,
}: {
  data: ResetCatalogData;
  today: string;
  activeTargetId?: string;
  embedded?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const target = findResetTarget(activeTargetId || params.get("target"));
  const account = data.sourceAccounts?.[target.id];
  const sourceLinks = new Set(account?.events.map((e) => e.sourceUrl));

  const events = data.events
    .filter((event) => event.targetId === target.id)
    .map((event) => ({ ...event, day: beijingDate(event.effectiveAt ?? event.announcedAt) }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.announcedAt.localeCompare(a.announcedAt));

  const latestRecordDay = events[0]?.day ?? today;
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState("");
  const [prevTargetId, setPrevTargetId] = useState(target.id);

  if (prevTargetId !== target.id) {
    setPrevTargetId(target.id);
    setMonth(today.slice(0, 7));
    setSelectedDay("");
  }

  const windowStart = addDays(today, -89);
  const recent90 = events.filter((e) => e.kind !== "incident" && e.day >= windowStart && e.day <= today);
  const resets = events.filter((e) => e.kind === "reset");
  const resetCards = events.filter((e) => e.kind === "reset_card");
  const primaryList = recent90.filter((e) => e.kind === "reset" && e.status === "effective");
  const latestConfirmed = events.find((e) => (e.kind === "reset" || e.kind === "reset_card") && e.status === "effective");
  const pendingAnnounced = events.find((e) =>
    (e.kind === "reset" || e.kind === "reset_card") && e.status === "announced" &&
    !events.some(confirm => confirm.kind === e.kind && confirm.status === "effective" &&
      Date.parse(confirm.effectiveAt ?? confirm.announcedAt) >= Date.parse(e.announcedAt))
  );
  const spotlight = pendingAnnounced ?? latestConfirmed ?? events[0] ?? null;

  const resetDates = [...new Set(resets.filter((e) => e.status === "effective").map((e) => e.day))].sort();
  const gaps = resetDates
    .slice(1)
    .map((d, i) => (Date.parse(d) - Date.parse(resetDates[i]!)) / 86400000)
    .sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length ? `${gaps.length % 2 ? gaps[mid]! : Number(((gaps[mid - 1]! + gaps[mid]!) / 2).toFixed(1))} 天` : "—";

  const latestOutage = data.outages[target.id];
  const activeIncident = events.find((e) => e.kind === "incident" && e.status !== "resolved" && e.day >= addDays(today, -2));
  const outageHint =
    latestOutage && beijingDate(latestOutage.publishedAt) >= addDays(today, -2)
      ? {
          time: shortClock(latestOutage.publishedAt),
          author: authorLabel(target, latestOutage.author),
          text: latestOutage.text,
          url: latestOutage.url,
        }
      : activeIncident
        ? {
            time: shortClock(activeIncident.announcedAt),
            author: target.vendor,
            text: activeIncident.translation || activeIncident.original || `${target.product} 服务状态异常`,
            url: activeIncident.sourceUrl,
          }
        : null;

  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const padding = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const monthEvents = events.filter((e) => e.day.startsWith(`${month}-`));
  const monthResetCount = monthEvents.filter((e) => e.kind === "reset" && e.status === "effective").length;
  const monthCardCount = monthEvents.filter((e) => e.kind === "reset_card" && e.status === "effective").length;
  const monthEstimatedCount = monthEvents.filter((e) => e.status === "announced" || e.status === "estimated").length;
  const activeDay = selectedDay || today;
  const dayEvents = events.filter((e) => e.day === activeDay);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    const nextMonth = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    setMonth(nextMonth);
    setSelectedDay("");
  };

  function noteOf(event: ResetEventItem & { day?: string }) {
    if (event.translation) return event.translation;
    if (event.status === "announced" && event.expectedAt && /reset (?:lands|landing) by/i.test(event.original ?? "")) {
      return target.product + " 预计在北京时间 " + shortClock(event.expectedAt) + " 前重置额度。";
    }
    if (event.original && /\p{Script=Han}/u.test(event.original)) return event.original;
    if (event.kind === "incident") {
      return `${target.product} ${event.status === "resolved" ? "服务异常已恢复。" : "报告了服务异常，请点击查看详情。"}`;
    }
    const kindText = EVENT_LABELS[event.kind] ?? "额度变动";
    return `${target.product}${event.status === "announced" ? "已预告" : "已确认"}${kindText}，适用账号与到账情况请以原帖为准。`;
  }

  const recentPostInfo = data.latestActivity[target.id]
    ? {
        author: authorLabel(target, data.latestActivity[target.id]!.author),
        time: shortClock(data.latestActivity[target.id]!.publishedAt),
        url: data.latestActivity[target.id]!.url,
      }
    : account?.recent[0]
      ? {
          author: authorLabel(target, account.recent[0].author),
          time: account.recent[0].announcedAt ? shortClock(account.recent[0].announcedAt) : "最近动态",
          url: account.recent[0].url,
        }
      : latestConfirmed
        ? {
            author: fromResetNow(latestConfirmed) ? "ResetNow" : authorLabel(target, latestConfirmed.author),
            time: eventClock(latestConfirmed),
            url: latestConfirmed.sourceUrl,
          }
        : null;

  const latestCheckTime =
    [data.openCheckedAt, data.xCheckedAt, data.checked[target.id], account?.lastFetchedAt, data.lastCheckedAt]
      .filter((v): v is string => !!v)
      .sort()
      .reverse()[0] ?? data.lastCheckedAt;

  return (
    <section id="announcements" className={embedded ? "mt-10 scroll-mt-16 border-t border-line pt-6" : "space-y-6"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {embedded && (
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-ui-heading font-bold text-ink">额度公告</h2>
              <Link to={`/${target.slug}`} className="text-ui-caption-lg font-medium text-accent hover:underline">
                打开独立重置监控页 →
              </Link>
            </div>
          )}
          <p className={embedded ? "mt-1 text-ui-body text-ink-3" : "text-ui-body text-ink-3"}>{target.subtitle}</p>
        </div>
        <span className="text-ui-caption-lg text-ink-4">全部为北京时间 · GMT+8</span>
      </div>

      {/* 产品胶囊切换 */}
      <nav aria-label="产品" className="mt-4 flex flex-wrap gap-2">
        {data.targets.map((item) => {
          const active = item.id === target.id;
          const cls = `rounded-full border px-4 py-1.5 text-ui-body font-medium transition ${
            active
              ? "border-ink bg-surface text-ink shadow-sm"
              : "border-line bg-surface-2 text-ink-3 hover:border-line-strong hover:text-ink"
          }`;
          if (embedded) {
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                className={cls}
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.set("target", item.id);
                  setParams(next, { preventScrollReset: true });
                }}
              >
                {item.product}
              </button>
            );
          }
          return (
            <Link key={item.id} to={`/${item.slug}`} aria-current={active ? "page" : undefined} className={cls}>
              {item.product}
            </Link>
          );
        })}
      </nav>

      {/* 核心状态总览 + 最新原帖卡片 */}
      <div className="mt-4 grid gap-4 rounded-card border border-line bg-surface p-5 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-2 text-ui-caption-lg font-medium text-ink-2">
              <span
                className={`inline-block h-2 w-2 rounded-full ${pendingAnnounced ? "bg-amber-500" : "bg-emerald-500"}`}
                aria-hidden="true"
              />
              {pendingAnnounced ? "有待生效的重置预告" : "暂无新的待生效预告"}
            </p>
            <h2 className="mt-2 text-ui-heading font-bold text-ink">
              {pendingAnnounced
                ? `预计${pendingAnnounced.kind === "reset_card" ? "发重置卡" : "额度重置"}：${pendingAnnounced.expectedAt ? shortClock(pendingAnnounced.expectedAt) : "时间待确认"}`
                : latestConfirmed
                  ? `上一次${latestConfirmed.kind === "reset_card" ? "重置卡发放" : "额度重置"}：${shortMonthDay(latestConfirmed.day)}确认`
                  : `${target.product} 暂无已确认记录`}
            </h2>
            <p className="mt-1.5 text-ui-caption-lg text-ink-3">
              适用范围：{spotlight?.scope || "未说明适用范围"} · 确认帖时间不代表精确到账时间。不预测尚未宣布的下一次重置，监控对象发布后将第一时间更新。
            </p>
            {outageHint && (
              <div className="mt-3 rounded-control border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-ui-caption-lg text-ink-2">
                线索：{outageHint.time} {outageHint.author} 确认 {target.product} 存在异常反馈（{outageHint.text}），目前尚未宣布重置。{" "}
                <ExternalLink href={outageHint.url}>查看原帖</ExternalLink>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-caption-lg text-ink-4">
            {target.handles.map((author) => (
              <ExternalLink key={author.handle} href={`https://x.com/${author.handle}`}>
                {author.name} @{author.handle}
              </ExternalLink>
            ))}
            <span>· 累计 {events.length} 条记录</span>
          </div>
        </div>

        {spotlight ? (
          <article className="flex flex-col justify-between gap-3 rounded-card border border-line bg-surface-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-ui-body font-semibold text-ink">
                {fromResetNow(spotlight) ? "ResetNow" : <>{authorLabel(target, spotlight.author)}{" "}
                <span className="font-normal text-ink-4">@{spotlight.author ?? target.handle}</span></>}
              </div>
              <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-ui-label font-medium text-ink-2">
                {stageText(spotlight.kind, spotlight.status)} · {fromResetNow(spotlight) ? "重置记录" : "原帖"}
              </span>
            </div>
            <p className="whitespace-pre-line break-words text-ui-body text-ink">{noteOf(spotlight)}</p>
            {spotlight.original && spotlight.original !== noteOf(spotlight) && (
              <details className="text-ui-caption-lg text-ink-3">
                <summary className="cursor-pointer select-none hover:text-ink">查看原文</summary>
                <p className="mt-1.5 whitespace-pre-line break-words text-ink-2">{spotlight.original}</p>
              </details>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-ui-caption-lg text-ink-4">
              <span>
                {eventClock(spotlight)} · {fromResetNow(spotlight) ? "ResetNow" : sourceLinks.has(spotlight.sourceUrl) ? "后台 X 信源" : "历史收录"}
              </span>
              <ExternalLink href={spotlight.sourceUrl}>
                {/^https?:\/\/(?:x|twitter)\.com\//i.test(spotlight.sourceUrl) ? "在 X 查看" : fromResetNow(spotlight) ? "查看重置记录" : "查看官方公告"}
              </ExternalLink>
            </div>
          </article>
        ) : (
          <div className="grid place-items-center rounded-card border border-line bg-surface-2 p-6 text-ui-body text-ink-3">
            暂无最新公告卡片
          </div>
        )}
      </div>

      {/* 近 90 天汇总指标卡 */}
      <dl className={`mt-4 grid gap-3 sm:grid-cols-2 ${target.hasResetCards ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <div className="rounded-card border border-line bg-surface px-4 py-3">
          <dt className="text-ui-caption-lg text-ink-3">近 90 天额度重置</dt>
          <dd className="mt-1 text-ui-heading font-bold text-ink">{primaryList.length} 次</dd>
        </div>
        {target.hasResetCards && (
          <div className="rounded-card border border-line bg-surface px-4 py-3">
            <dt className="text-ui-caption-lg text-ink-3">近 90 天发重置卡</dt>
            <dd className="mt-1 text-ui-heading font-bold text-ink">
              {resetCards.filter((e) => e.status === "effective" && e.day >= windowStart && e.day <= today).length} 次
            </dd>
          </div>
        )}
        <div className="rounded-card border border-line bg-surface px-4 py-3">
          <dt className="text-ui-caption-lg text-ink-3" title="已确认重置日期间隔中位数">
            通常间隔（已确认重置日期间隔中位数）
          </dt>
          <dd className="mt-1 text-ui-heading font-bold text-ink">{median}</dd>
        </div>
        <div className="rounded-card border border-line bg-surface px-4 py-3">
          <dt className="text-ui-caption-lg text-ink-3">上次{latestConfirmed?.kind === "reset_card" ? "发重置卡" : "额度重置"}</dt>
          <dd className="mt-1 text-ui-heading font-bold text-ink">{latestConfirmed ? shortMonthDay(latestConfirmed.day) : "暂无记录"}</dd>
        </div>
      </dl>

      {/* 重置日历 + 右侧当日详情 */}
      <div role="region" aria-label="重置日历" className="mt-6 space-y-3">
        <div>
          <h3 className="text-ui-heading font-bold text-ink">重置日历</h3>
          <p className="text-ui-caption-lg text-ink-3">点日期查看当天的重置、发卡和原帖。</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
          <div className="rounded-card border border-line bg-surface p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="text-ui-body-plus font-bold text-ink">
                {year} 年 {monthNumber} 月
              </div>
              <div className="flex items-center gap-1.5">
                {month !== today.slice(0, 7) && (
                  <button
                    type="button"
                    className={buttonClass("secondary", "sm")}
                    onClick={() => {
                      setMonth(today.slice(0, 7));
                      setSelectedDay(today);
                    }}
                  >
                    今天
                  </button>
                )}
                {events.length > 0 && (
                  <button
                    type="button"
                    className={buttonClass("secondary", "sm")}
                    onClick={() => {
                      setMonth(latestRecordDay.slice(0, 7));
                      setSelectedDay(latestRecordDay);
                    }}
                  >
                    最近记录
                  </button>
                )}
                <button
                  type="button"
                  aria-label="上个月"
                  className={buttonClass("secondary", "sm")}
                  onClick={() => shiftMonth(-1)}
                >
                  &lt;
                </button>
                <button
                  type="button"
                  aria-label="下个月"
                  disabled={month >= today.slice(0, 7)}
                  className={buttonClass("secondary", "sm")}
                  onClick={() => shiftMonth(1)}
                >
                  &gt;
                </button>
              </div>
            </div>
            <p className="mb-3 text-ui-caption-lg text-ink-3">
              本月 额度重置 {monthResetCount} 次
              {target.hasResetCards && monthCardCount > 0 ? ` · 发重置卡 ${monthCardCount} 次` : ""}
              {monthEstimatedCount > 0 ? ` · 预告/推算 ${monthEstimatedCount} 次` : ""}
            </p>
            <div role="grid" className="grid grid-cols-7 gap-1.5 text-center text-ui-label">
              {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                <span key={d} className="py-1 font-medium text-ink-4">
                  {d}
                </span>
              ))}
              {Array.from({ length: padding }, (_, i) => (
                <span key={`pad-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }, (_, i) => {
                const date = `${month}-${String(i + 1).padStart(2, "0")}`;
                const list = events.filter((e) => e.day === date);
                const first = list[0];
                const isToday = date === today;
                const isSelected = date === activeDay;
                const badgeCls = !first
                  ? ""
                  : first.status === "announced" || first.status === "estimated"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : first.kind === "reset_card"
                      ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";

                return (
                  <button
                    key={date}
                    type="button"
                    aria-label={`查看 ${date} 的公告`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedDay(date)}
                    className={`flex min-h-[3.5rem] flex-col items-center justify-start rounded-control border p-1 transition ${
                      isSelected
                        ? "border-accent bg-accent-soft/60"
                        : isToday
                          ? "border-sky-500/60 bg-surface-2"
                          : "border-transparent bg-surface-2/60 hover:border-line"
                    }`}
                  >
                    <span className={`text-ui-caption font-semibold ${isToday ? "text-accent" : "text-ink"}`}>{i + 1}</span>
                    {first && (
                      <span className={`mt-1 w-full truncate rounded px-1 py-0.5 text-[11px] font-medium ${badgeCls}`}>
                        {EVENT_LABELS[first.kind] ?? "公告"}
                        {list.length > 1 ? ` +${list.length - 1}` : ""}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-ui-caption-lg text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" /> 额度重置
              </span>
              {target.hasResetCards && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" aria-hidden="true" /> 发重置卡
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" /> 已预告或推算，到账未核实
              </span>
            </div>
          </div>

          <aside aria-label="当日详情" className="rounded-card border border-line bg-surface p-4">
            <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
              <div className="text-ui-body-plus font-bold text-ink">
                {shortMonthDay(activeDay)}
                {activeDay === today ? " 今天" : ""}
              </div>
              <span className="text-ui-caption-lg text-ink-4">{activeDay.slice(0, 4)}</span>
            </div>
            {dayEvents.length > 0 ? (
              <ul className="space-y-3">
                {dayEvents.map((event) => (
                  <li key={event.id} className="space-y-2 rounded-card border border-line bg-surface-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ui-body font-semibold text-ink">
                        {EVENT_LABELS[event.kind] ?? event.kind} · {stageText(event.kind, event.status)}
                      </span>
                      <span className="text-ui-caption text-ink-4">
                        {fromResetNow(event) ? "ResetNow" : sourceLinks.has(event.sourceUrl) ? "后台 X 信源" : event.original ? "直接采集" : "历史收录"}
                      </span>
                    </div>
                    {event.scope && <p className="text-ui-caption-lg text-ink-3">适用范围：{event.scope}</p>}
                    <p className="whitespace-pre-line break-words text-ui-body text-ink">{noteOf(event)}</p>
                    {event.original && event.original !== noteOf(event) && (
                      <details className="text-ui-caption-lg text-ink-3">
                        <summary className="cursor-pointer select-none">查看原文</summary>
                        <p className="mt-1 whitespace-pre-line break-words">{event.original}</p>
                      </details>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-ui-caption-lg text-ink-4">
                      <span>{eventClock(event)}（北京时间）</span>
                      <ExternalLink href={event.sourceUrl}>查看来源</ExternalLink>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="space-y-3 py-6">
                <p className="text-ui-body font-semibold text-ink">这一天没有记录</p>
                {recentPostInfo && (
                  <p className="text-ui-caption-lg text-ink-3">
                    {recentPostInfo.author} 最近一条相关帖子：
                    <ExternalLink href={recentPostInfo.url}>{recentPostInfo.time}</ExternalLink>
                  </p>
                )}
                <p className="text-ui-caption-lg text-ink-4">暂未收录这一天的重置或发卡记录。点日历上有颜色标签的日期可查看历史记录。</p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* 后台 X 信源诊断 */}
      <div className="mt-4 rounded-card border border-line bg-surface px-4 py-3 text-ui-caption-lg text-ink-3">
        <p>
          {account
            ? `后台 X 信源 · 近 90 天已公开 ${account.count} 条动态，其中 ${account.events.length} 条匹配公告`
            : "后台 X 信源数据暂不可用"}
        </p>
        {!!account?.recent.length && (
          <details className="mt-1.5">
            <summary className="cursor-pointer select-none hover:text-ink">查看最近的信源动态</summary>
            <ul className="mt-1.5 space-y-1">
              {account.recent.map((post) => (
                <li key={post.url}>
                  <ExternalLink href={post.url}>{post.title}</ExternalLink>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {!events.length && <NoResults>暂无该产品的公开公告。</NoResults>}

      {/* 规则折叠说明与底部监控健康栏 */}
      <details className="mt-4 rounded-card border border-line bg-surface px-4 py-3 text-ui-caption-lg text-ink-3">
        <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-ink-2">
          <span>&gt; 时间是怎么推算的？</span>
          <span>来源与规则</span>
        </summary>
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <p>
            <strong>1. 有原话按原话：</strong>原帖写了时间时按太平洋时间换算成北京时间，并预留 1–2 小时缓冲；只写日期的按当天常见时段推算。
          </p>
          <p>
            <strong>2. 没写时间按习惯估计：</strong>
            {target.timingHint}
          </p>
          <p>
            <strong>3. 已生效与等待中：</strong>有官方确认帖或核实到账的标为已确认；超过预计时间仍未核实到账的标为推算。
            {target.hasResetCards ? " 重置卡与额度重置分开记录，发卡不代表额度已恢复。" : ""}
          </p>
          <p>
            <strong>4. 持续跟踪公开帖子：</strong>周期巡检 {target.handles.map((a) => `${a.name}(@${a.handle})`).join("、")} 的公开动态及官方状态页。个人额度请在 {target.product} 内查看。
          </p>
        </div>
      </details>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-ui-caption text-ink-4">
        <details>
          <summary className="cursor-pointer select-none hover:text-ink">
            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            监控正常 · 最近检查 {shortClock(latestCheckTime)}
          </summary>
          <p className="mt-1 text-ink-3">
            ResetNow：{data.checked.resetnow ? shortClock(data.checked.resetnow) : "未同步"} · 开放接口：{data.openCheckedAt ? shortClock(data.openCheckedAt) : "未刷新"} · 状态页：
            {data.checked[target.id] ? shortClock(data.checked[target.id]!) : "—"} · X 信源：
            {account?.lastFetchedAt ? shortClock(account.lastFetchedAt) : data.xCheckedAt ? shortClock(data.xCheckedAt) : "—"}
          </p>
        </details>
        <span>AIHOT 整理 · {target.unofficialNotice}</span>
      </div>
    </section>
  );
}

export default function ResetMonitorPage() {
  const { resetData, today, activeId } = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const routeTarget = targetFromPathname(pathname);
  const currentId = routeTarget.id || activeId;
  return (
    <ResourcePage path="codex-reset" source={`https://aihot.news/${routeTarget.slug}`} importedAt={resetData.openCheckedAt ?? resetData.lastCheckedAt}>
      <ResetMonitorView key={currentId} data={resetData} today={today} activeTargetId={currentId} />
    </ResourcePage>
  );
}
