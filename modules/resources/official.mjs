import { setTimeout as delay } from "node:timers/promises";
import { XMLParser } from "fast-xml-parser";
import { ggufVariants } from "./weight-files.ts";
import { z } from "zod";
import projects from "./data/projects.json" with { type: "json" };
import downloads from "./data/downloads.json" with { type: "json" };
import tools from "./data/tools.json" with { type: "json" };

import skills from "./data/skills.json" with { type: "json" };
import { skillCatalog } from "./skill-sources.mjs";

import events from "./data/events.json" with { type: "json" };
import { conferenceDeadlines } from "./conference-deadlines.mjs";
import { eventCatalog } from "./event-sources.mjs";

import { quotaCatalog } from "./quota-sources.mjs";

import { epochCatalog } from "./epoch.mjs";

import { welfareNews } from "./welfare-news.mjs";
import { modelPrices } from "./model-prices.mjs";
import prices from "./data/prices.json" with { type: "json" };

export const directCatalogs = { prices, announcements: { events: [], checked: {} }, deadlines: { items: [] }, epoch: { items: [] }, quotas: { offers: [] }, events, skills, projects, downloads, tools };
const repoId = z.string().regex(/^[\w.-]+\/[\w.-]+$/).refine(x => x.split("/").every(part => part !== "." && part !== ".."));
const count = z.number().int().nonnegative();
const github = z.object({ private: z.literal(false), full_name: repoId, name: z.string().min(1), stargazers_count: count,
  description: z.string().nullish(), topics: z.array(z.string()).optional(), forks_count: count.optional(), created_at: z.iso.datetime().optional(),
  language: z.string().nullable(), license: z.object({ spdx_id: z.string().nullable() }).nullable(), homepage: z.string().nullable(),
  archived: z.boolean(), pushed_at: z.iso.datetime(), html_url: z.url({ hostname: /^github\.com$/, protocol: /^https$/ }) });
const modelInfo = z.object({ id: repoId, sha: z.string().regex(/^[0-9a-f]{40}$/i).optional(), private: z.literal(false), likes: count, downloads: count, gated: z.union([z.boolean(), z.enum(["auto", "manual"])]),
  pipeline_tag: z.string().optional(), tags: z.array(z.string()), cardData: z.object({ base_model: z.union([z.string(), z.array(z.string())]).nullish(), license: z.union([z.string(), z.array(z.string())]).nullish() }).nullish(),
  siblings: z.array(z.object({ rfilename: z.string().min(1), size: count.optional() })).min(1) });

