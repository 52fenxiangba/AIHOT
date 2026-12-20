import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { useState } from "react";
import { beijingDate } from "@aihot/contracts/time";
import { Select, ToggleChip } from "@aihot/web/components/ui/Controls";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { Link } from "@aihot/web/lib/link";
import { readResource } from "./resources.server.ts";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const initialView: "list" | "killer" = url.searchParams.get("view") === "killer" ? "killer" : "list";
  const epoch = await readResource("epoch");
  if (epoch.items.length && url.searchParams.get("board") !== "reference") {
    const items = epoch.items.map(({ results, ...model }) => ({ ...model, evaluations: results.length, benchmarks: new Set(results.map(r => r.benchmark)).size }));
    return { board: "epoch" as const, items, count: epoch.count, importedAt: epoch.importedAt, initialView };
  }
  const { dimensions, totals, source, importedAt } = await readResource("leaderboard");
  return { board: "reference" as const, dimensions, totals, source, importedAt, hasEpoch: epoch.items.length > 0, initialView };
};
export const handle = resourceHandle;
export const headers = () => edgeTtl(300);
export const meta = resourceMeta("leaderboard", "比较 AI 模型的能力评分、评测覆盖率与 API 价格。");

const currency = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", minimumFractionDigits: 0, maximumFractionDigits: 4 });
export const priceLabel = (value: number | null) => value == null ? "未收录" : currency.format(value);

const VENDOR_ALIASES: Array<[string, string[]]> = [
  ["阿里", ["alibaba", "qwen", "aliyun", "千问", "通义"]],
  ["千问", ["qwen", "alibaba", "阿里"]],
  ["深度求索", ["deepseek"]],
  ["智谱", ["zhipu", "glm", "z.ai"]],
  ["月之暗面", ["moonshot", "kimi"]],
  ["字节", ["bytedance", "doubao", "seed", "豆包"]],
  ["豆包", ["doubao", "bytedance", "seed", "字节"]],
  ["腾讯", ["tencent", "hunyuan", "混元"]],
  ["百度", ["baidu", "ernie", "文心"]],
  ["谷歌", ["google", "gemini", "deepmind"]],
  ["微软", ["microsoft", "azure", "phi"]],
  ["脸书", ["meta", "llama"]],
  ["小米", ["xiaomi", "mimo"]],
  ["阶跃", ["stepfun"]],
  ["商汤", ["sensetime"]],
  ["马斯克", ["xai", "grok"]],
  ["海螺", ["minimax"]],
  ["蚂蚁", ["ant", "ling", "百灵"]],
];

export function matchModelQuery(query: string, fields: string[]): boolean {
  const q = query.trim();
  if (!q) return true;
  if (matchesSearch(q, fields)) return true;
  const low = q.toLowerCase();
  const extra: string[] = [];
  for (const [zh, aliases] of VENDOR_ALIASES) {
    if (low.includes(zh) || aliases.some((a) => low.includes(a))) {
      extra.push(zh, ...aliases);
    }
  }
  if (!extra.length) return false;
  const hay = fields.join(" ").toLowerCase();
  return extra.some((term) => hay.includes(term));
}

type Reference = Extract<Awaited<ReturnType<typeof loader>>, { board: "reference" }>;
type Row = Reference["dimensions"][number]["rows"][number];
type Sort = "rank" | "recent" | "coverage" | "priceCache" | "priceInput" | "priceOutput";

export function blendPrice(row: Pick<Row, "priceCache" | "priceInput" | "priceOutput">): number | null {
  if (row.priceInput == null || row.priceOutput == null) return null;
  const p = row.priceCache != null
    ? row.priceCache * 0.6 + row.priceInput * 0.25 + row.priceOutput * 0.15
    : row.priceInput * 0.75 + row.priceOutput * 0.25;
  return Number.isFinite(p) && p > 0 ? p : null;
}

export interface ParetoPoint {
  row: Row;
  price: number;
  frontier: boolean;
}

export function computeParetoFrontier(rows: readonly Row[]): ParetoPoint[] {
  const priced = rows
    .map((row) => ({ row, price: blendPrice(row) }))
    .filter((x): x is { row: Row; price: number } => x.price !== null && Number.isFinite(x.row.score))
    .sort((a, b) => a.price - b.price || b.row.score - a.row.score);
  let bestScore = -Infinity;
  return priced.map((item) => {
    const frontier = item.row.score > bestScore;
    if (frontier) bestScore = item.row.score;
    return { ...item, frontier };
  });
}

