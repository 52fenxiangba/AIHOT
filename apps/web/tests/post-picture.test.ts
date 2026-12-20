import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { fakeApi, feedItem, itemDetail, FIXTURE_AT, startWebServer, visit } from "./web-server.ts";

test("新闻及 X 卡片只展示一张可用图片，详情优先使用正文原图", async () => {
  const entries = [
    feedItem({ id: "news", title: "芯片发布", newsPicture: { cover: "/good.jpg", logo: null } }),
    feedItem({ id: "code", title: "编程工具", newsPicture: { cover: "/bad.jpg", logo: null } }),
    feedItem({ id: "plain", title: "无图动态", channel: "x" }),
    feedItem({ id: "multi", title: "多图动态", channel: "x", x: {
      authorName: "Example", handle: "example", article: false, avatarUrl: null, quoted: null,
      media: ["/bad.jpg", "/good.jpg"].map(url => ({kind: "image", url, fullUrl: url, alt: "原帖照片", width: 200, height: 100, poster: null}))
    } }),
  ];
  const web = await startWebServer(fakeApi(url => {
    if (url.pathname === "/api/site/timeline") return {filters:{channel:"all"}, cards:entries.map(item => ({key:item.id,item,anchorAt:FIXTURE_AT,group:null})), nextCursor:null,dayCounts:{},hot:null};
    if (url.pathname === "/api/site/items/code") return itemDetail({id:"code",title:"编程工具"});
    if (url.pathname === "/api/site/items/news") return itemDetail({id:"news",title:"芯片发布",body:{zh:'<p>报道</p><img src="/good.jpg" alt="正文照片">',original:null,zhKind:"translation",complete:true}});
  }));
  try {
    const browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
    try {
      const page = await browser.newPage();
      await page.route("**/api/site/items/*/picture", r => r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'}));
      await page.route("**/bad.jpg", r => r.fulfill({status:404,body:""}));
      await page.route("**/good.jpg", r => r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'}));
      await visit(page, web.origin + "/");
      for (const entry of entries) {
        const image = page.locator('[data-item-id="'+entry.id+'"] [data-post-picture] img');
        await expect(image).toHaveCount(1);
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(i => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        await expect(image).toHaveAttribute("src", entry.id === "news" || entry.id === "multi" ? "/good.jpg" : "/api/site/items/"+entry.id+"/picture");
      }
      await visit(page, web.origin + "/items/code");
      await expect(page.locator("[data-post-picture] img")).toHaveAttribute("alt","主题配图");
      await visit(page, web.origin + "/items/news");
      await expect(page.getByAltText("正文照片")).toBeVisible();
      await expect(page.locator("[data-post-picture]")).toHaveCount(0);
    } finally { await browser.close(); }
  } finally { await web.stop(); }
});
