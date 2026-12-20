import { DEFAULT_RANKING_PANEL, DEFAULT_SIDE_PANEL, RANKING_TABS, SIDE_PANEL_MODES, type RankingPanelSettings } from "@aihot/contracts/site";
import { z } from "zod";
import { audit } from "../audit.ts";
import { sql } from "../db.ts";

const schema = z.object({
  title: z.string().trim().min(1).max(30),
  limit: z.number().int().min(1).max(5),
  tabs: z.array(z.enum(RANKING_TABS)).min(1).max(RANKING_TABS.length),
  defaultTab: z.enum(RANKING_TABS),
  side: z.object({ mode: z.enum(SIDE_PANEL_MODES), title: z.string().trim().max(30), limit: z.number().int().min(1).max(5) }).optional(),
}).refine(p => new Set(p.tabs).size === p.tabs.length, "榜单不能重复")
  .refine(p => p.tabs.includes(p.defaultTab), "默认榜单必须已勾选");

export async function loadRankingPanel(): Promise<Required<RankingPanelSettings>> {
  const [row] = await sql<{ value: RankingPanelSettings }[]>`SELECT value FROM settings WHERE key = 'home_ranking_panel'`;
  return { ...DEFAULT_RANKING_PANEL, ...row?.value, side: row?.value.side ?? DEFAULT_SIDE_PANEL };
}

export async function saveRankingPanel(input: unknown, actor: string) {
  const next = schema.parse(input);
  return sql.begin(async tx => {
    await tx`INSERT INTO settings (key, value, updated_by) VALUES ('home_ranking_panel', ${tx.json({ ...DEFAULT_RANKING_PANEL })}, ${actor}) ON CONFLICT (key) DO NOTHING`;
    const [before] = await tx`SELECT value FROM settings WHERE key = 'home_ranking_panel' FOR UPDATE`;
    const saved = { ...next, side: next.side ?? before!.value.side ?? DEFAULT_SIDE_PANEL };
    await tx`UPDATE settings SET value = ${tx.json(saved)}, updated_at = now(), updated_by = ${actor} WHERE key = 'home_ranking_panel'`;
    await audit(actor, "settings.home_ranking_panel", "settings:home_ranking_panel", null, before!.value, saved, { db: tx });
    return saved;
  });
}