function compare(sort: Sort, a: Row, b: Row) {
  if (sort === "rank") return a.rank - b.rank;
  if (sort === "recent") return (b.releasedOn ?? "").localeCompare(a.releasedOn ?? "") || a.rank - b.rank;
  if (sort === "coverage") return (b.coverage ?? -1) - (a.coverage ?? -1) || a.rank - b.rank;
  return (a[sort] ?? Infinity) - (b[sort] ?? Infinity) || a.rank - b.rank;
}

const prices = [["缓存", "priceCache"], ["输入", "priceInput"], ["输出", "priceOutput"]] as const;

export default function LeaderboardPage() {
  const catalog = useLoaderData<typeof loader>();
  return catalog.board === "epoch" ? <EpochBoard catalog={catalog} /> : <ReferenceBoard catalog={catalog} />;
}

function EpochBoard({ catalog }: { catalog: Extract<Awaited<ReturnType<typeof loader>>, { board: "epoch" }> }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [china, setChina] = useState(false);
  const [sort, setSort] = useState("rank");
  const hasCountry = catalog.items.some(r => r.country !== undefined);
  const items = catalog.items.filter(r => (!open || r.openWeights) && (!hasCountry || !china || r.country === "China") && matchModelQuery(query, [r.name, r.vendor, r.slug]));
  if (sort === "recent") items.sort((a, b) => b.released.localeCompare(a.released) || a.rank - b.rank);
  if (sort === "coverage") items.sort((a, b) => b.benchmarks - a.benchmarks || a.rank - b.rank);
  return <ResourcePage path="leaderboard" source="https://epoch.ai/eci" importedAt={catalog.importedAt}>
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      <h2 className="font-bold text-ink">Epoch AI 能力指数</h2>
      <Link to="/leaderboard?board=reference" className="text-ui-label text-accent hover:underline">切换到参考榜（含斩杀线）</Link>
      <ExternalLink href="https://epoch.ai/eci">官方评分方法</ExternalLink>
      <Link to="/leaderboard/prices" className="text-ui-label text-accent hover:underline">模型 API 报价与费用估算</Link>
    </div>
    <div className="mb-3 flex flex-wrap gap-2">
      <SearchInput aria-label="搜索官方模型榜" placeholder="搜索模型或厂商（支持中文如 阿里）" value={query} onChange={e => setQuery(e.target.value)} />
      <ToggleChip on={open} onToggle={() => setOpen(!open)}>仅开放权重</ToggleChip>
      {hasCountry && <ToggleChip on={china} onToggle={() => setChina(!china)}>仅中国机构</ToggleChip>}
      <Select aria-label="官方榜排序" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="rank">ECI 指数从高到低</option>
        <option value="recent">最近发布优先</option>
        <option value="coverage">覆盖评测最多优先</option>
      </Select>
    </div>
    <p role="status" className="mb-3 text-ui-caption-lg text-ink-3">{items.length} / {catalog.items.length} 个模型 · 全榜 {catalog.count} 条评测明细 · 名次按 ECI 指数计算，同分并列</p>
    {items.length ? <ol className="divide-y divide-line border-y border-line">{items.map(r => <li key={r.slug} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-3 py-3">
      <span className="text-ink-4">{r.rank}</span>
      <div><Link to={`/leaderboard/epoch/${r.slug}`} className="break-words font-semibold hover:underline">{r.name}</Link>
      <p className="text-ui-caption-lg text-ink-3">{[r.vendor, r.released, r.openWeights && "开放权重", `${r.benchmarks} 项评测 / ${r.evaluations} 条明细`].filter(Boolean).join(" · ")}</p></div>
      <span className="font-semibold tabular-nums text-accent">{r.score}</span></li>)}</ol> : <NoResults />}
  </ResourcePage>;
}

