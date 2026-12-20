import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("从模型榜进入实时价格，读首批数据、计算、排序，并读取新快照", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-prices-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const page = await browser.newPage();
      await visit(page, web.origin + "/leaderboard?board=reference");
      await page.getByRole("link", { name: "模型 API 报价与费用估算" }).click();
      await expect(page.getByText("deepseek-flash", { exact: false }).first()).toBeVisible();
      const stored = { id: "org/test-model", name: "测试报价", context: "65536", tier: "", input: 3, cached: 1, output: 6 };
      const save = (input: number) => writeFile(join(dir, "prices-official.json"), JSON.stringify({ sources: { openrouter: { checkedAt: "2026-12-03T00:00:00Z", items: [{ ...stored, input }, { ...stored, name: "另一个型号", id: "org/other", input: 0, cached: null }] } } }));
      await save(3);
      await page.reload();
      await expect(page.getByLabel("报价来源")).toHaveValue("openrouter");
      await page.getByLabel("报价排序").selectOption("input");
      await expect(page.locator("main li h2").first()).toHaveText("另一个型号");
      await page.getByLabel("搜索报价型号").fill("org/test-model");
      await page.getByRole("button", { name: "估算费用" }).click();
      await page.getByLabel("其中缓存命中").fill("100000");
      await expect(page.getByText("预估文本费用 3.4 美元")).toBeVisible();
      await page.getByLabel("其中缓存命中").fill("1000001");
      await expect(page.getByText(/命中量不能超过输入总量/)).toBeVisible();
      await save(5);
      await page.reload();
      await page.getByText("测试报价", { exact: true }).locator("xpath=ancestor::li").getByRole("button", { name: "估算费用" }).click();
      await expect(page.getByText("预估文本费用 5.6 美元")).toBeVisible();
      await page.getByRole("button", { name: "按用量比价" }).click();
      await expect(page.locator("main li h2").first()).toHaveText("另一个型号");
      await expect(page.getByText("预估总费用 0.6 美元")).toBeVisible();
      await page.getByLabel("其中缓存命中").fill("100000");
      await expect(page.locator("main li h2").first()).toHaveText("测试报价");
      await expect(page.getByText("缓存价未公布，无法估算")).toBeVisible();
      const budget = page.getByLabel("预算上限");
      await budget.fill("5.2");
      await expect(page.getByText("预估总费用 5.2 美元")).toBeVisible();
      await expect(page.locator("main li h2")).toHaveCount(1);
      await budget.fill("5.19");
      await expect(page.getByText(/没有符合筛选条件且可确认在预算内/)).toBeVisible();
      await budget.fill("-1");
      await expect(page.getByText(/请填写非负金额/)).toBeVisible();
      await budget.fill("0");
      await page.getByLabel("输入总量").fill("0");
      await expect(page.getByText(/请填写非负整数/)).toBeVisible();
      await page.getByLabel("其中缓存命中").fill("0");
      await page.getByLabel("输出总量").fill("0");
      await expect(page.getByText("预估总费用 0 美元")).toHaveCount(2);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(budget).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByLabel("报价来源").selectOption("deepseek");
      await expect(page.getByLabel("预算上限（人民币）")).toHaveValue("");
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir,{recursive:true}); }
});