async function request(address, xml = false) {
  const headers = { "User-Agent": "AIHOT-resource-sync/2" };
  if (new URL(address).origin === "https://api.github.com" && process.env.RESOURCE_GITHUB_TOKEN)
    headers.Authorization = "Bearer " + process.env.RESOURCE_GITHUB_TOKEN;
  const response = await fetch(address, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Object.assign(Error("HTTP " + response.status), { status: response.status });
  return xml ? response.text() : response.json();
}

function webUrl(value) {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}

function projectRow(payload, old) {
  const r = github.parse(payload);
  const stats = { stars: r.stargazers_count, language: r.language, license: r.license?.spdx_id ?? null, homepage: webUrl(r.homepage), repoUrl: r.html_url, archived: r.archived, pushedAt: r.pushed_at };
  const details = { description: r.description ?? null, topics: [...new Set(r.topics ?? [])].sort(), forks: r.forks_count ?? null, createdAt: r.created_at ?? null };
  const same = old?.direct && Object.entries(stats).every(([k, v]) => old[k] === v) &&
    old.description === details.description && old.forks === details.forks && old.createdAt === details.createdAt &&
    JSON.stringify(old.topics) === JSON.stringify(details.topics);
  return { slug: old?.slug ?? "gh-" + Buffer.from(r.full_name.toLowerCase()).toString("hex"), name: old?.name ?? r.name,
    category: old?.category ?? "other", repo: r.full_name, ...stats, ...details, statsAt: same ? old.statsAt : new Date().toISOString(), direct: true };
}

function modelRow(payload, old) {
  const m = modelInfo.parse(payload);
  const files = m.siblings.filter(f => /\.(gguf|safetensors|bin|onnx|ggml|pth|ckpt|pt|tflite)$/i.test(f.rfilename)).map(f => ({ n: f.rfilename, s: count.parse(f.size) }));
  const tiers = ggufVariants(files).map(v => ({ tag: v.name, bytes: v.bytes }));
  const base = m.cardData?.base_model, license = m.cardData?.license;
  return { id: m.id, name: m.id.split("/")[1], author: m.id.split("/")[0], kind: old?.kind ?? "unclassified",
    base: Array.isArray(base) ? base.join(", ") : base ?? null, license: Array.isArray(license) ? license.join(", ") : license ?? m.tags.find(t => t.startsWith("license:"))?.slice(8) ?? null,
    pipeline: m.pipeline_tag ?? null, vendor: old?.vendor ?? null, gated: !!m.gated, likes: m.likes, downloads: m.downloads,
    totalBytes: files.reduce((sum, f) => sum + f.s, 0), fileCount: files.length, files, tiers, revision: m.sha, direct: true };
}

const feeds = [
  { name: "Ollama", url: "https://ollama.com/blog/rss.xml", hosts: ["ollama.com"] },
  { name: "GitHub Copilot", url: "https://github.blog/changelog/feed/", hosts: ["github.blog", "blog.github.com"], filter: /copilot/i },
  { name: "Google AI", url: "https://blog.google/innovation-and-ai/technology/ai/rss/", hosts: ["blog.google"] },
];
async function vendorNews(previous, get) {
  const xml = new XMLParser({ ignoreAttributes: true, processEntities: false });
  const notices = [];
  let success = 0;
  for (const feed of feeds) {
    try {
      const channel = xml.parse(await get(feed.url, true)).rss?.channel;
      if (!channel?.item) throw Error("缺少 RSS 条目");
      const rows = Array.isArray(channel.item) ? channel.item : [channel.item];
      const articles = rows.flatMap(row => {
        const link = webUrl(row.link), time = Date.parse(row.pubDate);
        if (!link || !feed.hosts.includes(new URL(link).hostname) || typeof row.title !== "string" || !Number.isFinite(time)) return [];
        return [{ vendor: feed.name, title: row.title.trim(), url: link, date: new Date(time).toISOString() }];
      });
      if (!articles.length) throw Error("缺少有效官网文章");
      notices.push(...articles.filter(a => !feed.filter || feed.filter.test(a.title)).sort((a,b) => b.date.localeCompare(a.date)).slice(0,3));
      success++;
    } catch (e) {
      console.warn("tools", feed.name, "failed", e.message);
      notices.push(...(previous.notices ?? []).filter(a => a.vendor === feed.name));
    }
  }
  if (!success) throw Error("所有厂商订阅均未成功");
  return { source: "vendor-feeds", items: previous.items, notices: notices.sort((a,b) => b.date.localeCompare(a.date)) };
}

export async function collectOfficial(name, previous, get = request) {
  if (name === "prices") return modelPrices(previous, get);
  if (name === "announcements") return welfareNews(previous, get === request ? {} : { request: get });
  if (name === "epoch") return epochCatalog(get);
  if (name === "quotas") return quotaCatalog(previous, get);
  if (name === "deadlines") return conferenceDeadlines(events.items, previous, get);
  if (name === "events") return eventCatalog(previous, get);
  if (name === "skills") return skillCatalog(previous, get);
  if (name === "tools") return vendorNews(previous, get);
  const gh = name === "projects", key = gh ? "repo" : "id";
  const saved = new Map(previous.items.map(item => [item[key].toLowerCase(), item]));
  const queue = new Map();
  let success = 0, failures = 0, transient = 0;
  try {
    if (gh) {
      const found = await get("https://api.github.com/search/repositories?q=topic%3Allm+fork%3Afalse+archived%3Afalse&sort=stars&order=desc&per_page=20");
      for (const r of z.array(github).parse(found.items)) queue.set(r.full_name.toLowerCase(), r);
    } else {
      const found = await get("https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit=20");
      for (const r of z.array(z.object({ id: repoId })).parse(found)) queue.set(r.id.toLowerCase(), r.id);
    }
  } catch (e) { console.warn(name, "discovery failed", e.message); }
  // Vary the starting point so anonymous API limits cannot permanently strand the tail.
  const tracked = [...saved.entries()];
  const start = Math.floor(Date.now() / 21600000) % Math.max(tracked.length, 1);
  for (const [id, item] of [...tracked.slice(start), ...tracked.slice(0, start)]) {
    if (!queue.has(id)) queue.set(id, item[key]);
  }
  for (const [id, ref] of queue) {
    try {
      let payload = ref;
      if (typeof ref === "string") {
        const idPath = repoId.parse(ref).split("/").map(encodeURIComponent).join("/");
        await delay(150);
        payload = await get(gh ? "https://api.github.com/repos/" + idPath : "https://huggingface.co/api/models/" + idPath + "?blobs=true");
      }
      const old = saved.get(id);
      const row = gh ? projectRow(payload, old) : modelRow(payload, old);
      if (row[key].toLowerCase() !== id) saved.delete(id);
      saved.set(row[key].toLowerCase(), row);
      success++; transient = 0;
      if (gh) {
        row.release = old?.release;
        row.releaseHistory = old?.releaseHistory ?? (old?.release ? [old.release] : []);
        try {
          const data = await get("https://api.github.com/repos/" + row.repo + "/releases/latest");
          const release = z.object({ draft: z.literal(false), prerelease: z.literal(false), tag_name: z.string().min(1), published_at: z.iso.datetime() }).parse(data);
          row.release = { tag: release.tag_name, published: release.published_at };
          row.releaseHistory = [row.release, ...row.releaseHistory.filter(entry => entry.tag !== row.release.tag)]
            .sort((a,b) => b.published.localeCompare(a.published)).slice(0, 30);
        } catch (error) {
          if (error.status === 404) row.release = null;
          else {
            console.warn("projects release", id, String(error.message).slice(0,180));
            if (error.status === 403 || error.status === 429) break;
          }
        }
      }
    } catch (e) {
      failures++;
      if (failures <= 3) console.warn(name, id, String(e.message).slice(0,180));
      if (e.status === 429 || (gh && e.status === 403)) break;
      if ((e.name === "TimeoutError" || e.cause || e.status >= 500) && ++transient >= 3) break;
    }
  }
  console.log(name, "official", "read=" + success, "failed=" + failures, "queued=" + queue.size);
  if (!success) throw Error("未取得有效的一手数据，保留旧版");
  const items = [...saved.values()];
  if (!gh) items.sort((a,b) => b.downloads - a.downloads || a.id.localeCompare(b.id));
  return { source: gh ? "https://github.com/topics/llm" : "https://huggingface.co/models", items };
}
