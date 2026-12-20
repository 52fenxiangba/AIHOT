import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("跨目录搜索按命中排序、支持分类翻页并读取更新后的快照", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-search-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const save = (key: string, items: unknown[]) => writeFile(join(dir, key + "-official.json"), JSON.stringify({ items }));
    const tools = [{ name: "Atlas", slug: "atlas", homepage: "https://example.org/", aliases: [] }];
    await Promise.all([save("tools", tools), save("events", [{ name: "开发者大会", location: "上海", aliases: ["Atlas"], startDate: "2026-12-03" }]),
      save("downloads", [{ name: "Atlas 7B", id: "org/atlas" }]),
      save("projects", Array.from({ length: 21 }, (_, i) => ({ name: "Atlas Repo " + i, repo: "org/" + i, slug: "a-" + i })))]);
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await visit(page, web.origin + "/resource-search");
      await page.getByLabel("资源关键词").fill("ATLAS");
      await page.getByRole("button", { name: "搜索资源" }).click();
      await expect(page.locator("main li a").first()).toHaveText("Atlas");
      await expect(page.getByRole("link", { name: "全部（24）" })).toBeVisible();
      await page.getByRole("link", { name: "项目（21）" }).click();
      await expect(page).toHaveURL(/group=projects/);
      await page.getByRole("link", { name: "下一页" }).click();
      await expect(page).toHaveURL(/page=2/);
      await page.reload();
      await expect(page.locator("main li a")).toHaveCount(1);
      await page.getByRole("link", { name: "工具（1）" }).click();
      await expect(page).toHaveURL(/group=tools/);
      const searchUrl = page.url();
      await page.getByRole("link",{name:"追踪这个关键词"}).click();
      await expect(page.locator("main li")).toHaveCount(24);
      await page.getByLabel("追踪关键词").fill("Repo");
      await page.getByRole("button",{name:"添加关键词"}).click();
      await expect(page.locator("main li")).toHaveCount(24);
      await page.getByRole("button",{name:"保存当前组合"}).click();
      await page.getByLabel("资源类型").selectOption("tools");
      await page.getByRole("button",{name:"将全部匹配项标为已读"}).click();
      await page.getByLabel("仅未读").check();
      await expect(page.locator("main li")).toHaveCount(0);
      await save("tools",[...tools,{...tools[0],slug:"atlas-new",name:"Atlas Next"}]);
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await expect(page.locator("main li")).toContainText("Atlas Next");
      await page.goto(web.origin+"/resource-watch");
      await page.getByRole("link",{name:"打开已保存组合"}).click();
      await expect(page.locator("main li")).toHaveCount(25);
      await page.goto(searchUrl);
      await save("tools", []);
      await page.reload();
      await expect(page.getByText("此范围内没有匹配的资源。")).toBeVisible();
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});
