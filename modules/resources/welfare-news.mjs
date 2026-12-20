import { load } from "cheerio";
import { quotaPost, RESET_TARGETS, targetHandleList } from "@aihot/contracts/quota-post";

const accounts = new Map(
  RESET_TARGETS.flatMap((target) => targetHandleList(target).map((handle) => [handle, target.id])),
);

const statusSites = Object.fromEntries(
  RESET_TARGETS.filter((t) => t.statusSite).map((t) => [t.id, t.statusSite]),
);

const OPEN_API_ROOT = "https://aihot.news/api/v1";

async function fetchSource(address, options = {}) {
  const response = await fetch(address, { ...options, redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error("HTTP " + response.status);
  if (address === resetUrl) return response.text();
  return response.json();
}

const resetUrl = "https://resetnow.ai/resets/";

export function resetNowEvents(html) {
  if (typeof html !== "string") throw Error("ResetNow 页面格式异常");
  const $ = load(html);
  const events = [];
  for (const item of $('li.event[data-type="reset"]:has(.status.s-landed)')) {
    const row = $(item);
    const product = row.attr("data-product");
    const targetId = product === "grok" ? "grok-bot" : product;
    if (!RESET_TARGETS.some(t => t.id === targetId)) continue;
    const day = row.find("time.event-date").attr("datetime");
    const link = row.find("article.card h3 a").first();
    const href = link.attr("href");
    const original = link.text().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !/^\/events\/[a-z0-9_-]+\/$/i.test(href ?? "") || !original) continue;
    const date = new Date(day + "T00:00:00+08:00");
    if (!Number.isFinite(date.getTime()) || new Date(day).toISOString().slice(0, 10) !== day) continue;
    events.push({
      id: "resetnow-" + href.split("/")[2], targetId, kind: "reset", status: "effective",
      announcedAt: date.toISOString(), effectiveAt: date.toISOString(), expectedAt: null,
      original, lang: "zh", sourceUrl: new URL(href, resetUrl).href,
    });
  }
  if (!events.length) throw Error("未识别 ResetNow 重置记录");
  return events;
}

async function recentPosts(previous, token, request) {
  const params = new URLSearchParams({
    query: "(" + [...accounts.keys()].map((h) => "from:" + h).join(" OR ") + ") -is:retweet",
    max_results: "100",
    expansions: "author_id",
    "user.fields": "username",
    "tweet.fields": "created_at,note_tweet,lang",
  });
  if (previous.cursor && Date.now() - Date.parse(previous.xCheckedAt) < 6 * 86400000) {
    params.set("since_id", previous.cursor);
  }
  const events = [];
  let cursor = previous.cursor;
  const seen = new Set();
  do {
    const page = await request("https://api.x.com/2/tweets/search/recent?" + params, {
      headers: { Authorization: "Bearer " + token },
    });
    if (page.errors?.length || !Number.isInteger(page.meta?.result_count) || (page.meta.result_count && !Array.isArray(page.data))) {
      throw Error("X 响应不完整");
    }
    const handles = new Map((page.includes?.users ?? []).map((u) => [u.id, u.username?.toLowerCase()]));
    for (const post of page.data ?? []) {
      const handle = handles.get(post.author_id);
      const targetId = accounts.get(handle);
      if (!targetId || !/^\d+$/.test(post.id) || !Number.isFinite(Date.parse(post.created_at))) {
        throw Error("X 报文缺少账号或时间");
      }
      if (!cursor || BigInt(post.id) > BigInt(cursor)) cursor = post.id;
      const original = post.note_tweet?.text ?? post.text;
      const match = quotaPost(targetId, original);
      if (!match) continue;
      const sourceUrl = "https://x.com/" + handle + "/status/" + post.id;
      events.push({
        id: post.id,
        targetId,
        author: handle,
        ...match,
        announcedAt: post.created_at,
        effectiveAt: match.status === "effective" ? post.created_at : null,
        expectedAt: null,
        original,
        lang: post.lang,
        sourceUrl,
      });
    }
    if (!page.meta.next_token) break;
    if (seen.has(page.meta.next_token) || seen.size >= 20) throw Error("X 分页未完成");
    seen.add(page.meta.next_token);
    params.set("next_token", page.meta.next_token);
  } while (true);
  return { events, cursor };
}

async function statusEvents(targetId, site, request) {
  const { incidents } = await request(site + "/api/v2/incidents.json");
  if (!Array.isArray(incidents)) throw Error("状态页格式异常");
  return incidents
    .filter(
      (i) =>
        /^[\w-]+$/.test(i.id) &&
        typeof i.name === "string" &&
        Number.isFinite(Date.parse(i.created_at)) &&
        (targetId !== "codex" || /codex/i.test(i.name + " " + (i.incident_updates ?? []).map((u) => u.body).join(" "))),
    )
    .map((i) => ({
      id: targetId + "-" + i.id,
      targetId,
      kind: "incident",
      status: i.status === "resolved" ? "resolved" : "reported",
      announcedAt: i.created_at,
      effectiveAt: null,
      expectedAt: null,
      original: i.name,
      sourceUrl: site + "/incidents/" + i.id,
    }));
}

function formatOpenScope(event) {
  const parts = [event.presentation?.audienceZh, event.presentation?.productsZh].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  return typeof event.scope === "string" ? event.scope.trim() : "";
}

async function openResetFeed(target, request) {
  const data = await request(`${OPEN_API_ROOT}/${target.openApiSlug}/recent`);
  if (!data || !Array.isArray(data.events)) throw Error("开放接口返回格式异常");
  const events = data.events.flatMap((event) => {
    const posts = Array.isArray(event.posts) ? event.posts : [];
    const primary = posts[0];
    const sourceUrl = primary?.url || event.url;
    if (!sourceUrl) return [];
    const kind = event.type === "reset_credit" ? "reset_card" : "reset";
    const status = event.status === "confirmed" ? "effective" : event.status === "estimated" ? "estimated" : "announced";
    return [
      {
        id: String(event.id),
        targetId: target.id,
        author: primary?.author ?? target.handle,
        kind,
        status,
        announcedAt: primary?.publishedAt ?? event.confirmedAt ?? event.createdAt,
        effectiveAt: event.confirmedAt ?? null,
        expectedAt: event.schedule?.through ?? event.schedule?.from ?? null,
        scheduleLabel: event.schedule?.label ?? null,
        scope: formatOpenScope(event),
        title: event.title ?? "",
        original: primary?.fullOriginalText ?? primary?.originalText ?? "",
        translation: primary?.fullText ?? primary?.text ?? event.title ?? "",
        sourceUrl,
        posts: posts.map((p) => ({
          id: String(p.id),
          author: p.author,
          publishedAt: p.publishedAt,
          stage: p.stage ?? "",
          text: p.fullText ?? p.text ?? "",
          originalText: p.fullOriginalText ?? p.originalText ?? "",
          url: p.url,
        })),
      },
    ];
  });
  return {
    events,
    outage: data.outage ?? null,
    monitor: data.monitor ?? null,
    latestActivity: Array.isArray(data.activities) && data.activities.length ? data.activities[0] : null,
  };
}

export async function welfareNews(
  previous,
  {
    request = fetchSource,
    token = process.env.RESOURCE_X_BEARER_TOKEN,
    translationKey = process.env.RESOURCE_DEEPL_KEY,
    openFeed = process.env.RESOURCE_OFFICIAL_ONLY !== "true",
  } = {},
) {
  const now = new Date().toISOString();
  const checked = { ...previous.checked };
  const outages = { ...previous.outages };
  const monitors = { ...previous.monitors };
  const latestActivity = { ...previous.latestActivity };
  const cached = new Map((previous.events ?? []).map((e) => [String(e.id), e]));
  let { cursor, xCheckedAt, openCheckedAt } = previous;
  let openSuccess = 0;

  function merge(events) {
    for (const e of events) {
      const key = String(e.id);
      const old = cached.get(key);
      cached.set(key, {
        ...(old ?? {}),
        ...e,
        translation: e.translation || (old?.original === e.original ? old?.translation : undefined),
        original: e.original || old?.original,
      });
    }
  }

  try {
    const records = resetNowEvents(await request(resetUrl));
    merge(records);
    checked.resetnow = now;
    console.log("announcements ResetNow", records.length);
  } catch (error) {
    console.warn("announcements ResetNow", error.message);
  }

  if (openFeed) {
    for (const target of RESET_TARGETS) {
      try {
        const res = await openResetFeed(target, request);
        merge(res.events);
        outages[target.id] = res.outage;
        if (res.monitor) monitors[target.id] = res.monitor;
        if (res.latestActivity) latestActivity[target.id] = res.latestActivity;
        openCheckedAt = now;
        openSuccess++;
      } catch (e) {
        console.warn("announcements open", target.id, e.message);
      }
    }
  }

  for (const [id, site] of Object.entries(statusSites)) {
    try {
      merge(await statusEvents(id, site, request));
      checked[id] = now;
    } catch (e) {
      console.warn("announcements", id, e.message);
    }
  }

  if (token) {
    try {
      const batch = await recentPosts(previous, token, request);
      merge(batch.events);
      cursor = batch.cursor;
      xCheckedAt = now;
    } catch (e) {
      console.warn("announcements X", e.message);
    }
  }

  if (!openSuccess && !Object.values(checked).includes(now) && xCheckedAt !== now) {
    throw Error("本轮未成功读取公告来源");
  }

  const events = [...cached.values()].sort((a, b) => b.announcedAt.localeCompare(a.announcedAt)).slice(0, 2000);
  if (translationKey) {
    const pending = [];
    let bytes = 0;
    for (const e of events) {
      if (e.translation || !e.original || /^zh\b/i.test(e.lang ?? "") || /^[\p{Script=Han}\s\p{P}]+$/u.test(e.original)) continue;
      const size = Buffer.byteLength(JSON.stringify(e.original));
      if (size > 120000) continue;
      if (bytes + size > 120000 || pending.length === 25) break;
      bytes += size;
      pending.push(e);
    }
    if (pending.length) {
      try {
        const host = translationKey.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
        const { translations } = await request("https://" + host + "/v2/translate", {
          method: "POST",
          headers: { Authorization: "DeepL-Auth-Key " + translationKey, "Content-Type": "application/json" },
          body: JSON.stringify({ target_lang: "ZH-HANS", text: pending.map((e) => e.original) }),
        });
        if (!Array.isArray(translations) || translations.length !== pending.length || translations.some((t) => !t?.text)) {
          throw Error("译文不完整");
        }
        translations.forEach((t, i) => {
          pending[i].translation = t.text;
        });
      } catch (e) {
        console.warn("announcements translation", e.message);
      }
    }
  }

  return { events, checked, xCheckedAt, openCheckedAt, outages, monitors, latestActivity, cursor };
}
