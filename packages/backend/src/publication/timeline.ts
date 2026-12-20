// Group confirmed event evidence before pagination. New reports advance their event.
import type { GroupInfo, TimelineCard, TimelineFilters, TimelineResponse } from "@aihot/contracts/site";
import { beijingDate, beijingMidnight } from "@aihot/contracts/time";
import { sql } from "../db.ts";
import { cachedByKey } from "../lib/cache.ts";
import { proxiedImage } from "../media/imgproxy.ts";
import { publicSourceName } from "./rules.ts";
import { pickRepresentative, REPRESENTATIVE_COLUMNS, type RepresentativeRow } from "./representative.ts";
import { decodeCursor, encodeCursor, InvalidCursorError, queryBinding } from "../lib/cursor.ts";
import {
  ITEM_COLUMNS, ITEM_FROM, categoryCondition, channelCondition, tagCondition, toFeedItemSummary,
  type ItemRow,
} from "./items.ts";
import { evidenceCondition, listedCondition, ownFactEvidenceCondition, selectedCondition } from "./scope.ts";

export interface TimelineQuery extends TimelineFilters {
  cursor?: string | null;
  limit?: number;
  now?: Date;
}

interface GroupRow {
  gk: string;
  facts: number[];
  anchor_at: Date;
}

function filterSql(q: TimelineQuery) {
  return sql`${channelCondition(q.channel)} ${categoryCondition(q.category)} ${tagCondition(q.tag)}`;
}

function binding(q: TimelineQuery): string {
  return queryBinding({ c: q.channel, k: q.category, t: q.tag });
}

/**
 * Public pool reports linked to the given facts, under the same
 * filters (non-selected included): the sets "另外 N 家也报道了" expands and the group counts come from.
 */
async function groupPool(q: TimelineQuery, now: Date, factIds: number[]) {
  if (!factIds.length) return [];
  return sql<{ fact_id: number; article_id: string; source_id: string; source_name: string; icon_url: string | null }[]>`
    SELECT DISTINCT f.id AS fact_id, p.article_id, p.source_id, s.name AS source_name, s.icon_url
    FROM facts f JOIN fact_articles fa ON fa.fact_id = f.id JOIN publications p ON p.article_id = fa.article_id
    JOIN sources s ON s.id = p.source_id
    WHERE f.id IN ${sql(factIds)}
      AND ${evidenceCondition()} AND ${listedCondition(now)} ${filterSql(q)}
    ORDER BY fact_id, p.source_id`;
}

/**
 * The selected set grouped into cards (fact or standalone item) with their anchor times, newest
 * first. Every timeline page and its day counts read this list; it is kept for five seconds per
 * filter scope (a newly selected report appears at most that much later).
 */
const groupedAnchors = cachedByKey(binding, (q: TimelineQuery) => queryGroupedAnchors(q, new Date()), { freshMs: 5000, maxStaleMs: 5000, maxKeys: 50 });

async function queryGroupedAnchors(q: TimelineQuery, now: Date) {
  const rows = (
    await sql<{ gk: string; facts: number[]; anchor_at: Date }[]>`
      WITH base AS MATERIALIZED (
        SELECT p.timeline_at AS sort_at, p.fact_id, p.article_id, CASE WHEN p.fact_id IS NOT NULL AND ${ownFactEvidenceCondition()}
          THEN coalesce('s' || st.public_id::text, 'f' || p.fact_id::text)
          WHEN length(trim(p.title)) >= 12 AND p.title ~* '(汇总|速览|简报|roundup|digest)'
          THEN 'r' || jsonb_build_array(p.source_id, (p.timeline_at AT TIME ZONE 'Asia/Shanghai')::date,
            lower(regexp_replace(trim(p.title), '[[:space:]]+', ' ', 'g')))::text
          ELSE 'a' || p.article_id END AS gk
        FROM publications p LEFT JOIN facts f ON f.id = p.fact_id
        LEFT JOIN stories st ON st.id = f.story_id AND st.merged_into IS NULL
        WHERE ${selectedCondition(now)} ${filterSql(q)}
      )
      SELECT * FROM (
        SELECT CASE WHEN left(gk, 1) = 'r' THEN 'a' || (array_agg(article_id ORDER BY sort_at DESC, article_id))[1]
          ELSE gk END AS gk, array_agg(DISTINCT fact_id) AS facts, max(sort_at) AS anchor_at
        FROM base GROUP BY gk
      ) grouped ORDER BY anchor_at DESC, gk COLLATE "C" DESC`
  ).map((r) => ({ gk: r.gk, facts: r.facts.map(Number), anchor: r.anchor_at.getTime() }));
  return rows;
}

