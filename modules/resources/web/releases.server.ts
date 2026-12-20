import { versionStep } from "./release-analysis.ts";
import { purpose } from "./purpose.ts";
import { readResource } from "./resources.server.ts";
import { addDays, beijingDate } from "@aihot/contracts/time";

export async function releaseCalendar(params: URLSearchParams) {
  const selected = new Set(params.getAll("repo").filter(Boolean));
  const { items } = await readResource("projects");
  const repos = items.map(p => p.repo).sort();
  const releases = items.filter(p => !selected.size || selected.has(p.repo)).flatMap(p => {
    const history = p.releaseHistory ?? (p.release ? [p.release] : []);
    const ordered = [...history].sort((a,b) => b.published.localeCompare(a.published));
    return ordered.map((r,i) => ({
      ...r, step: versionStep(r.tag, ordered[i+1]?.tag), zh:purpose(p.slug,p.zh,p.description ?? ""), repo: p.repo, name: p.name, slug: p.slug,
      compareUrl: ordered[i+1] ? "https://github.com/" + p.repo + "/compare/" + encodeURIComponent(ordered[i+1]!.tag) + "..." + encodeURIComponent(r.tag) : null,
      url: "https://github.com/" + p.repo + "/releases/tag/" + encodeURIComponent(r.tag),
    }));
  }).sort((a,b) => b.published.localeCompare(a.published) || a.url.localeCompare(b.url));
  return { repos, releases, selected: [...selected].sort() };
}

export async function releaseReport(params: URLSearchParams) {
  const catalog = await releaseCalendar(params);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") ?? "") ? params.get("month")! : "";
  const q = (params.get("q") ?? "").trim().slice(0,120);
  const days = ["1","7","30"].includes(params.get("days") ?? "") ? params.get("days")! : "";
  const today = beijingDate(Date.now());
  const from = days ? addDays(today, 1 - Number(days)) : "";
  const validDay = (key: string) => {
    const value = params.get(key) ?? "";
    const timestamp = Date.parse(value + "T00:00:00Z");
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(value) ? value : "";
  };
  const start = validDay("start"), end = validDay("end");
  const owners = [...new Set(catalog.repos.map(repo => repo.split("/")[0]!))].sort();
  const owner = params.get("owner") ?? "";
  const step = params.get("step") ?? "";
  const oldest = params.get("order") === "oldest";
  const latest = params.get("latest") === "1";
  const seen = new Set<string>();
  const matches = catalog.releases.map(r => ({ ...r, day: beijingDate(r.published) })).filter(r =>
    (!start || r.day >= start) && (!end || r.day <= end) && (!owner || r.repo.split("/")[0] === owner) && (!step || r.step === step) &&
    r.day.startsWith(month) && (!days || (r.day >= from && r.day <= today)) &&
    [r.repo, r.name, r.tag].some(value => value.toLowerCase().includes(q.toLowerCase())));
  const result = latest ? matches.filter(r => {
    if (seen.has(r.repo)) return false;
    seen.add(r.repo);
    return true;
  }) : matches;
  if (oldest) result.reverse();
  return { start,end,owners,owner,step,oldest,latest, repos: catalog.repos, selected: catalog.selected, month, q, days, matches: result };
}
