import glossary from "./data/purpose-zh.json" with {type:"json"};
import { z } from "zod";
import { beijingDate } from "@aihot/contracts/time";

const publishers = ["anthropics/skills", "huggingface/skills"];
const aliases = { "canvas-design": "canvas", "web-artifacts-builder": "artifacts" };
const repoName = z.string().regex(/^[\w.-]+\/[\w.-]+$/);
const ranked = z.object({ id: z.number().int().positive(), full_name: repoName, description:z.string().nullish(), stargazers_count: z.number().int().nonnegative(), created_at: z.iso.datetime() });
const dayMs = 86400000;

function publisherItems(repo, manifest, previous) {
  const directories = new Set();
  for (const plugin of z.array(z.object({
    source: z.string(), skills: z.union([z.string(), z.array(z.string()).min(1)]),
  })).min(1).parse(manifest.plugins)) {
    for (const path of [plugin.skills].flat()) {
      const dir = [plugin.source, path].join("/").split("/").filter(segment => segment && segment !== ".").join("/");
      if (!/^skills\/[\w-]+$/.test(dir)) throw Error("无法识别的 Skill 清单路径");
      directories.add(dir);
    }
  }
  return [...directories].sort().map(dir => {
    const name = dir.slice(7);
    const slug = repo === publishers[0] ? "anthropic-" + (aliases[name] ?? name) : "hf-skill-" + name;
    const prior = previous.get(slug);
    return { slug, name: prior?.name ?? name, kind: "skill", category: prior?.category ?? "other", publisher: repo,
      homepage: "https://github.com/" + repo + "/tree/main/" + dir, openSource: prior?.openSource ?? false,
      aliases: [...new Set([...(prior?.aliases ?? []), name])], status: "active" };
  });
}

async function search(get, query, limit) {
  const params = new URLSearchParams({ q: "topic:agent-skills fork:false archived:false" + query, sort: "stars", order: "desc", per_page: String(limit) });
  const page = await get("https://api.github.com/search/repositories?" + params);
  if (page.incomplete_results !== false) throw Error("GitHub 搜索结果不完整");
  const rows = z.array(ranked).parse(page.items);
  if (rows.length !== Math.min(limit, z.number().int().nonnegative().parse(page.total_count)) || new Set(rows.map(r => r.id)).size !== rows.length)
    throw Error("GitHub 榜单条数不符");
  const results = [];
  for (const r of rows) {
    let description = r.description?.trim() || "";
    if (!description && !Object.hasOwn(glossary,r.full_name.toLowerCase())) {
      try {
        const readme = await get("https://api.github.com/repos/"+r.full_name+"/readme");
        if (readme.encoding === "base64" && typeof readme.content === "string") {
          const lines = Buffer.from(readme.content,"base64").toString("utf8").split(/\r?\n/);
          description = lines.find(line => /^[\p{L}]/u.test(line) && line.length >= 35 && !line.includes("]("))?.slice(0,1000) || "";
        }
      } catch { /* A missing README must not drop the repository from the ranking. */ }
    }
    results.push({id:r.id, repo:r.full_name, description, stars:r.stargazers_count, created:r.created_at});
  }
  return results;
}

export async function skillCatalog(previous, get, now = Date.now()) {
  const previousBySlug = new Map(previous.items.map(i => [i.slug, i]));
  const items = new Map(previousBySlug);
  let successes = 0;
  for (const repo of publishers) {
    try {
      const manifest = await get("https://raw.githubusercontent.com/" + repo + "/main/.claude-plugin/marketplace.json");
      const rows = publisherItems(repo, manifest, previousBySlug);
      const current = new Set(rows.map(row => row.slug));
      for (const old of previous.items) if (old.publisher === repo && !current.has(old.slug)) items.delete(old.slug);
      for (const row of rows) {
        const path = row.homepage.split("/tree/main/")[1];
        if (Object.hasOwn(glossary,row.slug)) { items.set(row.slug,row); continue; }
        try {
          const md = await get("https://raw.githubusercontent.com/"+repo+"/main/"+path+"/SKILL.md",true);
          const front = typeof md === "string" && /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
          const field = front && /^description:[ \t]*(.*(?:\r?\n[ \t]+[^\n]*)*)/m.exec(front[1]);
          row.description = field?.[1]?.replace(/^[>|][-+]?\s*/, "").replace(/\s+/g," ").trim().replace(/^["']|["']$/g,"") || previousBySlug.get(row.slug)?.description;
        } catch { row.description = previousBySlug.get(row.slug)?.description; }
        items.set(row.slug,row);
      }
      successes++;
    } catch (error) { console.warn("skills", repo, "failed", error.message); }
  }
  const today = beijingDate(now), baseDay = beijingDate(now - 7 * dayMs);
  let board = previous.board, newest = previous.newest, history = previous.history ?? {};
  try {
    const rows = await search(get, "", 50);
    if (!rows.length) throw Error("GitHub 总榜为空");
    history = Object.fromEntries(Object.entries(history).filter(([date]) => date >= baseDay && date <= today));
    history[today] = Object.fromEntries(rows.map(r => [r.id, r.stars]));
    const baseline = history[baseDay];
    const growth = rows.filter(r => baseline && Object.hasOwn(baseline, r.id))
      .map(r => ({ ...r, gain: r.stars - baseline[r.id] })).filter(r => r.gain > 0).sort((a,b) => b.gain - a.gain || b.stars - a.stars);
    board = { date: today, rows, growth, hasBaseline: !!baseline };
    successes++;
  } catch (error) { console.warn("skills top failed", error.message); }
  try {
    const since = new Date(now - 7 * dayMs).toISOString().split(".")[0] + "Z";
    newest = { date: today, rows: await search(get, " created:>=" + since, 20) };
    successes++;
  } catch (error) { console.warn("skills new failed", error.message); }
  if (!successes) throw Error("Skill 官方清单与榜单均未更新，保留缓存");
  return { source: "https://github.com/topics/agent-skills", items: [...items.values()], board, newest, history };
}