function KillerChart({ rows }: { rows: readonly Row[] }) {
  const points = computeParetoFrontier(rows);
  const [activeSlug, setActiveSlug] = useState<string | null>(() => points.findLast((p) => p.frontier)?.row.slug ?? points[0]?.row.slug ?? null);

  if (points.length < 2) {
    return <NoResults>当前筛选条件下缺少足够报价数据以绘制斩杀线。</NoResults>;
  }

  const width = 720;
  const height = 340;
  const pad = { top: 24, right: 24, bottom: 40, left: 48 };
  const logMin = Math.log10(Math.min(...points.map((p) => p.price)));
  const logMax = Math.log10(Math.max(...points.map((p) => p.price)));
  const logSpan = Math.max(0.5, logMax - logMin);
  const minScore = Math.floor(Math.min(...points.map((p) => p.row.score)) - 2);
  const maxScore = Math.ceil(Math.max(...points.map((p) => p.row.score)) + 2);
  const scoreSpan = Math.max(5, maxScore - minScore);

  const xOf = (price: number) => pad.left + ((Math.log10(price) - logMin) / logSpan) * (width - pad.left - pad.right);
  const yOf = (score: number) => height - pad.bottom - ((score - minScore) / scoreSpan) * (height - pad.top - pad.bottom);

  const frontierPts = points.filter((p) => p.frontier);
  const polyline = frontierPts.map((p) => `${xOf(p.price).toFixed(1)},${yOf(p.row.score).toFixed(1)}`).join(" ");
  const selected = points.find((p) => p.row.slug === activeSlug) ?? frontierPts[frontierPts.length - 1] ?? points[0]!;

  return (
    <section aria-label="模型性价比斩杀线图" className="space-y-4 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-ui-body-plus font-bold text-ink">性价比斩杀线（Pareto 前沿）</h2>
          <p className="text-ui-caption-lg text-ink-3">
            折算价公式：缓存命中 × 60% + 输入 × 25% + 输出 × 15%（元/百万 Token，对数横轴）。连线上的点代表同价位最强模型，下方模型在价格与分数上均被超越。
          </p>
        </div>
        <span className="text-ui-caption text-ink-4">前沿模型 {frontierPts.length} 个 · 共 {points.length} 个有报价模型</span>
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full min-w-[540px]" role="img" aria-label="模型评分与折算价格散点图">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = minScore + t * scoreSpan;
            const y = yOf(val);
            return (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.1" />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity="0.6">
                  {val.toFixed(0)}
                </text>
              </g>
            );
          })}
          {polyline && (
            <polyline fill="none" stroke="var(--accent, #176b75)" strokeWidth="2.5" points={polyline} />
          )}
          {points.map((p) => {
            const cx = xOf(p.price);
            const cy = yOf(p.row.score);
            const isSel = p.row.slug === selected.row.slug;
            return (
              <g key={p.row.slug} className="cursor-pointer" onClick={() => setActiveSlug(p.row.slug)}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 7 : p.frontier ? 5.5 : 4}
                  fill={p.frontier ? "var(--accent, #176b75)" : "currentColor"}
                  fillOpacity={p.frontier ? 0.95 : 0.35}
                  stroke={isSel ? "#ffffff" : "none"}
                  strokeWidth={isSel ? 2 : 0}
                >
                  <title>{`${p.row.name} · 评分 ${p.row.score.toFixed(1)} · 折算价 ${priceLabel(p.price)}`}</title>
                </circle>
                {(p.frontier || isSel) && (
                  <text x={cx + 7} y={cy - 6} fontSize="10.5" fontWeight={isSel ? "700" : "500"} fill="currentColor">
                    {p.row.name}
                  </text>
                )}
              </g>
            );
          })}
          <text x={width / 2} y={height - 8} textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.65">
            综合折算单价（元 / 百万 Token，越靠左越便宜）
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface-2 px-4 py-3 text-ui-body-sm">
        <div>
          <p className="font-semibold text-ink">
            {selected.row.name} <span className="font-normal text-ink-3">({selected.row.vendor})</span>
            {selected.frontier && (
              <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-ui-caption font-semibold text-accent">
                位于斩杀线前沿
              </span>
            )}
          </p>
          <p className="mt-0.5 text-ui-caption-lg text-ink-3">
            综合评分 <strong className="text-ink">{selected.row.score.toFixed(1)}</strong> · 折算单价{" "}
            <strong className="text-ink">{priceLabel(selected.price)}</strong> · 排名第 {selected.row.rank}
          </p>
        </div>
        <Link to={`/leaderboard/${selected.row.slug}`} className="text-ui-label font-medium text-accent hover:underline">
          查看模型评测明细 →
        </Link>
      </div>
    </section>
  );
}

