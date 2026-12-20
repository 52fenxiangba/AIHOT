import { sql } from "@aihot/backend/db";
import { cached } from "@aihot/backend/lib/cache";
import { allResetHandles, quotaPost, RESET_TARGETS, targetHandleList } from "@aihot/contracts/quota-post";

export type QuotaSourcePost = {
  handle: string;
  id: string;
  text: string;
  title: string;
  published: Date;
};

export type QuotaSourceMeta = {
  lastFetchedAt: string | null;
  sourceCount: number;
  enabledCount: number;
};

export function groupSourcePosts(posts: QuotaSourcePost[], meta: Record<string, QuotaSourceMeta> = {}) {
  return Object.fromEntries(
    RESET_TARGETS.map((target) => {
      const handles = new Set(targetHandleList(target));
      const rows = posts.filter((p) => handles.has(p.handle.toLowerCase()) && /^\d+$/.test(p.id));
      const events = rows.flatMap((p) => {
        const match = quotaPost(target.id, p.text);
        if (!match) return [];
        const handle = p.handle;
        return [
          {
            id: p.id,
            targetId: target.id,
            author: handle,
            ...match,
            announcedAt: p.published.toISOString(),
            sourceUrl: `https://x.com/${handle}/status/${p.id}`,
            title: p.title,
            original: p.text,
          },
        ];
      });
      const m = meta[target.id] ?? { lastFetchedAt: null, sourceCount: 0, enabledCount: 0 };
      return [
        target.id,
        {
          count: rows.length,
          lastFetchedAt: m.lastFetchedAt,
          sourceCount: m.sourceCount,
          enabledCount: m.enabledCount,
          events,
          recent: rows.slice(0, 5).map((p) => ({
            author: p.handle,
            announcedAt: p.published.toISOString(),
            title: p.title,
            url: `https://x.com/${p.handle}/status/${p.id}`,
          })),
        },
      ];
    }),
  );
}

export const quotaSources = cached(
  async () => {
    const now = new Date();
    const handles = allResetHandles();
    const [posts, sourceRows] = await Promise.all([
      sql<QuotaSourcePost[]>`
        SELECT lower(a.x_post->>'handle') AS handle,
               a.x_post->>'tweetId' AS id,
               coalesce(a.x_post->>'text', a.body_text, '') AS text,
               coalesce(p.title, a.title, left(coalesce(a.x_post->>'text', ''), 120)) AS title,
               coalesce(a.published_at, a.discovered_at) AS published
        FROM articles a
        JOIN sources s ON s.id = a.source_id
        LEFT JOIN publications p ON p.article_id = a.id
        WHERE s.kind = 'x_search'
          AND a.x_post IS NOT NULL
          AND (p.article_id IS NULL OR NOT p.suppress_original)
          AND coalesce(a.published_at, a.discovered_at) BETWEEN ${new Date(now.getTime() - 90 * 86400000)} AND ${now}
          AND lower(a.x_post->>'handle') IN ${sql(handles)}
        ORDER BY coalesce(a.published_at, a.discovered_at) DESC, a.id`,
      sql<{ query: string | null; enabled: boolean; last_fetched_at: Date | null }[]>`
        SELECT config->>'query' AS query, enabled, last_fetch_at AS last_fetched_at
        FROM sources
        WHERE kind = 'x_search'`,
    ]);

    const meta: Record<string, QuotaSourceMeta> = {};
    for (const target of RESET_TARGETS) {
      const targetHandles = targetHandleList(target);
      const matched = sourceRows.filter((row) => {
        const q = (row.query ?? "").toLowerCase();
        return targetHandles.some((h) => new RegExp(`from:${h}(?![a-z0-9_])`, "i").test(q));
      });
      const latest = matched
        .map((r) => r.last_fetched_at)
        .filter((d): d is Date => d instanceof Date)
        .sort((a, b) => b.getTime() - a.getTime())[0];
      meta[target.id] = {
        sourceCount: matched.length,
        enabledCount: matched.filter((r) => r.enabled).length,
        lastFetchedAt: latest ? latest.toISOString() : null,
      };
    }

    return groupSourcePosts(posts, meta);
  },
  { freshMs: 60000, maxStaleMs: 120000 },
);
