import { useLoaderData, useLocation, type MetaFunction } from "react-router";
import { Link } from "@aihot/web/lib/link";
import { pageMeta } from "@aihot/web/lib/seo";
import { readResource } from "./resources.server.ts";
import { ResourcePage, resourceHandle } from "./shared.tsx";

export async function loader() {
  const { totals, source, importedAt, methods } = await readResource("leaderboard");
  return { totals, source, importedAt, methods };
}

export const handle = resourceHandle;
const isRules = (path: string) => path.endsWith("/rules");
const titleFor = (path: string) => isRules(path) ? "模型榜评分方法" : "模型榜评测来源";

export const meta: MetaFunction = ({ location }) => pageMeta({
  locale: "zh", title: titleFor(location.pathname), description: "查看模型榜收录的评测、参与状态与折算口径。", path: location.pathname,
});

export default function ModelMethod() {
  const { totals, source, importedAt, methods } = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const rules = isRules(pathname);
  return (
    <ResourcePage path="leaderboard" detailTitle={titleFor(pathname)} source={`${source}/${rules ? "rules" : "sources"}`} importedAt={importedAt}>
      <p className="mb-3 text-ui-body text-ink-3">{totals.reviewed} 项已收录评测 · {totals.ranked} 项参与计分</p>
      <Link to={rules ? "/leaderboard/sources" : "/leaderboard/rules"} className="mb-4 inline-flex min-h-11 items-center text-ui-label font-medium text-accent hover:underline">
        {rules ? "查看评测来源" : "查看评分方法"}
      </Link>
      {rules ? (
        <>
          <p className="mb-4 max-w-prose text-ui-body text-ink-2">参考榜将不同机构的实测结果折算到同一分数尺度，再按下列权重汇总。表中 a、b 为参考榜公布的项目反应理论（IRT）参数。</p>
          <dl className="mb-5 grid grid-cols-2 gap-3 rounded-card border border-line p-4 sm:grid-cols-5">
            {methods.groups.filter(({ weightPct }) => weightPct > 0).map(({ key, weightPct }) => (
              <div key={key}><dt className="text-ui-caption-lg text-ink-3">{key}</dt><dd className="text-ui-body-plus font-semibold text-ink">{weightPct}%</dd></div>
            ))}
          </dl>
          <ul className="divide-y divide-line border-y border-line">
            {methods.active.map((row, index) => (
              <li key={`${row.evaluation}-${index}`} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2.5 text-ui-body">
                <span className="text-ink">{row.evaluation}</span>
                <span className="text-ui-caption-lg tabular-nums text-ink-3">{row.domain} · {row.source} · {row.models} 个模型 · a {row.a} / b {row.b}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        methods.groups.map((group) => (
          <section key={group.key} className="mb-6">
            <h2 className="mb-2 text-ui-body-plus font-semibold text-ink">{group.key}</h2>
            <ul className="grid gap-x-5 sm:grid-cols-2">
              {group.items.map((item, index) => (
                <li key={`${item.name}-${index}`} className="border-t border-line py-2.5">
                  <p className="text-ui-body font-medium text-ink">{item.name}</p>
                  <p className="text-ui-caption-lg text-ink-3">归入「{group.key}」评测，来源为 {item.org} · {item.status}</p>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </ResourcePage>
  );
}
