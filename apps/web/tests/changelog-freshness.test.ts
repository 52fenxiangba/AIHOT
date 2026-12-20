import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("重复打开更新日志和整页刷新均读取当前发布内容", async () => {
  let version = "第一版";
  const web = await startWebServer(fakeApi(url => url.pathname === "/api/site/changelog" ? {
    latestVersion: version, releases: [{date:"2026-12-05", time:"14:31", kind:"更新", title:version, body:["测试记录"]}]
  } : undefined));
  try {
    for (const route of ["/changelog", "/changelog.data"]) {
      const res = await fetch(web.origin + route);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("Cache-Control") ?? "", /no-store/);
    }
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    try {
      const page = await browser.newPage({ viewport:{width:1440,height:900} });
      await visit(page,web.origin + "/changelog");
      await expect(page.getByRole("heading",{name:version,exact:true})).toBeVisible();
      for (const next of ["第二版","第三版"]) {
        version = next;
        await page.getByRole("navigation",{name:"主导航"}).getByRole("link",{name:/更新日志/}).click();
        await expect(page.getByRole("heading",{name:next,exact:true})).toBeVisible();
      }
      await page.reload();
      await expect(page.getByRole("heading",{name:"第三版",exact:true})).toBeVisible();
    } finally { await browser.close(); }
  } finally { await web.stop(); }
});