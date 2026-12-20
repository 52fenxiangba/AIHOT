import type { LoaderFunctionArgs } from "react-router";
import { releaseReport } from "./releases.server.ts";

export async function loader({ request }: LoaderFunctionArgs) {
  const { matches } = await releaseReport(new URL(request.url).searchParams);
  const rows = [["仓库", "项目", "正式版", "发布时间（UTC）", "发布说明"],
    ...matches.map(r => [r.repo, r.name, r.tag, r.published, r.url])];
  const cell = (s: string) => '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  return new Response("\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="project-releases.csv"' },
  });
}
