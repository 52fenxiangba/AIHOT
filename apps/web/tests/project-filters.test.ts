import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("项目许可、星数和直采条件可组合，刷新读取新的仓库数据", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-projects-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const base = { category: "agent", language: "Go", archived: false, repo: "org/demo", license: "MIT", stars: 1000 };
    const rows = [
      { ...base, name: "直采", slug: "direct", direct: true, topics: ["local-inference"], description: "离线推理", forks: 0, createdAt: "2024-12-01T00:00:00Z" },
      { ...base, name: "旧缓存", slug: "old", release: { tag: "v1.2", published: "2026-12-01T12:00:00Z" } },
      { ...base, name: "未知许可", slug: "unknown", direct: true, license: "NOASSERTION", stars: 999, release: null },
    ];
    const save = () => writeFile(join(dir, "projects-official.json"), JSON.stringify({
      source: "https://github.com/", importedAt: "2026-12-03", items: rows,
    }));
    await save();
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await visit(page, web.origin + "/projects");
      const cards = page.locator("main li h2");
      const releaseState = page.getByLabel("正式版状态");
      await releaseState.selectOption("unknown");
      await expect(cards).toHaveText(["直采"]);
      await releaseState.selectOption("none");
      await expect(cards).toHaveText(["未知许可"]);
      await releaseState.selectOption("published");
      await page.getByLabel("搜索项目").fill("V1.2");
      await expect(cards).toHaveText(["旧缓存"]);
      await expect(page.getByText("v1.2 · 2026-12-01 UTC")).toBeVisible();
      await page.getByRole("button", { name: "清空筛选" }).click();
      await expect(cards).toHaveCount(3);
      await page.getByLabel("项目排序").selectOption("release");
      await expect(cards.first()).toHaveText("旧缓存");
      await cards.first().getByRole("link").click();
      await expect(page.getByRole("link", { name: "查看此版本发布说明" })).toHaveAttribute("href", "https://github.com/org/demo/releases/tag/v1.2");
      await visit(page, web.origin + "/projects");
      await page.getByLabel("项目排序").selectOption("forks");
      await expect(cards.first()).toHaveText("直采");
      for (const query of ["local-inference", "离线推理"]) {
        await page.getByLabel("搜索项目").fill(query);
        await expect(cards).toHaveText(["直采"]);
      }
      await page.getByRole("link", { name: "直采", exact: true }).click();
      await expect(page.getByText("离线推理", { exact: true })).toBeVisible();
      await expect(page.getByText("2024-12-01", { exact: true })).toBeVisible();
      await page.getByLabel("对比项目").selectOption("old");
      await page.getByRole("button", { name: "查看对比" }).click();
      const table = page.getByRole("table", { name: "项目资料对比" });
      await expect(table.getByRole("row", { name: "主要语言 Go Go" })).toBeVisible();
      await page.getByLabel("仅看差异").check();
      await page.getByRole("button", { name: "查看对比" }).click();
      await page.reload();
      await expect(table.getByText("主要语言")).toHaveCount(0);
      await expect(table.getByRole("row", { name: "Fork 数 0 未收录" })).toBeVisible();
      await page.getByRole("link", { name: "结束对比" }).click();
      await expect(table).toHaveCount(0);
      await page.getByRole("link", { name: "local-inference" }).click();
      await expect(page.getByLabel("搜索项目")).toHaveValue("local-inference");
      await expect(cards).toHaveText(["直采"]);
      await visit(page, web.origin + "/projects");
      await page.getByLabel("项目许可证").selectOption("MIT");
      await expect(cards).toHaveCount(2);
      await page.getByRole("button", { name: "仅看 GitHub 直采" }).click();
      await page.getByLabel("最低星数").selectOption("1000");
      await expect(cards).toHaveText(["直采"]);
      await page.getByLabel("项目许可证").selectOption("未标明");
      await expect(cards).toHaveCount(0);
      await page.getByRole("button", { name: "清空筛选" }).click();
      await expect(cards).toHaveCount(3);
      rows[2]!.stars = 1000;
      await save();
      await page.reload();
      await page.getByLabel("项目许可证").selectOption("未标明");
      await page.getByLabel("最低星数").selectOption("1000");
      await expect(cards).toHaveText(["未知许可"]);
      await page.getByLabel("项目排序").selectOption("forks");
      const path = await page.getByRole("link", { name: "打开可分享的项目列表" }).getAttribute("href");
      await visit(page, web.origin + "/projects" + path);
      await expect(page.getByLabel("项目许可证")).toHaveValue("未标明");
      await expect(page.getByLabel("最低星数")).toHaveValue("1000");
      await expect(page.getByLabel("项目排序")).toHaveValue("forks");
      await expect(cards).toHaveText(["未知许可"]);
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});
