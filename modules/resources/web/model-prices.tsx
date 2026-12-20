import { quotePurpose } from "./purpose.ts";
import { useState } from "react";
import { useLoaderData } from "react-router";
import { beijingDate, beijingTime } from "@aihot/contracts/time";
import { Select, buttonClass } from "@aihot/web/components/ui/Controls";
import { pageMeta } from "@aihot/web/lib/seo";
import { matchesSearch, tokenEstimate, validTokenUsage, type PriceQuote } from "./catalog.ts";
import { readResource } from "./resources.server.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle } from "./shared.tsx";

export const loader = () => readResource("prices");
export const handle = resourceHandle;
export const meta = () => pageMeta({ locale: "zh", title: "模型 API 报价", description: "查询模型报价，按输入、缓存命中与输出 Token 估算费用。", path: "/leaderboard/prices" });
const providers = {
  deepseek: { label: "DeepSeek 直连", unit: "人民币", url: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/" },
  openrouter: { label: "OpenRouter 平台", unit: "美元", url: "https://openrouter.ai/models" },
} as const;
const number = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 10 });

const initialUsage = { input: "1000000", hit: "0", output: "100000" };
const usageLabels = { input: "输入总量", hit: "其中缓存命中", output: "输出总量" };
const inputClass = "mt-1 block h-10 w-full rounded-control border border-line bg-surface px-2 text-ink";
type Usage = typeof initialUsage;

function UsageFields({ usage, onChange }: { usage: Usage; onChange: (value: Usage) => void }) {
  return <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(usageLabels) as (keyof Usage)[]).map(k =>
    <label key={k} className="text-ui-caption-lg text-ink-3">
      {usageLabels[k]}<input inputMode="numeric" value={usage[k]} onChange={e => onChange({ ...usage, [k]: e.target.value })} className={inputClass} />
    </label>)}</div>;
}

function Estimate({ quote, unit }: { quote: PriceQuote; unit: string }) {
  const [usage, setUsage] = useState(initialUsage);
  const fee = tokenEstimate(quote, usage.input, usage.hit, usage.output);
  return <fieldset className="mt-2 border-t border-line py-3">
    <legend className="text-ui-label font-semibold">Token 用量</legend>
    <UsageFields usage={usage} onChange={setUsage} />
    <p aria-live="polite" className="mt-2 text-ui-body font-semibold">{fee != null ? "预估文本费用 " + number.format(fee) + " " + unit :
      "请输入非负整数；命中量不能超过输入总量，未公布缓存价的型号请将命中量填 0。"}</p>
  </fieldset>;
}

