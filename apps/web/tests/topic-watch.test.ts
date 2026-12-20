import { test } from "node:test";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("主题关注从最新精选建立基线，刷新数据后提醒，两栏同步确认", async () => {
  const topic = { slug: "demo", group: "field", name: "示范主题", definition: "语言模型", total: 8, recent: 4, brand: null, indexable: true,
    latest: { id: "first", title: "第一篇", at: "2026-12-01T00:00:00Z" } };
  const quiet = { ...topic, slug: "quiet", name: "另一主题", recent: 0, latest: null };
  const api = fakeApi(url => url.pathname === "/api/site/topics" ? { groups: [{key:"field",name:"领域",blurb:""}], topics:[quiet,topic] } : undefined);
  const web = await startWebServer(api);
  try {
    const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? "chromium" });
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const address = web.origin + "/topics";
      await visit(page,address);
      await page.getByLabel("组内排序").selectOption("active");
      await expect(page.locator("main li").first()).toContainText("示范主题");
      await page.getByLabel("主题分类").selectOption("field");
      await page.getByText("近 30 天有精选", {exact:true}).check();
      await page.getByLabel("搜索主题").fill("语言 第一");
      await expect(page.locator("main li")).toHaveCount(1);
      await page.getByRole("button",{name:"关注主题"}).click();
      await page.getByLabel("关注范围").selectOption("watch");
      const other = await context.newPage();
      await visit(other,address);
      await expect(other.getByRole("button",{name:"取消关注"})).toBeVisible();
      topic.latest = {id:"second",title:"第二篇",at:"2026-12-02T00:00:00Z"};
      await page.getByLabel("搜索主题").fill("");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(page.getByText("有新精选",{exact:true})).toBeVisible();
      await page.getByLabel("关注范围").selectOption("updates");
      await expect(page.getByRole("link",{name:"最新精选"})).toHaveAttribute("href","/items/second");
      await other.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(other.getByRole("button",{name:"标记已看"})).toBeVisible();
      await other.getByRole("button",{name:"标记已看"}).click();
      await expect(page.locator("main li")).toHaveCount(0);
      await other.getByRole("button",{name:"取消关注"}).click();
      await page.getByLabel("关注范围").selectOption("watch");
      await expect(page.getByRole("option",{name:"已关注 (0)"})).toBeAttached();
    } finally { await browser.close(); }
  } finally { await web.stop(); }
});
