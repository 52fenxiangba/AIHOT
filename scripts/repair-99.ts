import { sql, closeDb } from "@aihot/backend/db";

const TINY_BYTES = 1500;

async function isTinyImage(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    if (!r.ok) return false;
    const len = Number(r.headers.get("content-length"));
    return Number.isFinite(len) && len > 0 && len < TINY_BYTES;
  } catch {
    return false;
  }
}

try {
  // 1. 为 36氪 RSS 开启 summaryIsBody 并清理条件缓存，使下次采集直接读取完整正文与配图
  const kr = await sql<{ id: string }[]>`
    UPDATE sources
    SET config = jsonb_set(coalesce(config, '{}'::jsonb), '{summaryIsBody}', 'true'::jsonb),
        cursor = coalesce(cursor, '{}'::jsonb) - 'rss',
        next_fetch_at = now()
    WHERE id = 'rss-36kr-articles'
    RETURNING id`;
  console.log("Updated 36kr RSS config:", kr.length);

  // 2. 重置空正文补采队列，让 worker 立即重采失败/未完成文章
  const bodies = await sql`UPDATE site_article_bodies SET next_attempt = now() WHERE html IS NULL`;
  console.log("Reset empty site_article_bodies retries:", bodies.count);

  // 3. 重置失败的 R2 配图重试时间
  const r2Failed = await sql`UPDATE post_cloud_pictures SET next_attempt = now() WHERE public_url IS NULL`;
  console.log("Reset failed R2 picture retries:", r2Failed.count);

  // 4. 清理此前 X 帖子误传的 <1500B 48x48 图标，由新版 r2.ts 重新抓图上传
  const xPics = await sql<{ article_id: string; public_url: string }[]>`
    SELECT c.article_id, c.public_url
    FROM post_cloud_pictures c
    JOIN publications p ON p.article_id = c.article_id
    WHERE p.channel = 'x' AND c.public_url IS NOT NULL
    ORDER BY p.timeline_at DESC NULLS LAST
    LIMIT 200`;
  const tinyIds: string[] = [];
  for (let i = 0; i < xPics.length; i += 16) {
    const batch = xPics.slice(i, i + 16);
    const flags = await Promise.all(batch.map((row) => isTinyImage(row.public_url)));
    batch.forEach((row, idx) => {
      if (flags[idx]) tinyIds.push(row.article_id);
    });
  }
  if (tinyIds.length) {
    await sql`
      UPDATE post_cloud_pictures
      SET public_url = NULL, source_url = NULL, next_attempt = now()
      WHERE article_id = ANY(${tinyIds}::text[])`;
  }
  console.log("Queued tiny R2 X icons for replacement:", tinyIds.length);
} finally {
  await closeDb();
}
