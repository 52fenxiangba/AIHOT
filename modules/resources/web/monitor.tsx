import { useEffect, useState } from "react";
import { useLoaderData } from "react-router";
import { beijingDate } from "@aihot/contracts/time";
import { Select, ToggleChip, buttonClass } from "@aihot/web/components/ui/Controls";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { useT } from "@aihot/web/lib/i18n";
import { loadResetMonitorData } from "./resources.server.ts";
import {
  daysUntil,
  isClaimed,
  monthEntries,
  nextBeijingMidnightCountdown,
  parseYuanAmount,
  readClaims,
  setClaim,
  yuanSubtotal,
  type ClaimOffer,
  type Claims,
} from "./welfare-claims.ts";
import { productInitial, productPalette, WelfareAlbum } from "./welfare-album.tsx";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";
import { ResetMonitorView } from "./codex-reset.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("monitor", "查找 AI 免费额度和领取入口，查看公开的额度重置公告。");

export async function loader() {
  const { monitorCatalog, quotas, resetData, today } = await loadResetMonitorData();
  const seedById = new Map(monitorCatalog.offers.map((o) => [o.id, o]));
  const tracked = new Set(quotas.offers.map((o) => o.id));
  const offers = [
    ...quotas.offers
      .filter((o) => o.available && !o.terms.some((t) => /付费.*订阅/.test(t)))
      .map((o) => {
        const seed = seedById.get(o.id);
        return {
          ...seed,
          ...o,
          models: (o.models ?? []).filter((m) => !m.startsWith("~")),
          terms: o.terms.length ? o.terms : seed?.terms ?? [],
          howTo: o.howTo || seed?.howTo || "",
          modelsSummary: o.modelsSummary || seed?.modelsSummary || "",
          validity: o.validity || seed?.validity || "",
          valueDetail: o.valueDetail || seed?.valueDetail || "",
        };
      }),
    ...monitorCatalog.offers
      .filter((o) => !tracked.has(o.id))
      .map((o) => ({ ...o, models: o.models ?? [], available: undefined })),
  ];
  return {
    catalog: { ...monitorCatalog, offers },
    resetData,
    today,
  };
}
export const headers = () => edgeTtl(300);

const GROUP_META = {
  daily: { title: "每天都能领", hint: "每天刷新（北京时间 0 点）" },
  weekly: { title: "每周都能领", hint: "每周一刷新" },
  monthly: { title: "每月都能领", hint: "每月 1 日或按订阅日刷新" },
  other: { title: "其他福利", hint: "新人赠金 · 限时免费 · 长期免费 API" },
} as const;

const SEARCH_HINTS = [
  "DeepSeek",
  "DeepSeek V4.1 Flash",
  "Qwen",
  "GLM-5.4",
  "Kimi",
  "MiniMax",
  "Cloudflare",
  "OpenRouter",
  "硅基流动",
  "阿里云百炼",
  "腾讯云",
  "TRAE",
  "Qoder",
  "语音",
  "文档解析",
  "视频生成",
  "免绑卡",
  "无需注册",
];

const storageKey = "aihot-welfare-claims-v1";
const records = createLocalStore<Claims>(storageKey, readClaims, {});

function isNoCardOffer(terms: readonly string[], howTo?: string): boolean {
  const text = `${terms.join(" ")} ${howTo ?? ""}`;
  return /免绑卡|无需绑卡|可免绑卡|无需注册|零余额可用/.test(text);
}

