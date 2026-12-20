import { z } from "zod";
import { beijingDate } from "@aihot/contracts/time";

const lf = "https://lfaidata.foundation";
const gdg = "https://gdg.community.dev";
const wpTime = z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
const wordPress = z.object({
  id: z.number().int().positive(), title: z.string().min(1), url: z.string(), status: z.string(),
  all_day: z.boolean(), start_date: wpTime, end_date: wpTime, utc_start_date: wpTime, utc_end_date: wpTime,
  venue: z.union([z.array(z.unknown()), z.object({ venue: z.string().optional(), city: z.string().optional(), country: z.string().optional() })]),
});
const community = z.object({
  id: z.number().int().positive(), title: z.string().min(1), url: z.string(), status: z.string(),
  is_test: z.boolean(), is_hidden: z.boolean(), start_date: z.iso.datetime({ offset: true }), end_date: z.iso.datetime({ offset: true }),
});
const relevant = /\b(?:AI|ML|LLMs?|GenAI|Gemini|Gemma|TensorFlow|Vertex AI|machine learning|artificial intelligence)\b|人工智能|机器学习/i;
const typeOf = title => /hackathon|黑客松/i.test(title) ? "hackathon" : /workshop|lab\b|工作坊/i.test(title) ? "workshop" : "community";
function event(provider, item, startDate, endDate, location) {
  const url = new URL(item.url);
  if (url.origin !== provider || url.username || url.password || endDate < startDate) throw Error("活动链接或日期范围无效");
  return { provider, id: (provider === lf ? "lfai-" : "gdg-") + item.id, name: item.title, startDate, endDate, location,
    venueRegion: "unknown", region: "global", eventType: typeOf(item.title), aliases: [provider === lf ? "LF AI & Data" : "Google Developer Groups"], postCount: 0, officialUrl: url.href, recordUrl: null };
}

async function foundation(get) {
  const all = [];
  let total;
  for (let page = 1; ; page++) {
    const result = await get(lf + "/wp-json/tribe/events/v1/events?per_page=50&page=" + page);
    if (!Array.isArray(result.events) || !Number.isInteger(result.total_pages) || !Number.isInteger(result.total) || result.total < 0 || result.total_pages !== Math.ceil(result.total / 50)) throw Error("日历分页信息异常");
    total ??= result.total;
    if (result.total !== total) throw Error("日历在分页过程中变化");
    all.push(...result.events);
    if (page >= result.total_pages) break;
  }
  if (all.length !== total || new Set(all.map(r => r.id)).size !== total) throw Error("日历条目不完整");
  return all.map(raw => wordPress.parse(raw)).filter(r => r.status === "publish").map(r => {
    const day = side => r.all_day ? z.iso.date().parse(r[side + "_date"].slice(0,10)) : beijingDate(r["utc_" + side + "_date"].replace(" ", "T") + "Z");
    const { venue, city, country } = r.venue;
    const item = event(lf, r, day("start"), day("end"), [venue, city, country].filter(Boolean).join(", ") || "地点见活动官网");
    if (/^(online|virtual|线上)$/i.test(venue?.trim() ?? "")) item.venueRegion = "online";
    else if (country?.trim()) item.venueRegion = /^(CN|China|中国)$/i.test(country.trim()) ? "cn" : "global";
    return item;
  });
}

async function groups(get) {
  const result = await get(gdg + "/api/event/?search=AI&page=1");
  if (!Array.isArray(result.results) || result.pagination?.current_page !== 1) throw Error("GDG 返回无效的活动列表");
  const rows = result.results.map(raw => community.parse(raw)).filter(r => r.status === "Published" && !r.is_test && !r.is_hidden && relevant.test(r.title)).map(r => {
    return event(gdg, r, beijingDate(r.start_date), beijingDate(r.end_date), "地点见活动官网");
  });
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error("GDG 活动编号重复");
  return rows;
}

export async function eventCatalog(previous, get) {
  const lists = [];
  let ok = 0;
  for (const [source, read] of [[lf, foundation], [gdg, groups]]) {
    try {
      const rows = await read(get);
      lists.push(...rows);
      console.log("events", source, "read=" + rows.length);
      ok++;
    } catch (err) {
      console.warn("events", source, "failed", err.message);
      lists.push(...previous.items.filter(e => e.provider === source));
    }
  }
  if (!ok) throw Error("活动来源均不可用，保留上一版");
  const directUrls = new Set(lists.map(e => e.officialUrl));
  const history = previous.items.filter(e => !e.provider && !directUrls.has(e.officialUrl));
  return { source: "organizer-calendars", items: [...history, ...lists] };
}
