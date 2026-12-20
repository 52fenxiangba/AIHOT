import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { fakeApi, feedItem, FIXTURE_AT, startWebServer, visit } from "./web-server.ts";

test("工具报道可展开，公告可对照原文，新闻原图失效后使用主题照片", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-batch48-"));
  const item = feedItem({ id: "photo", title: "工具发布", newsPicture: { cover: "/fail-cover", logo: "/fail-logo" } });
  const web = await startWebServer(fakeApi(url => {
    if (url.pathname === "/api/site/tool-coverage") return { cursor: { total: 5, recent: [{ id: item.id, title: item.title }] } };
    if (url.pathname === "/api/site/timeline") return { filters: { channel: "all" }, cards: [{ key: "photo", item, anchorAt: FIXTURE_AT, group: null }], nextCursor: null, dayCounts: {}, hot: null };
  }), { RESOURCE_CACHE_DIR: dir });
  try {
    const event = { id: "123", targetId: "codex", kind: "reset", status: "announced", announcedAt: "2026-12-03T01:00:00Z",
      effectiveAt: null, expectedAt: null, sourceUrl: "https://x.com/thsottiaux/status/123", original: "Codex limits will reset tomorrow.", translation: "Codex 额度将于明天重置。" };
    await writeFile(join(dir, "announcements-official.json"), JSON.stringify({ events: [event], checked: {}, xCheckedAt: event.announcedAt }));
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    try {
      const page = await browser.newPage();
      await visit(page, web.origin + "/tools");
      await page.getByText("本站报道 5 篇").click();
      await expect(page.getByRole("link", { name: item.title })).toHaveAttribute("href", "/items/photo");
      await visit(page, web.origin + "/monitor");
      await expect(page.locator("#announcements article").getByText(event.translation)).toBeVisible();
      await page.getByText("查看原文", { exact: true }).click();
      await expect(page.getByText(event.original)).toBeVisible();
      const requests: string[] = [];
      await page.route("**/api/site/items/*/picture", r => r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'}));
      await page.route("**/fail-*", async route => { requests.push(new URL(route.request().url()).pathname); await route.fulfill({ status: 404, body: "" }); });
      await visit(page, web.origin + "/");
      const box = page.locator('[data-item-id="photo"] [data-post-picture]');
      await box.scrollIntoViewIfNeeded();
      await expect(box.getByRole("img",{name:"主题配图"})).toBeVisible();
      await expect.poll(() => box.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect.poll(() => requests).toEqual(["/fail-cover"]);
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});
