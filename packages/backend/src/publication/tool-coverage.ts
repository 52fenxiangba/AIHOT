import { sql } from "../db.ts";
import { listedCondition } from "./scope.ts";
import { cached } from "../lib/cache.ts";
import tools from "../../../../modules/resources/data/tools.json" with { type: "json" };

// One regex per tool: several matching aliases in one article still count as one report.
function toolPattern(names: string[]) {
  return [...new Set(names.map(name => name.trim().toLowerCase()).filter(Boolean))].map(name => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (/^[a-z0-9]/.test(name) ? "(?<![a-z0-9])" : "") + escaped + (/[a-z0-9]$/.test(name) ? "(?![a-z0-9])" : "");
  }).join("|");
}
const compiled = tools.items.map(t => ({ slug: t.slug, re: new RegExp(toolPattern([t.name, ...t.aliases]), "i") }));

export async function readToolCoverage(now = new Date()) {
  // Single pass in Node avoids an O(articles * tools) regex cross-join inside Postgres.
  const rows = await sql<{ article_id: string; title: string; original_title: string | null; summary: string | null }[]>`
    SELECT p.article_id, p.title, p.original_title, p.summary
    FROM publications p
    WHERE ${listedCondition(now)}
    ORDER BY p.timeline_at DESC, p.article_id`;
  const counts = new Map<string, { total: number; recent: { id: string; title: string }[] }>();
  for (const row of rows) {
    const haystack = `${row.title} ${row.original_title ?? ""} ${row.summary ?? ""}`;
    for (const { slug, re } of compiled) {
      if (!re.test(haystack)) continue;
      let entry = counts.get(slug);
      if (!entry) {
        entry = { total: 0, recent: [] };
        counts.set(slug, entry);
      }
      entry.total += 1;
      if (entry.recent.length < 3) entry.recent.push({ id: row.article_id, title: row.title });
    }
  }
  return Object.fromEntries(counts);
}
export const toolCoverage = cached(() => readToolCoverage(), { freshMs: 5 * 60_000, maxStaleMs: 60 * 60_000 });
