import { localizeCatalog } from "./localize.mjs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import seedMonitor from "./data/monitor.json" with { type: "json" };

import { collectOfficial, directCatalogs } from "./official.mjs";
import { fetchFreeTokens } from "./free-tokens-source.mjs";

const origin = "https://hot.foxnan.com";
const s = z.string(), n = z.number(), b = z.boolean(), strings = z.array(s);
const url = z.url({ protocol: /^https?$/ });
const slug = s.regex(/^[a-zA-Z0-9][\w.-]*$/);
const target = z.object({ id: slug, product: s, vendor: s, handle: s });
const offer = z.object({ id: s, product: s, headline: s, terms: strings, valueLabel: s, verifyDate: s, url, expiresAt: s.nullable() });
const event = z.object({ id: n, targetId: s, kind: s, status: s, announcedAt: s, effectiveAt: s.nullable(), expectedAt: s.nullable(), sourceUrl: url });
const prices = { priceCache: n.nullable(), priceInput: n.nullable(), priceOutput: n.nullable() };
const row = z.object({ rank: n, slug, name: s, vendor: s, releasedOn: s.nullable(), evals: n, coverage: n, ...prices, score: n, isOpen: b, isCn: b, contextText: s.nullable() });
const detail = z.object({ slug, name: s, vendor: s, overallRank: n.nullable(), contextText: s.nullable(), ...prices, refInput: s.nullable(), refOutput: s.nullable(), fetchedAt: s, comparable: n, isOpen: b, evals: n,
  capability: z.array(z.object({ key: s, label: s, score: n.nullable(), rank: n.nullable(), evals: n, coverage: n })),
  evaluations: z.array(z.object({ group: s, name: s, org: s, raw: s, converted: n.nullable(), modelKey: s, sourceUrl: url.nullable(), fetchedAt: s })),
});
const methods = z.object({ groups: z.array(z.object({ key: s, weightPct: n, items: z.array(z.object({ name: s, org: s, status: s })) })).min(1), active: z.array(z.object({ domain: s, evaluation: s, source: s, models: n, a: n, b: n })).min(1) });

export function decode(html, route) {
  const match = html.match(/streamController\.enqueue\(("(?:\\.|[^"\\])*")\)/);
  if (!match) throw Error("公开页面缺少路由数据");
  const table = JSON.parse(JSON.parse(match[1]));
  const memo = new Map();
  function expand(index) {
    if (memo.has(index)) return memo.get(index);
    const value = table[index];
    const out = Array.isArray(value) ? value.map(expand) : value && typeof value === "object" ?
      Object.fromEntries(Object.entries(value).map(([key, ref]) => [table[Number(key.slice(1))], expand(ref)])) : value ?? null;
    memo.set(index, out);
    return out;
  }
  const routes = expand(0).loaderData;
  const key = Object.keys(routes).find(k => k === "routes/" + route || k.endsWith("/routes/" + route));
  if (!key || !routes[key] || routes[key].error) throw Error("无有效路由数据 " + route);
  return routes[key];
}

async function fetchRoute(path, route) {
  await delay(250);
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(30000), redirect: "error", headers: { "User-Agent": "AIHOT-ResourceSync/1.0" } });
  if (!response.ok) throw Error(path + " HTTP " + response.status);
  return decode(await response.text(), route);
}

function checkRows(rows, expected, key) {
  if (!rows.length || rows.length !== expected || new Set(rows.map(r => r[key])).size !== rows.length)
    throw Error("条目不完整或标识重复：" + rows.length + "/" + expected);
}

async function fetchText(address) {
  const response = await fetch(address, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "AIHOT-ResourceSync/1.0" } });
  if (!response.ok) throw Error(address + " HTTP " + response.status);
  return response.text();
}

async function monitor(get) {
  const reader = get === fetchRoute ? fetchText : get;
  const { updatedAt, offers } = await fetchFreeTokens(reader);
  return { lastCheckedAt: updatedAt, targets: seedMonitor.targets, events: seedMonitor.events, offers };
}

