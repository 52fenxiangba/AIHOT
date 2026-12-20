import { purpose } from "./purpose.ts";
import { useState } from "react";
import { data, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from "react-router";
import { Link } from "@aihot/web/lib/link";
import { Select, buttonClass } from "@aihot/web/components/ui/Controls";
import { pageMeta } from "@aihot/web/lib/seo";
import { readResource } from "./resources.server.ts";
import { projectCategories, starCount } from "./projects.tsx";
import { ExternalLink, ResourcePage, resourceHandle } from "./shared.tsx";

export const handle = resourceHandle;

export async function loader({ params, request }: LoaderFunctionArgs) {
  const { items, importedAt } = await readResource("projects");
  const project = items.find(({ slug }) => slug === params.slug);
  if (!project) throw data(null, { status: 404 });
  const candidates = items.filter(item => item.slug !== project.slug);
  const options = candidates.map(({ slug, name, category }) => ({ slug, name, category }));
  const query = new URL(request.url).searchParams;
  const compare = candidates.find(item => item.slug === query.get("compare"));
  return { project, importedAt, options, compare, differences: query.get("diff") === "1" };
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const project = loaderData?.project;
  return project ? pageMeta({ locale: "zh", title: project.name, description: `${project.name} 项目资料和 GitHub 仓库。`, path: `/projects/${project.slug}` }) : [];
};

export default function ProjectDetail() {
  const { project, importedAt, options, compare, differences } = useLoaderData<typeof loader>();
  const related = options.filter(item => item.category === project.category);
  type Project = typeof project;
  const fieldsFor = (project: Project) => [
    ["分类", projectCategories[project.category]],
    ["主要语言", project.language],
    ["Fork 数", project.forks == null ? null : starCount.format(project.forks)],
    ["创建日期（UTC）", project.createdAt?.slice(0, 10)],
    ["许可证", project.license],
    ["GitHub 星数", project.stars == null ? null : starCount.format(project.stars)],
    ["最近提交（UTC）", project.pushedAt?.slice(0, 10)],
    ["仓库统计日期（UTC）", project.statsAt?.slice(0, 10)],
    ["正式版", project.release?.tag ?? (project.release === null ? "暂无公开正式版" : null)],
  ];
  const fields = fieldsFor(project);
  const other = compare ? fieldsFor(compare) : [];
  const rows = fields.map(([label, value], i) => ({ label, value, second: other[i]?.[1] }))
    .filter(row => !differences || row.value != row.second);

  const [copiedClone, setCopiedClone] = useState(false);
  const cloneCmd = project.repo ? `git clone https://github.com/${project.repo}.git` : "";

  return (
    <ResourcePage path="projects" detailTitle={project.name} source={project.repoUrl || undefined} importedAt={project.statsAt ?? importedAt}>
      <p className="break-words text-ui-body text-ink-3">{project.repo}{project.archived && " · 已归档"}</p>
      <p>{purpose(project.slug,project.zh,project.description ?? "")}</p>
      {project.description && project.description !== purpose(project.slug,project.zh,project.description) && <p className="my-2 break-words text-ui-body">{project.description}</p>}
      {!!project.topics?.length && <div className="flex flex-wrap items-center gap-2 text-ui-caption-lg text-ink-3">仓库主题：
        {project.topics.map(topic => <Link key={topic} className="break-all text-accent hover:underline" to={"/projects?" + new URLSearchParams({ q: topic })}>{topic}</Link>)}
      </div>}
      <div className="mb-4 flex flex-wrap gap-4">
        {project.repoUrl && <ExternalLink href={project.repoUrl}>GitHub 仓库</ExternalLink>}
        {project.homepage && <ExternalLink href={project.homepage}>项目官网</ExternalLink>}
      </div>
      {cloneCmd && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-control border border-line bg-bg-sunk px-3 py-2">
          <code className="min-w-0 flex-1 break-all text-ui-caption-lg text-ink">{cloneCmd}</code>
          <button
            type="button"
            className={buttonClass("secondary", "sm")}
            onClick={async () => {
              await navigator.clipboard?.writeText(cloneCmd).catch(() => {});
              setCopiedClone(true);
              setTimeout(() => setCopiedClone(false), 2000);
            }}
          >
            {copiedClone ? "已复制" : "复制克隆命令"}
          </button>
        </div>
      )}
      {options.length > 0 && <form method="get" key={project.slug + "/" + (compare?.slug ?? "") + differences} className="mb-3 flex flex-wrap items-center gap-2">
        <Select name="compare" aria-label="对比项目" defaultValue={compare?.slug ?? ""} required>
          <option value="">选择对比项目</option>
          {options.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
        </Select>
        <label><input type="checkbox" name="diff" value="1" defaultChecked={differences} /> 仅看差异</label>
        <button className={buttonClass("secondary","sm")}>查看对比</button>
        {compare && <Link to={"/projects/" + project.slug}>结束对比</Link>}
      </form>}
      {compare ? <table className="w-full table-fixed break-words text-left text-ui-label">
        <caption className="sr-only">项目资料对比</caption>
        <thead><tr><th scope="col">指标</th><th scope="col">{project.name}</th><th scope="col">{compare.name}</th></tr></thead>
        <tbody>{rows.map(({ label, value, second }) => <tr key={label} className="border-t border-line">
          <th scope="row" className="py-2">{label}</th><td>{value ?? "未收录"}</td><td>{second ?? "未收录"}</td>
        </tr>)}{!rows.length && <tr><td colSpan={3}>两项记录的指标均相同。</td></tr>}</tbody>
      </table> : <dl className="grid grid-cols-2 gap-4 rounded-card border border-line bg-surface p-4 sm:grid-cols-3">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-ui-caption-lg text-ink-3">{label}</dt>
            <dd className="mt-1 break-words text-ui-body font-medium text-ink">{value ?? "未收录"}</dd>
          </div>
        ))}
      </dl>}
      <section className="mt-5">
        <h2 className="text-ui-body-plus font-bold">最近收录的正式版</h2>
        {project.release ? <>
          <p className="break-words">{project.release.tag} · {project.release.published.slice(0, 10)} UTC</p>
          <ExternalLink href={"https://github.com/" + project.repo + "/releases/tag/" + encodeURIComponent(project.release.tag)}>查看此版本发布说明</ExternalLink>
        </> : <p className="text-ui-caption-lg text-ink-3">{project.release === null ? "GitHub 暂无公开正式版。" : "尚未取得正式版记录。"}</p>}
      </section>
      {related.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-ui-body-plus font-bold text-ink">同类项目</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-ui-body text-accent">
            {related.map((item) => <li key={item.slug}><Link to={`/projects/${item.slug}`} className="hover:underline">{item.name}</Link></li>)}
          </ul>
        </section>
      )}
    </ResourcePage>
  );
}
