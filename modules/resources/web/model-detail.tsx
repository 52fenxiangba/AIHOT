import { useState } from "react";
import { data, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { beijingDate } from "@aihot/contracts/time";
import { Select } from "@aihot/web/components/ui/Controls";
import { Link } from "@aihot/web/lib/link";
import { pageMeta } from "@aihot/web/lib/seo";
import { readResource } from "./resources.server.ts";
import { priceLabel } from "./leaderboard.tsx";
import { ExternalLink, NoResults, ResourcePage, resourceHandle } from "./shared.tsx";

export const handle = resourceHandle;

export async function loader({ params }: LoaderFunctionArgs) {
  const { models, source, importedAt } = await readResource("leaderboard");
  const model = models.find(({ slug }) => slug === params.slug);
  if (!model) throw data(null, { status: 404 });
  return { model, source, importedAt };
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const row = loaderData?.model;
  return row ? pageMeta({ locale: "zh", title: `${row.name} · 模型榜`, description: `${row.name} 的评测成绩与参考价格。`, path: `/leaderboard/${row.slug}` }) : [];
};

export default function ModelDetail() {
  const { model, source, importedAt } = useLoaderData<typeof loader>();
  const [selected, setSelected] = useState({ slug: model.slug, group: "" });
  const group = selected.slug === model.slug ? selected.group : "";
  const groups = [...new Set(model.evaluations.map((row) => row.group))];
  const evaluations = model.evaluations.filter((row) => !group || row.group === group);

  return (
    <ResourcePage path="leaderboard" detailTitle={model.name} source={`${source}/${model.slug}`} importedAt={importedAt}>
      <p className="mb-4 text-ui-body text-ink-3">
        {model.vendor}{model.open && " · 开源"}{model.contextText && ` · 上下文 ${model.contextText}`} · 评分数据日期 {beijingDate(model.fetchedAt)}
      </p>
      <dl className="mb-6 grid grid-cols-2 gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-5">
        {model.capability.map((entry) => (
          <div key={entry.key}>
            <dt className="text-ui-caption-lg text-ink-3">{entry.label}</dt>
            <dd className="mt-1 text-ui-heading font-bold tabular-nums text-accent">{entry.score?.toFixed(1) ?? "—"}</dd>
            <dd className="text-ui-caption-lg text-ink-4">{entry.rank ? `第 ${entry.rank} 名 · ` : ""}{entry.evals} 项计分评测</dd>
          </div>
        ))}
      </dl>
      <section className="mb-7">
        <h2 className="mb-2 text-ui-body-plus font-bold text-ink">API 参考价格</h2>
        <dl className="grid grid-cols-3 gap-3 border-y border-line py-3 text-ui-body">
          {([["缓存", model.priceCache], ["输入", model.priceInput], ["输出", model.priceOutput]] as const).map(([label, price]) => (
            <div key={label}><dt className="text-ink-4">{label}</dt><dd className="mt-1 font-semibold text-ink">{priceLabel(price)}</dd></div>
          ))}
        </dl>
        <p className="mt-2 text-ui-caption-lg text-ink-3">
          人民币 / 百万 Token
          {model.refInput && ` · 原报价输入 ${model.refInput}`}
          {model.refOutput && ` · 原报价输出 ${model.refOutput}`}
          。价格以服务商为准。 <Link to="/leaderboard/prices" className="text-accent hover:underline">查询当前 API 报价与费用估算</Link>
        </p>
      </section>
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-ui-body-plus font-bold text-ink">公开评测明细</h2>
          <Select aria-label="评测领域" value={group} onChange={(event) => setSelected({ slug: model.slug, group: event.target.value })}>
            <option value="">全部领域</option>
            {groups.map((label) => <option key={label} value={label}>{label}</option>)}
          </Select>
        </div>
        <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">
          公开明细 {evaluations.length} / {model.evaluations.length} 条 · 综合榜统计 {model.evals} 项
        </p>
        {evaluations.length ? (
          <ol className="divide-y divide-line border-y border-line">
            {evaluations.map((row, index) => (
              <li key={`${row.name}-${row.org}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0">
                  <h3 className="break-words text-ui-body font-semibold text-ink">{row.name}</h3>
                  <p className="mt-1 break-words text-ui-caption-lg text-ink-3">{row.group} · {row.org}{row.fetchedAt && ` · ${row.fetchedAt}`}</p>
                  {row.modelKey && <p className="break-all text-ui-caption-lg text-ink-4">受测型号 {row.modelKey}</p>}
                </div>
                <p className="text-right text-ui-caption-lg tabular-nums text-ink-2">
                  <span className="block">原始 {row.raw ?? "—"}</span><span className="block">折算 {row.converted ?? "—"}</span>
                </p>
                {row.sourceUrl && <ExternalLink href={row.sourceUrl}>查看评测来源</ExternalLink>}
              </li>
            ))}
          </ol>
        ) : <NoResults>暂无公开评测明细。</NoResults>}
      </section>
      <Link to="/leaderboard?board=reference" className="mt-4 inline-flex min-h-11 items-center text-ui-label font-medium text-accent hover:underline">返回模型榜</Link>
    </ResourcePage>
  );
}
