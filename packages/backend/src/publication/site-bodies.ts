import { sql } from "../db.ts";
import { extractFromUrl, pageRules } from "../content/extract.ts";
import type { SourceRow } from "../sources/types.ts";

import { fetchRss } from "../sources/rss.ts";
import { normalizeUrl } from "../lib/url.ts";

export async function backfillSiteBodies() {
  const rows = await sql<{id:string;url:string;revision:number;source_id:string;source:SourceRow}[]>`
    SELECT a.id,a.url,a.revision,a.source_id,to_jsonb(s) AS source FROM publications p
    JOIN articles a ON a.id=p.article_id JOIN sources s ON s.id=a.source_id
    LEFT JOIN site_article_bodies b ON b.article_id=a.id
    WHERE p.visibility='public' AND NOT p.suppress_original AND s.site_fulltext
      AND nullif(trim(a.body_html),'') IS NULL
      AND (a.body_status <> 'ok' OR nullif(trim(a.body_text),'') IS NULL)
      AND nullif(trim(a.x_post->>'text'),'') IS NULL AND nullif(a.x_article->>'html','') IS NULL
      AND (b.article_id IS NULL OR b.revision<>a.revision OR (b.html IS NULL AND b.next_attempt<=now()))
    ORDER BY p.timeline_at DESC NULLS LAST LIMIT 12`;
  const feeds = new Map<string,Map<string,string>>();
  const supplied = new Map<string,string>();
  let recovered=0;
  for(const a of rows) {
    const claim=await sql`INSERT INTO site_article_bodies(article_id,revision,next_attempt)
      VALUES (${a.id},${a.revision},now()+interval '6 hours')
      ON CONFLICT(article_id) DO UPDATE SET html=NULL, revision=excluded.revision,next_attempt=excluded.next_attempt
      WHERE site_article_bodies.revision<>excluded.revision OR (site_article_bodies.html IS NULL AND site_article_bodies.next_attempt<=now())
      RETURNING article_id`;
    if(!claim.length)continue;
    let html: string | null = null;
    if (a.source.kind === "rss") {
      if (!feeds.has(a.source.id)) {
        const bodies = new Map<string,string>();
        const read = await fetchRss(a.source,{force:true}).catch(()=>null);
        for (const [url,html] of read?.suppliedHtml ?? []) supplied.set(url,html);
        for (const entry of read?.candidates ?? []) {
          if(entry.bodyHtml && entry.url) bodies.set(normalizeUrl(entry.url) ?? entry.url,entry.bodyHtml);
        }
        feeds.set(a.source.id,bodies);
      }
      html = feeds.get(a.source.id)?.get(normalizeUrl(a.url) ?? a.url) ?? null;
    }
    html ??= (await extractFromUrl(a.url,"site-body:"+a.id,pageRules(a.source.config),{paidFallback:false,sourceId:a.source_id}))?.html ?? null;
    const feedCopy = supplied.get(normalizeUrl(a.url) ?? a.url);
    if (!html && feedCopy) html = "<p><em>以下为来源订阅提供的原文节选。</em></p>" + feedCopy;
    if(html) {
      await sql`UPDATE site_article_bodies SET html=${html} WHERE article_id=${a.id} AND revision=${a.revision}`;
      recovered++;
    }
  }
  return recovered;
}