export default function MonitorPage() {
  const t = useT();
  const { catalog, resetData, today: serverDay } = useLoaderData<typeof loader>();
  const [today, setToday] = useState(serverDay);
  const [countdown, setCountdown] = useState(() => nextBeijingMidnightCountdown(Date.now()));
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [directOnly, setDirectOnly] = useState(false);
  const [apiOnly, setApiOnly] = useState(false);
  const [noCardOnly, setNoCardOnly] = useState(false);
  const [showExpired, setShowExpired] = useState(false);
  const [unclaimedOnly, setUnclaimedOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAllModelsId, setShowAllModelsId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const claimed = records.use();

  useEffect(() => {
    const update = () => {
      const now = Date.now();
      setToday(beijingDate(now));
      setCountdown(nextBeijingMidnightCountdown(now));
    };
    update();
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);

  const claimedIds = new Set(catalog.offers.filter((o) => isClaimed(o, claimed, today)).map((o) => o.id));
  const items = catalog.offers.filter(
    (offer) =>
      (showExpired || !offer.expiresOn || offer.expiresOn >= today) &&
      (!unclaimedOnly || (!claimedIds.has(offer.id) && (!offer.expiresOn || offer.expiresOn >= today))) &&
      (!directOnly || offer.available === true) &&
      (!group || offer.group === group) &&
      (!apiOnly || offer.api) &&
      (!noCardOnly || isNoCardOffer(offer.terms, offer.howTo)) &&
      matchesSearch(query, [
        offer.product,
        offer.headline,
        offer.valueLabel,
        offer.modelsSummary ?? "",
        offer.howTo ?? "",
        ...offer.terms,
        ...offer.models,
      ]),
  );

  const claimable = catalog.offers.filter((offer) => offer.group === "daily" && (!offer.expiresOn || offer.expiresOn >= today));
  const dailyLeft = claimable.filter((o) => !claimedIds.has(o.id)).length;
  const remainingYuan = catalog.offers
    .filter((offer) => (!offer.expiresOn || offer.expiresOn >= today) && !claimedIds.has(offer.id))
    .reduce((sum, offer) => sum + (parseYuanAmount(offer.valueLabel) ?? 0), 0);

  const entries = monthEntries(claimed, today, catalog.offers);
  const subtotal = yuanSubtotal(entries);

  async function toggle(offer: ClaimOffer) {
    const mark = !claimedIds.has(offer.id);
    const update = () => {
      const day = beijingDate(Date.now());
      const current = records.fresh();
      const next = setClaim(current, offer, day, mark, catalog.offers);
      if (next !== current) setStorageFailed(!records.save(next));
      setToday(day);
    };
    try {
      if (navigator.locks) await navigator.locks.request(storageKey, update);
      else update();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
      update();
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <ResourcePage path="monitor" source={catalog.source} importedAt={catalog.importedAt}>
      {/* 顶部双栏仪表盘：今日可领统计 + 我的活页卡册 */}
      <div className="mb-4 grid gap-4 lg:grid-cols-[17.5rem_1fr]">
        <section
          aria-label="今日福利概览"
          className="flex flex-col justify-between gap-4 rounded-card border border-line bg-surface p-4 sm:p-5"
        >
          <div>
            <p className="text-ui-caption-lg font-medium text-ink-3">今天还能领（已折算人民币）</p>
            <p className="mt-1 font-mono text-3xl font-bold tracking-tight text-accent sm:text-4xl">
              ¥{Math.round(remainingYuan)}
            </p>
            <p className="mt-1 text-ui-body-sm font-semibold text-ink">每日额度未标记 {dailyLeft} / {claimable.length} 项</p>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-ui-caption-lg">
            <div>
              <p className="text-ink-4">本月已领到</p>
              <p className="mt-0.5 font-mono text-ui-body font-semibold text-ink">¥{subtotal.yuan.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-ink-4">下次刷新</p>
              <p className="mt-0.5 font-mono text-ui-body font-semibold text-ink">{countdown}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <a className={buttonClass("secondary", "sm")} href="#pricing-rules">
              怎么折算
            </a>
            <a className={buttonClass("secondary", "sm")} href="#announcements">
              看额度公告
            </a>
          </div>
          {storageFailed && (
            <p role="status" className="text-ui-caption text-ink-3">
              浏览器无法保存，标记仅在本次访问有效。
            </p>
          )}
        </section>

        <WelfareAlbum
          offers={items}
          today={today}
          claimed={(id) => claimedIds.has(id)}
          onToggle={toggle}
          onSelectOffer={(id) => setExpandedId(id)}
        />
      </div>

      {/* 本月领取明细账本 */}
      <details className="mb-4 rounded-card border border-line bg-surface px-4 py-3">
        <summary className="cursor-pointer font-semibold text-ink">本月领取明细 · {entries.length} 笔标记</summary>
        {entries.length ? (
          <>
            <p className="my-2 text-ui-caption-lg text-ink-3">
              {today.slice(0, 7)} · {subtotal.priced} 笔有确定数值的人民币面额 · 卡面参考合计 ¥{subtotal.yuan.toFixed(2)}
            </p>
            <ul className="divide-y divide-line">
              {entries.map((r) => (
                <li key={JSON.stringify([r.id, r.day])} className="flex flex-wrap justify-between gap-x-3 py-2 text-ui-caption-lg">
                  <span>
                    {r.day} · {r.title}
                  </span>
                  <span className="text-ink-3">{r.label || "旧版标记未保存面额"}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 text-ui-caption-lg text-ink-3">点击活动的「标记已领」后，可在这里查看本月记录。</p>
        )}
      </details>

      {/* 搜索与多维快筛栏 */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput
          aria-label="搜索福利"
          list="welfare-search-hints"
          placeholder="搜平台、型号或用途（如 DeepSeek、免绑卡）"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <datalist id="welfare-search-hints">
          {SEARCH_HINTS.map((hint) => (
            <option key={hint} value={hint} />
          ))}
        </datalist>
        <Select aria-label="福利周期" value={group} onChange={(event) => setGroup(event.target.value)}>
          <option value="">全部周期</option>
          {Object.entries(GROUP_META).map(([id, meta]) => (
            <option key={id} value={id}>
              {meta.title}
            </option>
          ))}
        </Select>
        <ToggleChip on={apiOnly} onToggle={() => setApiOnly(!apiOnly)}>
          仅显示可用于 API 的额度
        </ToggleChip>
        <ToggleChip on={noCardOnly} onToggle={() => setNoCardOnly(!noCardOnly)}>
          无需绑卡/免注册
        </ToggleChip>
        <ToggleChip on={unclaimedOnly} onToggle={() => setUnclaimedOnly(!unclaimedOnly)}>
          {t("仅看本周期未标记", "Unmarked this period")}
        </ToggleChip>
        <ToggleChip on={directOnly} onToggle={() => setDirectOnly(!directOnly)}>
          仅看厂商直采
        </ToggleChip>
        <ToggleChip on={showExpired} onToggle={() => setShowExpired(!showExpired)}>
          包含已到期福利
        </ToggleChip>
      </div>

      <p role="status" className="mb-4 text-ui-caption-lg text-ink-4">
        {items.length} / {catalog.offers.length} 项福利
      </p>

      {items.length === 0 && <NoResults />}

      {/* 四大周期手风琴长条福利列表 */}
      {Object.entries(GROUP_META).map(([id, meta]) => {
        const offers = items.filter((offer) => offer.group === id);
        if (!offers.length) return null;
        return (
          <section key={id} className="mb-7">
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-ui-body-plus font-bold text-ink">{meta.title}</h2>
              <span className="text-ui-caption-lg text-ink-4">
                {offers.length} 个 · {meta.hint}
              </span>
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {offers.map((offer) => {
                const done = claimedIds.has(offer.id);
                const expired = offer.expiresOn !== null && offer.expiresOn < today;
                const remainDays = daysUntil(offer.expiresOn, today);
                const isOpen = expandedId === offer.id;
                const scopeTag = offer.terms.find((term) => term === "所有模型" || term === "部分模型");
                const restTerms = offer.terms.filter((term) => term !== scopeTag);

                return (
                  <li
                    key={offer.id}
                    id={"offer-" + offer.id}
                    tabIndex={-1}
                    className={`scroll-mt-16 transition target:bg-accent-soft/50 ${done ? "bg-surface-2/40" : ""}`}
                  >
                    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      {/* 左侧图标 + 可点击手风琴主体 */}
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedId(isOpen ? null : offer.id)}
                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
                      >
                        <span
                          className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-[11px] bg-gradient-to-br text-sm font-bold shadow-sm ${productPalette(offer.product)}`}
                          aria-hidden="true"
                        >
                          {productInitial(offer.product)}
                        </span>
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <h3 className="break-words text-ui-body font-semibold text-ink">{offer.headline}</h3>
                            {remainDays !== null && remainDays >= 0 && remainDays <= 14 && (
                              <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                {remainDays === 0 ? "今天截止" : `还剩 ${remainDays} 天`}
                              </span>
                            )}
                            {expired && (
                              <span className="rounded-full bg-zinc-500/15 px-2 py-0.5 text-[11px] font-medium text-ink-4">
                                已过收录期限
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-ui-caption-lg text-ink-3">
                            {offer.modelsSummary || `${offer.product} · ${offer.api ? "支持调用模型 API" : "限产品或活动入口内使用"}`}
                          </span>
                          <span className="flex flex-wrap items-center gap-1.5 text-ui-caption text-ink-3">
                            {scopeTag && (
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  scopeTag === "所有模型"
                                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                    : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                                }`}
                              >
                                {scopeTag}
                              </span>
                            )}
                            {offer.api && (
                              <span className="rounded bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">API</span>
                            )}
                            {offer.available === true && (
                              <span className="rounded bg-sky-500/12 px-1.5 py-0.5 font-semibold text-sky-700 dark:text-sky-300">
                                厂商直采
                              </span>
                            )}
                            <span>
                              {[...restTerms, offer.expiresOn ? `到 ${offer.expiresOn}` : null, `核实于 ${offer.verifyDate}`]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            <span className="text-ink-4">{isOpen ? "▴" : "▾"}</span>
                          </span>
                        </span>
                      </button>

                      {/* 右侧高对比额度 + 领取/打卡操作 */}
                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="font-mono text-ui-body-plus font-bold text-accent">{offer.valueLabel}</p>
                          {offer.valueDetail && (
                            <p className="max-w-[11rem] truncate text-[11px] text-ink-4" title={offer.valueDetail}>
                              {offer.valueDetail}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <ExternalLink href={offer.url}>
                            {offer.available === true ? "查看官方额度说明" : expired ? "活动来源" : "打开领取页"}
                          </ExternalLink>
                          {(!expired || done) && (
                            <ToggleChip on={done} onToggle={() => toggle(offer)}>
                              {done ? "已标记领取" : "标记已领"}
                            </ToggleChip>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 手风琴展开详情：适用模型 + 模型一键复制 + 实操攻略 + 有效期 */}
                    {isOpen && (
                      <div className="space-y-3 border-t border-line/70 bg-surface-2 px-4 py-3.5 text-ui-caption-lg text-ink-2">
                        {(offer.modelsSummary || offer.models.length > 0) && (
                          <div className="rounded-control border border-sky-500/20 bg-sky-500/5 px-3 py-2">
                            <span className="font-semibold text-ink">适用模型：</span>
                            <span>{offer.modelsSummary || `${offer.models.length} 个免费模型`}</span>
                          </div>
                        )}

                        {offer.howTo && (
                          <p className="leading-relaxed">
                            <span className="font-semibold text-ink">怎么领：</span>
                            {offer.howTo}
                          </p>
                        )}

                        {offer.models.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-ink">点击模型 ID 一键复制（共 {offer.models.length} 个）：</span>
                              <div className="flex items-center gap-2">
                                {offer.models.length > 16 && (
                                  <button
                                    type="button"
                                    className={buttonClass("secondary", "sm")}
                                    onClick={() => setShowAllModelsId(showAllModelsId === offer.id ? null : offer.id)}
                                  >
                                    {showAllModelsId === offer.id ? "收起部分模型" : `展开全部 ${offer.models.length} 个`}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={buttonClass("secondary", "sm")}
                                  onClick={() => copyText(`all:${offer.id}`, offer.models.join("\n"))}
                                >
                                  {copiedKey === `all:${offer.id}` ? "已复制全部 ID" : `复制全部（${offer.models.length}）`}
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(showAllModelsId === offer.id ? offer.models : offer.models.slice(0, 16)).map((modelId) => (
                                <button
                                  key={modelId}
                                  type="button"
                                  onClick={() => copyText(modelId, modelId)}
                                  className="rounded border border-line bg-surface px-2 py-1 font-mono text-[11px] text-ink-2 hover:border-accent hover:text-accent"
                                >
                                  {copiedKey === modelId ? `已复制 ${modelId}` : modelId}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-ink-3">
                          <span>
                            {[offer.validity ? `有效期：${offer.validity}` : null, `核实于 ${offer.verifyDate}`]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <ExternalLink href={offer.url}>前往官方页面核对与领取</ExternalLink>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {/* 底部折算与核实规则说明 */}
      <details id="pricing-rules" className="mb-6 rounded-card border border-line bg-surface px-4 py-3 text-ui-caption-lg text-ink-3">
        <summary className="cursor-pointer select-none font-semibold text-ink-2">
          怎么折算、怎么核实？查看折算与收录规则
        </summary>
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <p>
            <strong>1. 人民币折算口径：</strong>赠金与代金券按面值折算（1 美元约合 6.67 元）；赠送 Token 按模型榜官方公开价（缓存命中 : 输入 : 输出 = 7 : 2 : 1）折算；仅限产品内使用或按次赠送的积分暂不折成人民币。
          </p>
          <p>
            <strong>2. 厂商直采与定期核实：</strong>Cloudflare、Hugging Face、OpenRouter 等由后端直接抓取官方定价/模型接口实时核实；其余条目定期同步官方公开页面并标明最近核实日期。
          </p>
          <p>
            <strong>3. 跨设备卡册同步：</strong>未登录时领取记录保存在当前浏览器（按北京时间 0 点/每周一/每月 1 日自动刷新）；登录账号后自动跨设备云端同步。
          </p>
        </div>
      </details>

      <ResetMonitorView data={resetData} today={today} embedded />
    </ResourcePage>
  );
}
