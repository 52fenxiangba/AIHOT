// Install missing sources from the industry packs. Existing IDs keep their admin settings.
// Re-runnable:  node --env-file=.env scripts/seed.ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "@aihot/backend/config";
import { closeDb, sql } from "@aihot/backend/db";
import { assertSupportedConfig } from "@aihot/backend/sources/config-keys";
import { findDuplicateSource } from "@aihot/backend/admin/sources";

interface SeedSource {
  id: string;
  name: string;
  kind: "rss" | "web_list" | "json_list" | "x_search" | "mp_account" | "external";
  config: Record<string, unknown>;
  tier?: string;
  owner_entity_id?: string | null;
  participation_mode?: string;
  interval_minutes?: number;
  tags?: string[];
  site_fulltext?: boolean;
  syndicate_fulltext?: boolean;
  enabled?: boolean;
}

const args = process.argv.slice(2);
const packs: Record<string, string> = { "--domestic": "domestic-sources.json", "--expanded": "expanded-sources.json", "--event-sources": "event-sources.json", "--news-sources": "news-sources.json", "--foxnan": "foxnan-sources.json", "--reset-monitor": "reset-monitor-sources.json" };
if (args.length && (args.length !== 1 || !Object.hasOwn(packs, args[0]!))) throw Error("用法：node scripts/seed.ts [--domestic | --expanded | --event-sources | --news-sources | --foxnan | --reset-monitor]");
const files = args.length ? [packs[args[0]!]!] : ["sources.json", ...Object.values(packs)];
const sources = files.flatMap(file => (JSON.parse(readFileSync(path.join(REPO_ROOT, "industry", file), "utf8")) as { sources: SeedSource[] }).sources);
try {
  const added = await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('admin-source-identity'))`;
    const ids: string[] = [];
    let stagger = 0;
    for (const s of sources) {
      assertSupportedConfig(s.kind, s.config);
      const expanded = s.tags?.includes("扩展信源");
      if (expanded && await findDuplicateSource(s.kind, s.config, undefined, tx)) continue;
      const delay = expanded ? stagger++ : 0;
      const inserted = await tx`
        INSERT INTO sources (id, name, kind, config, tier, owner_entity_id, participation_mode, interval_minutes, tags, site_fulltext, syndicate_fulltext, enabled, next_fetch_at)
        VALUES (${s.id}, ${s.name}, ${s.kind}, ${tx.json(s.config as never)}, ${s.tier ?? "T2"}, ${s.owner_entity_id ?? null},
                ${s.participation_mode ?? "editorial"}, ${s.interval_minutes ?? 60}, ${s.tags ?? []}, ${s.site_fulltext ?? true}, ${s.syndicate_fulltext ?? false},
                ${s.enabled ?? true}, now() + ${delay} * interval '1 minute')
        ON CONFLICT (id) DO NOTHING RETURNING id`;
      if (inserted.length) ids.push(s.id);
    }
    return ids;
  });
  for (const id of added) console.log("added", id);
  console.log(`sources: ${added.length} added, ${sources.length - added.length} already there`);
} finally {
  await closeDb();
}
