import { purpose } from "./purpose.ts";
import { useLoaderData, useSearchParams } from "react-router";
import { useState } from "react";
import { Select, ToggleChip, buttonClass } from "@aihot/web/components/ui/Controls";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { Link } from "@aihot/web/lib/link";
import { readResource } from "./resources.server.ts";
import { matchesSearch } from "./catalog.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export const loader = () => readResource("projects");
export const handle = resourceHandle;
export const headers = () => edgeTtl(300);
export const meta = resourceMeta("projects", "按用途或语言查找开源 AI 项目和 GitHub 仓库。");

export const projectCategories: Record<string, string> = {
  other: "其他", agent: "智能体", inference: "推理部署", tooling: "开发工具", media: "图像与视频",
  chat: "对话应用", audio: "语音与音频", model: "模型", training: "训练与微调",
};
export const starCount = new Intl.NumberFormat("zh-CN");
const licenseName = (value?: string | null) => !value || value === "NOASSERTION" ? "未标明" : value;

export default function ProjectsPage() {
  const [params] = useSearchParams();
  return <ProjectCatalog key={params.toString()} params={params} />;
}

function ProjectCatalog({ params }: { params: URLSearchParams }) {
  const catalog = useLoaderData<typeof loader>();
  const languages = [...new Set(catalog.items.flatMap(({ language }) => language ?? []))].sort();
  const choice = (key: string, values: string[]) => values.includes(params.get(key) ?? "") ? params.get(key)! : "";
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState(() => choice("category", Object.keys(projectCategories)));
  const [language, setLanguage] = useState(params.get("language") ?? "");
  const [sort, setSort] = useState(() => choice("sort", ["name","forks","release","recent"]) || "stars");
  const [activeOnly, setActiveOnly] = useState(params.get("active") === "1");
  const licenses = [...new Set(catalog.items.map(item => licenseName(item.license)))].sort();
  const [license, setLicense] = useState(params.get("license") ?? "");
  const [minStars, setMinStars] = useState(() => choice("stars", ["100","1000","10000","100000"]));
  const [directOnly, setDirectOnly] = useState(params.get("direct") === "1");
  const [releaseState, setReleaseState] = useState(() => choice("release", ["published","none","unknown"]));
  const shared = new URLSearchParams();
  for (const [key, value] of Object.entries({ q: query, category, language, license, stars: minStars, release: releaseState,
    sort: sort === "stars" ? "" : sort, active: activeOnly ? "1" : "", direct: directOnly ? "1" : "" })) {
    if (value) shared.set(key, value);
  }
  const items = catalog.items.filter((item) =>
    (!category || item.category === category) && (!language || item.language === language) &&
    (!license || licenseName(item.license) === license) && (!minStars || (item.stars ?? -1) >= Number(minStars)) &&
    (!directOnly || item.direct === true) && (!activeOnly || !item.archived) &&
    (!releaseState || releaseState === (item.release ? "published" : item.release === null ? "none" : "unknown")) &&
    matchesSearch(query, [item.name, purpose(item.slug,item.zh), item.repo, projectCategories[item.category], item.language ?? undefined, item.description ?? undefined, item.release?.tag, ...(item.topics ?? [])]),
  ).sort((a, b) =>
    sort === "release" ? (b.release?.published ?? "").localeCompare(a.release?.published ?? "") || a.name.localeCompare(b.name) :
    sort === "recent" ? (b.pushedAt ?? "").localeCompare(a.pushedAt ?? "") :
    sort === "forks" ? (b.forks ?? -1) - (a.forks ?? -1) || a.name.localeCompare(b.name) :
    sort === "name" ? a.name.localeCompare(b.name) : (b.stars ?? -1) - (a.stars ?? -1),
  );

  return (
    <ResourcePage path="projects" source={catalog.source} importedAt={catalog.importedAt}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput aria-label="搜索项目" placeholder="搜索项目、简介、主题或版本号" value={query} onChange={(event) => setQuery(event.target.value)} />
        <Select aria-label="项目分类" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">全部分类</option>
          {Object.entries(projectCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
        <Select aria-label="项目语言" value={language} onChange={(event) => setLanguage(event.target.value)}>
          <option value="">全部语言</option>
          {language && !languages.includes(language) && <option>{language}</option>}
          {languages.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
        <Select aria-label="项目排序" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="stars">GitHub 星数</option>
          <option value="recent">最近提交</option>
          <option value="forks">Fork 数从高到低</option>
          <option value="release">正式版发布时间</option>
          <option value="name">项目名称</option>
        </Select>
        <ToggleChip on={activeOnly} onToggle={() => setActiveOnly(!activeOnly)}>隐藏已归档</ToggleChip>
        <Select aria-label="项目许可证" value={license} onChange={e => setLicense(e.target.value)}>
          <option value="">全部许可证</option>
          {license && !licenses.includes(license) && <option>{license}</option>}
          {licenses.map(value => <option key={value}>{value}</option>)}
        </Select>
        <Select aria-label="最低星数" value={minStars} onChange={e => setMinStars(e.target.value)}>
          <option value="">不限星数</option>
          {[100, 1000, 10000, 100000].map(n => <option key={n} value={n}>至少 {starCount.format(n)} 星</option>)}
        </Select>
        <ToggleChip on={directOnly} onToggle={() => setDirectOnly(!directOnly)}>仅看 GitHub 直采</ToggleChip>
        <Select aria-label="正式版状态" value={releaseState} onChange={e => setReleaseState(e.target.value)}>
          <option value="">全部正式版状态</option>
          <option value="published">已收录正式版</option>
          <option value="none">暂无公开正式版</option>
          <option value="unknown">尚未取得记录</option>
        </Select>
        {shared.size > 0 && <a href={"?" + shared.toString()} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>打开可分享的项目列表</a>}
        {(query || category || language || license || minStars || directOnly || activeOnly || releaseState) &&
          <button className={buttonClass("secondary", "sm")} onClick={() => {
            setQuery(""); setCategory(""); setLanguage(""); setLicense(""); setMinStars(""); setDirectOnly(false); setActiveOnly(false); setReleaseState("");
          }}>清空筛选</button>}
      </div>
      <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{items.length} / {catalog.items.length} 个项目</p>
      {items.length ? (
        <ul className="grid gap-x-5 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.slug} className="flex min-w-0 items-start justify-between gap-3 border-t border-line py-3">
              <div className="min-w-0">
                <h2 className="break-words text-ui-body-plus font-semibold text-ink">
                  <Link to={`/projects/${item.slug}`} className="hover:text-accent hover:underline">{item.name}</Link>
                </h2><p className="mt-1 text-ui-body">{purpose(item.slug,item.zh,item.description ?? "") || (projectCategories[item.category] || "软件开发")+"项目，详见仓库说明。"}</p>
                {(sort === "release" || releaseState || (query.trim() && item.release && matchesSearch(query, [item.release.tag]))) && <p className="break-words text-ui-caption-lg text-ink-3">{item.release ? item.release.tag + " · " + item.release.published.slice(0, 10) + " UTC" : item.release === null ? "暂无正式版" : "正式版尚未收录"}</p>}
                {sort === "forks" && <p className="text-ui-caption-lg text-ink-3">Fork 数：{item.forks == null ? "未收录" : starCount.format(item.forks)}</p>}
                <p className="mt-1 break-words text-ui-caption-lg text-ink-3">
                  {[projectCategories[item.category], item.language, item.stars == null ? null : `★ ${starCount.format(item.stars)}`, "许可证：" + licenseName(item.license), item.archived && "已归档", item.direct ? "GitHub 直采" : "历史收录"].filter(Boolean).join(" · ")}
                </p>
              </div>
              {item.repoUrl && <ExternalLink href={item.repoUrl}>GitHub<span className="sr-only"> · {item.name}</span></ExternalLink>}
            </li>
          ))}
        </ul>
      ) : <NoResults />}
    </ResourcePage>
  );
}
