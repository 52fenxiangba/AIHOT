import { produceImage, type PreparedImage } from "./images.ts";

const matches = new Map<string, { url: string | null; expires: number }>();
const pending = new Map<string, Promise<PreparedImage | null>>();

export function searchedPicture(title: string): Promise<PreparedImage | null> {
  const query = title.trim().slice(0, 100);
  const active = pending.get(query);
  if (active) return active;
  if (!query || pending.size >= 32) return Promise.resolve(null);
  const work = lookup(query).finally(() => pending.delete(query));
  pending.set(query, work);
  return work;
}

export async function candidates(title: string, commons: boolean): Promise<string[]> {
  const terms = title.match(/[A-Za-z][A-Za-z0-9.-]{2,}/g)?.slice(0, 3).join(" ") || title.split(/[，。；：、]/)[0]!.slice(0, 24);
  const signal = AbortSignal.timeout(4500);
  if (commons) {
    const params = new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: terms, gsrnamespace: "6", gsrlimit: "3", prop: "imageinfo", iiprop: "url", iiurlwidth: "480" });
    const r = await fetch("https://commons.wikimedia.org/w/api.php?" + params, {signal, headers: {"User-Agent":"AIHOT/1.0 (article illustrations)"}});
    if (!r.ok) return [];
    const data = await r.json() as {query?: {pages?: Record<string, {imageinfo?: {thumburl?: string}[]}>}};
    return Object.values(data.query?.pages ?? {}).map(p => p.imageinfo?.[0]?.thumburl ?? "").filter(u => u.startsWith("https://upload.wikimedia.org/"));
  }
  const params = new URLSearchParams({ tn: "resultjson_com", ipn: "rj", word: terms, pn: "0", rn: "5" });
  const r = await fetch("https://image.baidu.com/search/acjson?" + params, {signal});
  if (!r.ok) return [];
  const data = await r.json() as {data?: {thumbURL?: string}[]};
  return (data.data ?? []).map(row => row.thumbURL ?? "").filter(u => /^https:\/\/img\d+\.baidu\.com\//i.test(u));
}

async function lookup(query: string) {
  const cached = matches.get(query);
  if (cached && cached.expires > Date.now()) {
    if (!cached.url) return null;
    try { return await produceImage(cached.url, "card"); } catch { matches.delete(query); }
  }
  let chosen: string | null = null;
  try {
    for (const commons of [false, true]) {
      const urls = await candidates(query, commons).catch(() => []);
      for (const url of urls.slice(0, 2)) {
        try {
          const image = await produceImage(url, "card");
          chosen = url;
          return image;
        } catch { continue; }
      }
    }
  } catch { return null; }
  finally {
    if (matches.size >= 3000) matches.delete(matches.keys().next().value!);
    if (chosen) matches.set(query, { url: chosen, expires: Date.now() + 86400000 });
  }
  return null;
}
