import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
// The standalone Node sync command is plain JavaScript.
// @ts-expect-error The command has no TypeScript declaration.
import { refresh } from "../../../modules/resources/sync.mjs";
import { chromium, expect, webkit } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("Skill 目录从内置数据、旧缓存和同步快照中排除已下线的取数条目", async () => {
  const seed = JSON.parse(await readFile(new URL("../../../modules/resources/data/skills.json", import.meta.url), "utf8"));
  const removed = seed.items.find((item: { slug: string }) => item.slug === "aikuaixun");
  const kept = seed.items.find((item: { slug: string }) => item.slug === "anthropic-artifacts");
  const dir = await mkdtemp(join(tmpdir(), "aihot-skill-removal-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      for (const file of [null, "skills.json", "skills-official.json"]) {
        if (file) await writeFile(join(dir, file), JSON.stringify({ ...seed, items: [removed, kept] }));
        await visit(page, web.origin + "/skills");
        const count = file ? 1 : seed.items.length - 1;
        await expect(page.getByRole("status").filter({ hasText: "项资源" })).toHaveText(`${count} / ${count} 项资源`);
        await expect(page.getByRole("heading", { name: kept.name })).toBeVisible();
        await expect(page.getByRole("heading", { name: removed.name })).toHaveCount(0);
        await page.getByRole("searchbox", { name: "搜索 Skill" }).fill(removed.name);
        await expect(page.getByRole("status").filter({ hasText: "项资源" })).toHaveText(`0 / ${count} 项资源`);
      }
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});

test("首页三榜共用首屏数据，Skill 快照更新和新闻榜暂时不可用都可独立显示", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-home-ranks-"));
  const save = (repo: string) => writeFile(join(dir, "skills-official.json"), JSON.stringify({ board: {
    date: "2026-12-03", rows: [{ repo, stars: 12345 }],
  } }));
  await save("demo/first");
  let reads = 0, unavailable = false, customized = false;
  const web = await startWebServer(fakeApi((url, res) => {
    if (url.pathname === "/api/site/timeline") return { cards: [], filters: { channel: "all", category: null, tag: null }, nextCursor: null, dayCounts: {}, hot: [] };
    if (url.pathname === "/api/site/home-rankings") {
      reads++;
      if (unavailable) { res.statusCode = 503; return {}; }
      return { companies: [{ name: "示例公司", slug: "sample", count: 6, previous: 3 }], tags: [
        { tag: "部署/工程", name: "部署/工程", count: 5 }, { tag: "Agent", name: "Agent", count: 4 },
      ], panel: customized ? { title: "精选话题", limit: 1, tabs: ["话题热度", "Skill 榜"], defaultTab: "话题热度",
        side: { mode: "高产信源", title: "信源周榜", limit: 1 } } : undefined,
        sideRows: customized ? [{ articleId: "source-latest", title: "示例信源", note: "近七天 3 篇" }] : [] };
    }
  }), { RESOURCE_CACHE_DIR: dir });
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await visit(page, web.origin);
      const panel = page.getByRole("region", { name: "精选榜单" });
      await expect(panel.getByRole("link", { name: "示例公司" })).toHaveAttribute("href", "/topics/sample");
      const firstReads = reads;
      await panel.getByRole("button", { name: "话题热度" }).click();
      await expect(panel.getByRole("link", { name: "部署/工程" })).toHaveAttribute("href", "/all?tag=" + encodeURIComponent("部署/工程"));
      await panel.getByRole("button", { name: "Skill 榜" }).click();
      await expect(panel.getByRole("link", { name: "demo/first" })).toBeVisible();
      assert.equal(reads, firstReads);
      customized = true;
      const nextVisitor = await browser.newPage();
      await visit(nextVisitor, web.origin);
      const changed = nextVisitor.getByRole("region", { name: "精选话题" });
      await expect(changed.getByRole("button", { name: "本周关注" })).toHaveCount(0);
      await expect(changed.getByRole("button", { name: "话题热度" })).toHaveAttribute("aria-pressed", "true");
      await expect(changed.getByRole("listitem")).toHaveCount(1);
      const side = nextVisitor.getByRole("region", { name: "信源周榜" });
      await expect(side.getByRole("link", { name: "示例信源 · 阅读最新精选" })).toHaveAttribute("href", "/items/source-latest");
      await expect(side.getByText("近七天 3 篇")).toBeVisible();
      await nextVisitor.setViewportSize({ width: 800, height: 900 });
      await expect(side).toBeHidden();
      await expect(changed).toBeVisible();
      await nextVisitor.setViewportSize({ width: 390, height: 844 });
      await expect(changed).toBeHidden();
      unavailable = true;
      await save("demo/second");
      const res = await fetch(web.origin);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /榜单数据暂时无法加载/);
      assert.match(html, /demo\/second/);
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});

