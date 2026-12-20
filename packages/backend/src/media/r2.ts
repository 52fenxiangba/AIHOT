import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseHTML } from "linkedom";
import sharp from "sharp";
import { config } from "../config.ts";
import { sql } from "../db.ts";
import { guardedFetch } from "../lib/http-fetch.ts";
import { candidates } from "./searched-picture.ts";

interface Store { account: string; bucket: string; domain: string; access: string; secret: string }
const file = path.join(config.dataDir, "private", "r2.json");
async function settings(): Promise<Store | null> {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
export async function publicStore() {
  const s = await settings();
  return { account: s?.account ?? "", bucket: s?.bucket ?? "52fxb", domain: s?.domain ?? "https://img.52fxb.com", configured: !!s };
}
export async function saveStore(input: Record<string, unknown>) {
  const previous = await settings();
  const value = (k: string) => typeof input[k] === "string" ? input[k].trim() : "";
  const s = {account:value("account"), bucket:value("bucket"), domain:value("domain").replace(/\/+$/, ""), access:value("access") || previous?.access || "", secret:value("secret") || previous?.secret || ""};
  if (!/^[a-f0-9]{32}$/i.test(s.account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(s.bucket) || !/^https:\/\/[a-z0-9.-]+$/i.test(s.domain) || !s.access || !s.secret) throw Object.assign(new Error("请填写完整账户 ID、桶名、HTTPS 图片域名及密钥"),{statusCode:400});
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const tmp = file + "." + randomUUID();
  await writeFile(tmp,JSON.stringify(s),{mode:0o600});
  await rename(tmp,file);
  return {ok:true};
}
const sha = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
const mac = (key: string | Buffer, v: string) => createHmac("sha256",key).update(v).digest();
async function upload(s: Store, key: string, bytes: Buffer) {
  const host = s.account + ".r2.cloudflarestorage.com";
  const uri = "/" + s.bucket + "/" + key;
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g,"");
  const day = time.slice(0,8), scope = day + "/auto/s3/aws4_request", hash = sha(bytes);
  const names = "host;x-amz-content-sha256;x-amz-date";
  const canonical = ["PUT",uri,"","host:"+host+"\nx-amz-content-sha256:"+hash+"\nx-amz-date:"+time+"\n",names,hash].join("\n");
  const signing = mac(mac(mac(mac("AWS4"+s.secret,day),"auto"),"s3"),"aws4_request");
  const sig = mac(signing,["AWS4-HMAC-SHA256",time,scope,sha(canonical)].join("\n")).toString("hex");
  const r = await fetch("https://"+host+uri,{method:"PUT",redirect:"error",signal:AbortSignal.timeout(20000),body:new Uint8Array(bytes),headers:{
    Authorization:"AWS4-HMAC-SHA256 Credential="+s.access+"/"+scope+", SignedHeaders="+names+", Signature="+sig,
    "x-amz-date":time,"x-amz-content-sha256":hash,"content-type":"image/webp","cache-control":"public, max-age=31536000, immutable"
  }});
  if (!r.ok) throw new Error("R2 PUT HTTP "+r.status);
  return s.domain+"/"+key;
}
type Article = {id:string; title:string; url:string; media:string|null; cover:string|null; html:string|null; allowed:boolean};
function isSocialHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com");
}
async function getImage(a: Article) {
  const seen = new Set<string>();
  async function download(urls: (string|null|undefined)[]) {
    for(const candidate of urls) {
      const url = candidate && URL.parse(candidate,a.url);
      if (!url || !/^https?:$/.test(url.protocol) || seen.has(url.href)) continue;
      seen.add(url.href);
      try {
        const r = await guardedFetch(url.href,{collection:true,timeoutMs:8000,maxBytes:12*1024*1024});
        if(r.status!==200) continue;
        const image = sharp(r.body,{limitInputPixels:40000000});
        const meta = await image.metadata();
        if (!meta.width || !meta.height || meta.width < 160 || meta.height < 100) continue;
        const bytes = await image.rotate().resize({width:1600,withoutEnlargement:true}).webp({quality:86}).toBuffer();
        if (bytes.length < 1500) continue;
        return {bytes,source:url.href};
      } catch { continue; }
    }
  }
  function pageImages(html:string) {
    const doc=parseHTML(html).document;
    const img=doc.querySelector("article figure img,article p img,main figure img") ?? doc.querySelector("article img,main img");
    return [img?.getAttribute("data-src"),img?.getAttribute("src"),doc.querySelector('meta[property="og:image"],meta[name="twitter:image"]')?.getAttribute("content")];
  }
  const articleUrl = URL.parse(a.url);
  if(a.allowed){
    const saved = await download([a.media,...pageImages("<article>"+(a.html??"")+"</article>"),a.cover]);
    if(saved) return saved;
    if(articleUrl && !isSocialHost(articleUrl)) {
      try {
        const r=await guardedFetch(a.url,{timeoutMs:6000,maxBytes:1024*1024,truncate:true});
        if(r.status===200){const image=await download(pageImages(r.text()));if(image)return image;}
      }catch { /* Continue with a related photo. */ }
    }
  }
  for(const commons of [false,true]){
    const image=await download((await candidates(a.title,commons).catch(()=>[])).slice(0,2));
    if(image)return image;
  }
}
export async function syncCloudPictures(articleId?:string) {
  const store=await settings(); if(!store)return 0;
  const rows=await sql<Article[]>`
    SELECT a.id,p.title,p.url,a.cover->>'url' AS cover,
      coalesce(nullif(trim(a.body_html),''), nullif(trim(a.x_article->>'html'),''), b.html) AS html,
      coalesce(jsonb_path_query_first(a.x_post->'media','$[*] ? (@.kind == "image")')->>'url',jsonb_path_query_first(a.media,'$[*] ? (@.kind == "image")')->>'url') AS media,
      (p.body_mode='full' OR s.site_fulltext) AND NOT p.suppress_original AS allowed
    FROM publications p JOIN articles a ON a.id=p.article_id
    JOIN sources s ON s.id=a.source_id
    LEFT JOIN site_article_bodies b ON b.article_id=a.id AND b.revision=a.revision
    LEFT JOIN post_cloud_pictures c ON c.article_id=a.id
    WHERE (${articleId??null}::text IS NULL OR p.article_id=${articleId??null}) AND p.visibility='public' AND c.public_url IS NULL AND (c.next_attempt IS NULL OR c.next_attempt<=now())
    ORDER BY p.timeline_at DESC NULLS LAST LIMIT 12`;
  let count=0;
  for(const a of rows){
    try {
      const claim=await sql`INSERT INTO post_cloud_pictures(article_id,next_attempt) VALUES (${a.id},now()+interval '30 minutes')
        ON CONFLICT(article_id) DO UPDATE SET next_attempt=excluded.next_attempt WHERE post_cloud_pictures.public_url IS NULL AND post_cloud_pictures.next_attempt<=now() RETURNING article_id`;
      if(!claim.length)continue;
      const image=await getImage(a);if(!image)continue;
      const url=await upload(store,"aihot/posts/"+a.id+"/"+sha(image.bytes).slice(0,24)+".webp",image.bytes);
      await sql`UPDATE post_cloud_pictures SET public_url=${url},source_url=${image.source} WHERE article_id=${a.id}`;
      count++;
    } catch (err) {
      console.warn("r2 sync failed", a.id, String(err));
    }
  }
  return count;
}