/** Counts requested Beijing days over anchors already sorted newest first. */
export function countTimelineDays(grouped: readonly { anchor: number }[], days: ReadonlySet<string>): Record<string, number> {
  const firstBelow = (bound: number) => {
    let lo = 0, hi = grouped.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (grouped[mid]!.anchor >= bound) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const counts: Record<string, number> = {};
  for (const day of days) {
    const start = beijingMidnight(day).getTime();
    const count = firstBelow(start) - firstBelow(start + 86_400_000);
    if (count) counts[day] = count;
  }
  return counts;
}

export async function loadTimeline(q: TimelineQuery): Promise<Omit<TimelineResponse, "hot">> {
  const now = q.now ?? new Date();
  const limit = Math.min(Math.max(q.limit ?? 20, 1), 40);
  const bind = binding(q);
  let after: { a: number; g: string } | null = null;
  if (q.cursor) {
    const c = decodeCursor<{ a: number; g: string; b: string }>("tl2", q.cursor);
    if (c.b !== bind || typeof c.a !== "number" || typeof c.g !== "string") throw new InvalidCursorError("cursor does not match this query");
    after = { a: c.a, g: c.g };
  }

  // A given clock (tests, replays) reads afresh.
  const grouped = q.now ? await queryGroupedAnchors(q, now) : await groupedAnchors(q);
  const start = after ? grouped.findIndex((g) => g.anchor < after!.a || (g.anchor === after!.a && g.gk < after!.g)) : 0;
  const groups: GroupRow[] = (start < 0 ? [] : grouped.slice(start, start + limit + 1)).map((g) => ({ gk: g.gk, facts: g.facts, anchor_at: new Date(g.anchor) }));

  const page = groups.slice(0, limit);
  const hasMore = groups.length > limit;

  const factIds = page.filter((g) => !g.gk.startsWith("a")).flatMap(g => g.facts);

  // Read only ranking fields for the whole group; bodies, media and translations are hydrated for this page's representatives.
  type Member = RepresentativeRow & Pick<ItemRow, "id"> & { fact_id: number };
  const [members, pool] = await Promise.all([
    factIds.length
      ? sql<Member[]>`
        SELECT p.fact_id, p.article_id AS id, p.body_mode, p.score, p.timeline_at, ${REPRESENTATIVE_COLUMNS}
        FROM publications p JOIN sources s ON s.id = p.source_id LEFT JOIN facts f ON f.id = p.fact_id
        WHERE p.fact_id IN ${sql(factIds)}
          AND ${selectedCondition(now)} AND ${ownFactEvidenceCondition()} ${filterSql(q)}`
      : Promise.resolve([] as Member[]),
    groupPool(q, now, factIds),
  ]);
  const factInfo = new Map(
    factIds.length ? (await sql<{ id: number; public_id: string; story_public_id: string | null }[]>`
      SELECT f.id, f.public_id, st.public_id::text AS story_public_id
      FROM facts f LEFT JOIN stories st ON st.id = f.story_id AND st.merged_into IS NULL
      WHERE f.id IN ${sql(factIds)}`).map((f) => [f.id, f]) : [],
  );

  const planned: Array<{ key: string; anchorAt: string; id: string; group: GroupInfo | null }> = [];
  for (const g of page) {
    if (g.gk.startsWith("a")) {
      planned.push({ key: g.gk, anchorAt: g.anchor_at.toISOString(), id: g.gk.slice(1), group: null });
      continue;
    }
    const candidates = members.filter(m => g.facts.includes(m.fact_id));
    if (!candidates.length) continue;
    const latest = candidates.reduce((a, b) => a.timeline_at >= b.timeline_at ? a : b);
    const factId = latest.fact_id;
    const rep = pickRepresentative(candidates.filter(m => m.fact_id === factId));
    const reports = pool.filter(r => g.facts.includes(r.fact_id));
    const repSource = reports.find((r) => r.article_id === rep.id)?.source_id;
    const sources = new Map(reports.map((r) => [r.source_id, r]));
    const sourceCount = sources.size;
    const fact = factInfo.get(factId);
    const factPublicId = fact?.public_id ?? null;
    const group: GroupInfo | null = factPublicId ? {
      factId: factPublicId,
      ...(g.facts.length > 1 ? { spansFacts: true } : {}),
      ...(fact?.story_public_id ? { storyPublicId: fact.story_public_id } : {}),
      additionalSourceCount: sourceCount - Number(repSource !== undefined),
      sourceCount,
      sourcePreview: [...sources.values()]
        .sort((a, b) => Number(b.source_id === repSource) - Number(a.source_id === repSource))
        .slice(0, 5)
        .map((source) => ({
          id: source.source_id,
          name: publicSourceName(source.source_name),
          iconUrl: proxiedImage(source.icon_url, "avatar"),
        })),
      reportCount: new Set(reports.map((r) => r.article_id)).size,
      memberIds: [...new Set(candidates.map((m) => m.id))],
    } : null;
    const showGroup = !!group && group.reportCount > 1;
    planned.push({ key: g.gk.startsWith("s") ? g.gk : factPublicId ? `f:${factPublicId}` : `a${rep.id}`, anchorAt: g.anchor_at.toISOString(), id: rep.id, group: showGroup ? group : null });
  }

  // Recheck scope when hydrating: a withdrawal may commit after the narrow representative read.
  const rows = new Map(planned.length ? (await sql<ItemRow[]>`
    SELECT ${ITEM_COLUMNS} ${ITEM_FROM} WHERE p.article_id IN ${sql(planned.map((p) => p.id))}
      AND ${selectedCondition(now)} ${filterSql(q)}`).map((row) => [row.id, row]) : []);
  const cards: TimelineCard[] = planned.flatMap(({ id, key, anchorAt, group }) => {
    const row = rows.get(id);
    if (!row) return [];
    return [{ key, anchorAt, item: toFeedItemSummary(row), group }];
  });

  // Day header counts for the days on this page, over the full grouped set.
  const days = new Set(page.map((g) => beijingDate(g.anchor_at)));
  const dayCounts = countTimelineDays(grouped, days);

  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeCursor("tl2", { a: last.anchor_at.getTime(), g: last.gk, b: bind }) : null;
  return { filters: { channel: q.channel, category: q.category, tag: q.tag }, cards, nextCursor, dayCounts };
}
