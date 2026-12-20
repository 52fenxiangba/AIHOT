import { test } from "node:test";
import { chromium, expect } from "@playwright/test";
import { fakeApi, itemDetail, startWebServer, visit } from "./web-server.ts";

test("returning from the next saved item restores the filtered queue", async () => {
  const web = await startWebServer(fakeApi(url => {
    if (url.pathname.endsWith("/availability")) return { first: { status: "unavailable" }, second: { status: "public" } };
    if (url.pathname.endsWith("/items/second")) return itemDetail({ id: "second", title: "第二篇" });
  }));
  try {
    const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? "chromium" });
    try {
      const page = await browser.newPage();
      await page.addInitScript(() => localStorage.setItem("aihot-starred-items", JSON.stringify([
        { id: "first", title: "第一篇" }, { id: "second", title: "第二篇" },
      ])));
      await visit(page, web.origin + "/starred");
      const next = page.getByRole("link", { name: "读下一篇" });
      await expect(next).toHaveAttribute("href", "/items/second");
      const search = page.getByLabel("搜索收藏");
      await search.fill("第二篇");
      await next.click();
      await page.waitForURL("**/items/second");
      await page.goBack();
      await expect(search).toHaveValue("第二篇");
      await expect(page.locator("[data-card-key]")).toHaveCount(1);
    } finally {
      await browser.close();
    }
  } finally {
    await web.stop();
  }
});
