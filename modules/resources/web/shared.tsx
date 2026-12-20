import { beijingDate, beijingTime } from "@aihot/contracts/time";
import type { InputHTMLAttributes, ReactNode } from "react";
import { IconArrowUpRight } from "@aihot/web/components/icons";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { pageMeta } from "@aihot/web/lib/seo";
import { RESOURCE_PAGES } from "../module.ts";

type ResourcePath = (typeof RESOURCE_PAGES)[number]["path"];
export const resourceHandle: Screen = { tab: "sections" };

export const resourceMeta = (path: ResourcePath, description: string) => () => pageMeta({
  locale: "zh",
  title: RESOURCE_PAGES.find((page) => page.path === path)!.title,
  description,
  path: `/${path}`,
});

const isReferenceOrigin = (url: string) => /^https?:\/\/(?:www\.)?hot\.foxnan\.com(?:\/|$)/i.test(url);

export function ResourcePage({ path, children, source, importedAt = "", detailTitle }: { path: ResourcePath; children: ReactNode; source?: string; importedAt?: string; detailTitle?: string }) {
  const section = RESOURCE_PAGES.find((page) => page.path === path)!.title;
  const title = detailTitle ?? section;
  const back = detailTitle ? { to: `/${path}`, label: section } : { to: "/", label: "首页" };
  return (
    <>
      <PhoneBar back={back} title={title} />
      <div className="mx-auto w-full max-w-[1100px] pb-14 pt-4 lg:pt-2">
        <h1 data-page-title="" className="mb-5 text-ui-heading-lg font-bold text-ink">{title}</h1>
        {children}
        {source && <p className="mt-6 text-ui-caption-lg text-ink-4">
          {source === "organizer-calendars" ? "活动来源见各条主办方链接"
            : source === "vendor-feeds" ? "厂商动态来源见各条官网链接"
            : isReferenceOrigin(source) ? (path === "monitor" ? "参考目录：公开资料与官方公告整理" : "数据来源：公开评测汇总")
            : <a href={source} target="_blank" rel="noopener noreferrer" className="hover:underline">{path === "monitor" ? "参考目录来源：" : "数据来源："}{source === "https://epoch.ai/eci" ? "Epoch AI · Epoch Capabilities Index" : source.startsWith("https://github.com/") ? "GitHub" : source.startsWith("https://huggingface.co/") ? "Hugging Face" : "官方来源"}</a>}<span> · {importedAt.includes("T") ? `${path === "monitor" ? "参考目录更新于" : "最近更新于"} ${beijingDate(importedAt)} ${beijingTime(importedAt)}（北京时间）` : `初始收录于 ${importedAt}`}</span>
        </p>}
      </div>
    </>
  );
}

export function SearchInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} type="search" className="h-11 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent sm:max-w-[280px]" />;
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-ui-label font-medium text-accent hover:underline">{children}<IconArrowUpRight size={14} aria-hidden="true" /></a>;
}

export function NoResults({ children = "没有匹配的条目。可以调整筛选条件。" }: { children?: ReactNode }) {
  return <p className="rounded-card border border-line px-4 py-8 text-ui-body text-ink-3">{children}</p>;
}