function ReferenceBoard({ catalog }: { catalog: Reference }) {
  const [dimensionKey, setDimensionKey] = useState("overall");
  const [view, setView] = useState<"list" | "killer">(catalog.initialView);
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [cnOnly, setCnOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("rank");
  const dimension = catalog.dimensions.find(({ key }) => key === dimensionKey)!;
  const rows = dimension.rows.filter((row) =>
    (!openOnly || row.isOpen) && (!cnOnly || row.isCn) &&
    matchModelQuery(query, [row.name, row.vendor, row.slug]),
  ).sort((a, b) => compare(sort, a, b));

  return (
    <ResourcePage path="leaderboard" source={catalog.source} importedAt={catalog.importedAt}>
      <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-ui-label text-accent">
        {catalog.hasEpoch && <Link to="/leaderboard" className="hover:underline">返回 Epoch AI 官方榜</Link>}
        <Link to="/leaderboard/sources" className="hover:underline">评测来源</Link>
        <Link to="/leaderboard/rules" className="hover:underline">评分方法</Link>
        <Link to="/leaderboard/prices" className="hover:underline">模型 API 报价与费用估算</Link>
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2" aria-label="评分维度">
        <div className="flex flex-wrap gap-2">
          {catalog.dimensions.map(({ key, label }) => (
            <ToggleChip key={key} on={key === dimensionKey} onToggle={() => setDimensionKey(key)}>{label}</ToggleChip>
          ))}
        </div>
        <div className="flex gap-1.5 rounded-full border border-line bg-surface p-0.5 text-ui-caption-lg">
          <button
            type="button"
            onClick={() => setView("list")}
            className={`rounded-full px-3 py-1 transition ${view === "list" ? "bg-accent font-semibold text-accent-contrast" : "text-ink-3 hover:text-ink"}`}
          >
            列表排行
          </button>
          <button
            type="button"
            onClick={() => setView("killer")}
            className={`rounded-full px-3 py-1 transition ${view === "killer" ? "bg-accent font-semibold text-accent-contrast" : "text-ink-3 hover:text-ink"}`}
          >
            斩杀线图
          </button>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput aria-label="搜索模型榜" placeholder="搜索模型或厂商（支持中文如 阿里）" value={query} onChange={(event) => setQuery(event.target.value)} />
        <Select aria-label="模型榜排序" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
          <option value="rank">评分名次</option>
          <option value="recent">最近上线</option>
          <option value="coverage">评测覆盖率</option>
          {prices.map(([label, key]) => <option key={key} value={key}>{label}价格从低到高</option>)}
        </Select>
        <ToggleChip on={openOnly} onToggle={() => setOpenOnly(!openOnly)}>仅开源模型</ToggleChip>
        <ToggleChip on={cnOnly} onToggle={() => setCnOnly(!cnOnly)}>仅国产模型</ToggleChip>
      </div>
      <p role="status" className="mb-3 text-ui-caption-lg text-ink-4">
        {rows.length} / {dimension.rows.length} 个模型 · {catalog.totals.ranked} 项计分评测 · 评分数据日期 {beijingDate(dimension.fetchedAt)}
      </p>
      <p className="mb-2 text-ui-caption-lg text-ink-3">评分取自公开评测汇总榜。参考价格按人民币 / 百万 Token 计，使用前请核对服务商报价。</p>
      {view === "killer" ? (
        <KillerChart rows={rows} />
      ) : rows.length ? (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.slug} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[2rem_minmax(0,1fr)_minmax(0,17rem)_3.5rem]">
              <span className="self-start pt-0.5 text-ui-caption-lg tabular-nums text-ink-4" aria-label={`第 ${row.rank} 名`}>{row.rank}</span>
              <div className="min-w-0">
                <h2 className="break-words text-ui-body-plus font-semibold text-ink">
                  <Link to={`/leaderboard/${row.slug}`} className="hover:text-accent hover:underline">{row.name}</Link>
                </h2>
                <p className="mt-1 break-words text-ui-caption-lg text-ink-3">
                  {row.vendor} 发布的参评模型 · 已收录 {row.evals} 项评测{row.isOpen && " · 开源"}{row.releasedOn && ` · ${row.releasedOn}`}
                  {row.coverage != null && ` · 覆盖 ${row.coverage}%`}
                </p>
              </div>
              <dl className="col-start-2 col-span-2 row-start-2 grid grid-cols-3 gap-2 text-ui-caption-lg tabular-nums sm:col-span-1 sm:col-start-3 sm:row-start-1">
                {prices.map(([label, key]) => <div key={key}><dt className="text-ink-4">{label}</dt><dd className="text-ink">{priceLabel(row[key])}</dd></div>)}
              </dl>
              <p className="col-start-3 row-start-1 text-right text-ui-body-plus font-semibold tabular-nums text-accent sm:col-start-4">
                <span className="sr-only">评分 </span>{row.score?.toFixed(1) ?? "—"}
              </p>
            </li>
          ))}
        </ol>
      ) : <NoResults />}
    </ResourcePage>
  );
}