test("a running resource page picks up a validated change and keeps it after a partial fetch", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-resource-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  let title = "Local tool";
  const source = async () => `<rss><channel><item><title>${title}</title><link>https://ollama.com/blog/local-tool</link><pubDate>Tue, 01 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
  const page = async () => {
    const response = await fetch(web.origin + "/tools");
    assert.equal(response.status, 200);
    return response.text();
  };
  try {
    assert.match(await page(), /初始收录于/);
    assert.equal(await refresh("tools", dir, source), "updated");
    assert.match(await page(), /Local tool/);
    title = "Updated local tool";
    assert.equal(await refresh("tools", dir, source), "updated");
    const saved = await readFile(join(dir, "tools-official.json"), "utf8");
    assert.equal(await refresh("tools", dir, source), "unchanged");
    await assert.rejects(refresh("tools", dir, async () => "<rss/>"));
    assert.equal(await readFile(join(dir, "tools-official.json"), "utf8"), saved);
    assert.match(await page(), /Updated local tool/);
  } finally {
    await web.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("模型榜首采后显示官方成绩，明细同步失败保留缓存，参考榜仍可访问", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-epoch-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  const scores = "Model,Display name,eci,eci_ci_low,eci_ci_high,Organization,Country (of organization),date,Accessibility group\nm,Test Epoch,101,99,103,Lab,China,2026-01-01,Open weights";
  const results = "Model,benchmark,model_version,performance,source\nm,Test suite,v1,0.75,Lab";
  const get = async (url: string) => url.endsWith("scores.csv") ? scores : results;
  const page = async (path: string) => {
    const response = await fetch(web.origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  try {
    assert.match(await page("/leaderboard"), /评分取自公开评测汇总榜/);
    assert.equal(await refresh("epoch", dir, get), "updated");
    assert.match(await page("/leaderboard"), /Test Epoch/);
    assert.match(await page("/leaderboard/epoch/bQ"), /Test suite/);
    assert.equal(await refresh("epoch", dir, get), "unchanged");
    await assert.rejects(refresh("epoch", dir, async (url: string) => url.endsWith("scores.csv") ? scores : "<html>503</html>"));
    assert.match(await page("/leaderboard/epoch/bQ"), /0\.75/);
    assert.equal((await fetch(web.origin + "/leaderboard/epoch/missing")).status, 404);
    assert.match(await page("/leaderboard?board=reference"), /评分取自公开评测汇总榜/);
  } finally {
    await web.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("福利卡册随共享目录更新，合并同一产品并从卡册移除过期活动", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-album-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  const seed = JSON.parse(await readFile(new URL("../../../modules/resources/data/monitor.json", import.meta.url), "utf8"));
  const offer = { ...seed.offers[0], product: "Test Product", expiresOn: null };
  const first = { ...offer, id: "one", headline: "Activity one" };
  const second = { ...offer, id: "two", headline: "Activity two" };
  const expired = { ...offer, id: "old", expiresOn: "2000-01-01" };
  const save = (offers: typeof offer[]) => writeFile(join(dir, "monitor.json"), JSON.stringify({ ...seed, offers }));
  async function page() {
    const response = await fetch(web.origin + "/monitor");
    assert.equal(response.status, 200);
    return response.text();
  }
  try {
    await save([first, second, expired]);
    const html = await page();
    assert.equal(html.match(/>Test Product<\/h3>/g)?.length, 1);
    for (const id of ["one", "two"]) {
      assert.ok(html.includes('href="#offer-' + id + '"'));
      assert.ok(html.includes('id="offer-' + id + '"'));
    }
    assert.ok(!html.includes('href="#offer-old"'));
    assert.ok(html.includes('id="offer-old"'));
    await save([second]);
    const next = await page();
    assert.ok(next.includes('href="#offer-two"'));
    assert.ok(!next.includes('href="#offer-one"'));
  } finally {
    await web.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

for (const engine of [chromium, webkit]) test(`${engine.name()} 福利卡册来源入口、领取撤销、组合筛选及跨日刷新`, async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-claim-filter-"));
  const seed = JSON.parse(await readFile(new URL("../../../modules/resources/data/monitor.json", import.meta.url), "utf8"));
  const offer = { ...seed.offers[0], product: "示例产品", group: "daily", expiresOn: null };
  const daily = { ...offer, id: "daily-test", headline: "示例每日", available: true, api: true, models: [], url: "https://vendor.example/pricing" };
  const monthly = { ...offer, id: "monthly-test", headline: "示例每月", group: "monthly", url: "https://vendor.example/redeem" };
  const expired = { ...offer, id: "expired-test", headline: "示例已截止", expiresOn: "2020-01-01" };
  await writeFile(join(dir, "monitor.json"), JSON.stringify({ ...seed, offers: [monthly, expired] }));
  await writeFile(join(dir, "quotas-official.json"), JSON.stringify({ offers: [daily] }));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: engine === chromium ? 1280 : 390, height: 844 } });
      await page.clock.install({ time: new Date("2026-12-03T15:55:00Z") });
      await visit(page, web.origin + "/monitor");
      const album = page.getByRole("region", { name: "我的福利卡册" });
      const filter = page.getByRole("button", { name: "仅看本周期未标记" });
      const dailyEntry = page.locator("#offer-daily-test");
      const monthEntry = page.locator("#offer-monthly-test");
      await expect(album.getByRole("link", { name: "查看官方额度说明 · 示例每日" })).toHaveAttribute("href", daily.url);
      await expect(album.getByRole("link", { name: "去领取 · 示例每月" })).toHaveAttribute("href", monthly.url);
      await album.getByRole("button", { name: "标记已领 · 示例每日" }).click();
      await expect(dailyEntry.getByRole("button", { name: "已标记领取" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("每日额度未标记 0 / 1 项")).toBeVisible();
      await page.reload();
      await album.getByRole("button", { name: "撤销标记 · 示例每日" }).click();
      await expect(dailyEntry.getByRole("button", { name: "标记已领" })).toHaveAttribute("aria-pressed", "false");
      await monthEntry.getByRole("button", { name: "标记已领" }).click();
      await expect(album.getByRole("button", { name: "撤销标记 · 示例每月" })).toBeVisible();
      await filter.click();
      await expect(monthEntry).toHaveCount(0);
      await expect(page.locator("#offer-expired-test")).toHaveCount(0);
      await page.getByRole("button", { name: "仅看厂商直采" }).click();
      await album.getByRole("button", { name: "标记已领 · 示例每日" }).click();
      await expect(album).toHaveCount(0);
      await expect(page.getByText("0 / 3 项福利")).toBeVisible();
      await page.clock.fastForward(6 * 60 * 1000);
      await expect(album.getByRole("button", { name: "标记已领 · 示例每日" })).toBeVisible();
      await page.getByRole("button", { name: "仅看厂商直采" }).click();
      await expect(monthEntry).toHaveCount(0);
      await filter.click();
      await expect(monthEntry.getByRole("button", { name: "已标记领取" })).toBeVisible();
      await expect(page.getByText("本月领取明细 · 2 笔标记")).toBeVisible();
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true, force: true }); }
});

test("活动日历首采覆盖参考日期；主办方撤回时间后，旧日期不会重新出现", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-calendar-"));
  const seed = JSON.parse(await readFile(new URL("../../../modules/resources/data/events.json", import.meta.url), "utf8"));
  const event = { ...seed.items[0], id: "icml-2027", name: "Calendar Test", deadline: "2027-01-02" };
  await writeFile(join(dir, "events.json"), JSON.stringify({ ...seed, items: [event] }));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  const page = async () => {
    const r = await fetch(web.origin + "/events");
    assert.equal(r.status, 200);
    return r.text();
  };
  try {
    assert.match(await page(), /2027-01-02/);
    const at = "2027-01-23T11:59:59.000Z";
    const row = { id: event.id, at, url: "https://icml.cc/Conferences/2027/Dates", checked: "2026-12-03" };
    const file = join(dir, "deadlines-official.json");
    await writeFile(file, JSON.stringify({ items: [row] }));
    const html = await page();
    assert.ok(html.includes('datetime="' + at + '"') || html.includes('dateTime="' + at + '"'));
    assert.match(html, /完整论文截止/);
    assert.doesNotMatch(html, /投稿截止参考日期/);
    await writeFile(file, JSON.stringify({ items: [{ ...row, at: null }] }));
    assert.match(await page(), /主办方暂未公布/);
  } finally {
    await web.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test("下载目录升级合并新增仓库，保留已有直采记录并发布新提交号", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-downloads-"));
  const old = { id: "owner/old", downloads: 10000, direct: true, files: [], tiers: [] };
  const sha = "f".repeat(40);
  const name = "tencent/Tencent-Yuanbao-Reranker-v1.5-2B";
  const get = async (url: string) => {
    if (url.includes("/api/models?filter=")) return [{ id: name }];
    if (!url.includes("/" + name + "?")) throw Object.assign(Error("rate limited"), { status: 429 });
    return { id: name, sha, private: false, likes: 2, downloads: 40, gated: false, tags: [],
      siblings: [{ rfilename: "weight.gguf", size: 12345 }] };
  };
  try {
    const file = join(dir, "downloads-official.json");
    await writeFile(file, JSON.stringify({ items: [old] }));
    assert.equal(await refresh("downloads", dir, get), "updated");
    const snapshot = JSON.parse(await readFile(file, "utf8"));
    assert.deepEqual(snapshot.items.find((r: { id: string }) => r.id === old.id), old);
    assert.equal(snapshot.items.find((r: { id: string }) => r.id === name).revision, sha);
    assert.equal(new Set(snapshot.items.map((r: { id: string }) => r.id)).size, snapshot.items.length);
    assert.ok(snapshot.items.some((r: { id: string }) => r.id === "tencent/Tencent-Yuanbao-Reranker-v1.5-0.4B"));
    assert.equal(await refresh("downloads", dir, get), "unchanged");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