export default function ModelPrices() {
  const { sources } = useLoaderData<typeof loader>();
  const [key, setKey] = useState<keyof typeof providers>(!sources.deepseek && sources.openrouter ? "openrouter" : "deepseek");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("model");
  const [limit, setLimit] = useState(30);
  const [selected, setSelected] = useState("");
  const [compare, setCompare] = useState(false);
  const [usage, setUsage] = useState(initialUsage);
  const [budget, setBudget] = useState("");
  const provider = providers[key], snapshot = sources[key];
  const validUsage = validTokenUsage(usage.input, usage.hit, usage.output);
  const validBudget = budget === "" || (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(budget) && Number.isFinite(Number(budget)));
  const maximum = Number(budget);
  const rows = (snapshot?.items ?? []).filter(r => matchesSearch(query, [r.id, r.name, r.tier]))
    .map(quote => ({ quote, fee: compare ? tokenEstimate(quote, usage.input, usage.hit, usage.output) : null }))
    .filter(({ fee }) => !compare || budget === "" || (fee != null && fee - maximum <= maximum * Number.EPSILON));
  if (sort === "input" || sort === "output") rows.sort((a,b) => a.quote[sort] - b.quote[sort] || a.quote.id.localeCompare(b.quote.id));
  if (compare && sort === "fee") rows.sort((a,b) => (a.fee ?? Infinity) - (b.fee ?? Infinity) || a.quote.id.localeCompare(b.quote.id));
  return <ResourcePage path="leaderboard" detailTitle="模型 API 报价">
    <div className="mb-3 flex flex-wrap gap-2">
      <Select aria-label="报价来源" value={key} onChange={e => { setKey(e.target.value as keyof typeof providers); setLimit(30); setSelected(""); setBudget(""); }}>
        <option value="deepseek">DeepSeek 直连</option><option value="openrouter">OpenRouter 平台</option>
      </Select>
      <SearchInput aria-label="搜索报价型号" placeholder="搜索模型名或 API 型号" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} />
      <Select aria-label="报价排序" value={sort} onChange={e => { setSort(e.target.value); setLimit(30); }}>
        <option value="model">型号顺序</option><option value="input">输入价从低到高</option><option value="output">输出价从低到高</option>
        {compare && <option value="fee">预估总费用从低到高</option>}
      </Select>
      <button type="button" aria-pressed={compare} className={buttonClass("secondary","sm")} onClick={() => {
        setCompare(!compare); setSelected(""); setSort(compare ? "model" : "fee"); setLimit(30);
      }}>按用量比价</button>
    </div>
    <p className="text-ui-body text-ink">{provider.unit} / 百万 Token · 仅计算文本 Token 费用</p>
    <p className="text-ui-caption-lg text-ink-3">{snapshot && `核实于 ${beijingDate(snapshot.checkedAt)} ${beijingTime(snapshot.checkedAt)}（北京时间） · `}
      <ExternalLink href={provider.url}>{key === "deepseek" ? "查看官网报价及时段规则" : "查看平台报价与附加费用"}</ExternalLink></p>
    {compare && <fieldset className="my-3 rounded-card border border-line p-3">
      <legend className="px-1 text-ui-label font-semibold">所有型号的 Token 用量</legend>
      <UsageFields usage={usage} onChange={value => { setUsage(value); setLimit(30); }} />
      <label className="mt-2 block text-ui-caption-lg text-ink-3 sm:max-w-[240px]">预算上限（{provider.unit}）
        <input inputMode="decimal" placeholder="不限" value={budget} onChange={e => { setBudget(e.target.value); setLimit(30); }} className={inputClass} />
      </label>
    </fieldset>}
    {!snapshot ? <NoResults>此来源正在等待首次成功同步。</NoResults> :
      compare && !validUsage ? <NoResults>请填写非负整数，缓存命中量不能超过输入总量。</NoResults> :
      compare && !validBudget ? <NoResults>请填写非负金额，或清空预算上限。</NoResults> :
      !rows.length ? <NoResults>{compare && budget !== "" ? "没有符合筛选条件且可确认在预算内的报价。" : undefined}</NoResults> : <>
      <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{rows.length} 条报价</p>
      <ul className="divide-y divide-line border-y border-line">{rows.slice(0, limit).map(({ quote: r, fee }) => {
        const id = key + "/" + r.id + "/" + r.tier;
        return <li key={id} className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0"><h2 className="break-words font-semibold">{r.name}{r.tier && " · " + r.tier}</h2><p>{quotePurpose(r)}</p>
              <p className="break-all text-ui-caption-lg text-ink-3">{r.id}{r.context && " · 上下文 " + r.context + " Token"}</p></div>
            {compare ? <p className="text-ui-body font-semibold">{fee == null ? "缓存价未公布，无法估算" : "预估总费用 " + number.format(fee) + " " + provider.unit}</p> :
              <button type="button" aria-expanded={selected === id} className={buttonClass("secondary","sm")} onClick={() => setSelected(selected === id ? "" : id)}>估算费用</button>}
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-ui-caption-lg">
            {([["输入", r.input], ["缓存命中", r.cached], ["输出", r.output]] as const).map(([label, value]) =>
              <div key={label}><dt className="text-ink-4">{label}</dt><dd className="font-semibold tabular-nums">{value == null ? "未公布" : number.format(value)}</dd></div>)}
          </dl>
          {selected === id && <Estimate quote={r} unit={provider.unit} />}
        </li>;
      })}</ul>
      {rows.length > limit && <button type="button" className={buttonClass("secondary","sm") + " mt-3"} onClick={() => setLimit(limit + 30)}>再看 30 条</button>}
    </>}
  </ResourcePage>;
}