async function leaderboard(get) {
  const page = await get("/leaderboard", "leaderboard");
  const totals = z.object({ ranked: n, reviewed: n, orgs: n, models: n }).parse(page.totals);
  const dimensions = page.dimensions.map(d => {
    const rows = z.array(row).parse(d.rows);
    checkRows(rows, d.snapshot.rowCount, "slug");
    if (!d.snapshot.ok) throw Error("榜单快照不完整");
    return { key: s.parse(d.key), label: s.parse(d.label), fetchedAt: s.parse(d.snapshot.fetchedAt), rows };
  });
  if (!dimensions.some(d => d.key === "overall")) throw Error("缺少综合榜");
  const rules = methods.parse(await get("/leaderboard/sources", "sources"));
  const models = [];
  for (const id of new Set(dimensions.flatMap(d => d.rows.map(r => r.slug)))) {
    const { isOpen, ...model } = detail.parse(await get("/leaderboard/" + encodeURIComponent(id), "model"));
    if (model.slug !== id) throw Error("模型详情不匹配 " + id);
    models.push({ ...model, open: isOpen });
  }
  return { totals, dimensions, models, methods: rules };
}

export const catalogs = [...Object.keys(directCatalogs), "monitor", "leaderboard"];

export async function refresh(name, dir, get) {
  const direct = Object.hasOwn(directCatalogs, name);
  const file = join(dir, name + (direct ? "-official.json" : ".json"));
  const previous = await cached(file);
  if (direct) {
    const baseline = previous ?? await cached(join(dir, name + ".json")) ?? directCatalogs[name];
    if (name === "downloads") {
      const seed = directCatalogs.downloads;
      let items = baseline.items;
      if (baseline !== seed && baseline.seedVersion !== seed.importedAt) {
        const ids = new Set(items.map(r => r.id.toLowerCase()));
        items = [...items, ...seed.items.filter(r => !ids.has(r.id.toLowerCase()))];
      }
      const data = await collectOfficial(name, { items }, get);
      return publish(file, previous, { ...data, seedVersion: seed.importedAt });
    }
    const next = await collectOfficial(name, baseline, get);
    return publish(file, previous, await localizeCatalog(name,next,baseline));
  }
  get ??= fetchRoute;
  let content;
  if (name === "monitor") content = await monitor(get);
  else if (name === "leaderboard") content = await leaderboard(get);
  else throw Error("未知资源栏目 " + name);
  return publish(file, previous, { source: origin + "/" + name, ...content });
}

async function cached(file) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (e) { if (e.code !== "ENOENT" && !(e instanceof SyntaxError)) throw e; }
}

async function publish(file, previous, next) {
  const { importedAt, ...last } = previous ?? {};
  if (JSON.stringify(last) === JSON.stringify(next)) return "unchanged";
  const tmp = file + "." + randomUUID() + ".tmp";
  await writeFile(tmp, JSON.stringify({ ...next, importedAt: new Date().toISOString() }));
  await rename(tmp, file);
  return "updated";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.env.RESOURCE_CACHE_DIR || "/data";
  await mkdir(dir, { recursive: true });
  const scheduled = process.env.RESOURCE_OFFICIAL_ONLY === "true" ? Object.keys(directCatalogs) : catalogs;
  let tick = 0;
  do {
    let failed = false;
    const due = tick % 24 === 0 ? scheduled : ["announcements"];
    for (const name of due) {
      try { console.log(new Date().toISOString(), name, await refresh(name, dir)); }
      catch (e) { failed = true; console.error(new Date().toISOString(), name, "failed", String(e.message).slice(0, 600)); }
    }
    if (process.argv.includes("--once")) { process.exitCode = failed ? 1 : 0; break; }
    tick++;
    await delay(15 * 60 * 1000);
  } while (true);
}
