import type { LoaderFunctionArgs } from "react-router";
import { escapeXml } from "../../../packages/backend/src/lib/text.ts";
import { releaseCalendar } from "./releases.server.ts";

export async function loader({ request }: LoaderFunctionArgs) {
  const { releases, selected } = await releaseCalendar(new URL(request.url).searchParams);
  const home = new URL("/release-calendar", process.env.SITE_URL || request.url);
  for (const repo of selected) home.searchParams.append("repo", repo);
  const title = selected.length ? "开源发布 · " + selected.join("、") : "开源发布日历";
  const entries = releases.slice(0, 100).map(r => {
    const url = escapeXml(r.url);
    return `<item><title>${escapeXml(r.repo + " · " + r.tag)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(r.published).toUTCString()}</pubDate></item>`;
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${escapeXml(title)}</title><link>${escapeXml(home.href)}</link><description>最近收录的 GitHub 正式版</description>${entries.join("")}</channel></rss>`, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
