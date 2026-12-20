import test from "node:test";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium,expect} from "@playwright/test";
import {fakeApi,startWebServer,visit} from "./web-server.ts";

test("关注基线、新收录版本、比较链接与已读持久化",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"aihot-release-watch-"));
  const web=await startWebServer(fakeApi(),{RESOURCE_CACHE_DIR:dir});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const save=(tags:string[])=>writeFile(join(dir,"projects-official.json"),JSON.stringify({items:[{repo:"org/demo",slug:"demo",name:"Demo",releaseHistory:tags.map((tag,i)=>({tag,published:"2026-12-0"+(i+1)+"T01:00:00Z"}))}]}));
    await save(["v1.0.0"]);
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await visit(page,web.origin+"/release-watch");
    await page.getByLabel("仓库名").fill("org/demo");
    await page.getByRole("button",{name:"关注仓库",exact:true}).click();
    await expect(page.getByRole("heading",{name:"版本收件箱 · 未读 0"})).toBeVisible();
    await page.getByLabel("使用中的版本").selectOption("v1.0.0");
    await save(["v1.0.0","v2.0.0"]);
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByRole("heading",{name:"版本收件箱 · 未读 1"})).toBeVisible();
    await expect(page.getByRole("link",{name:"与使用版本比较"})).toHaveAttribute("href","https://github.com/org/demo/compare/v1.0.0...v2.0.0");
    await page.getByLabel("版本变化").selectOption("补丁");
    await expect(page.getByText("当前范围没有匹配的版本。")).toBeVisible();
    await page.getByLabel("版本变化").selectOption("主版本");
    await page.getByRole("button",{name:"标为已读"}).click();
    await page.reload();
    await expect(page.getByRole("heading",{name:"版本收件箱 · 未读 0"})).toBeVisible();
    await page.getByLabel("包含已读").check();
    await expect(page.getByRole("button",{name:"恢复未读"})).toHaveCount(2);
    await expect(page.getByRole("link",{name:"订阅组合 RSS"})).toHaveAttribute("href","/release-calendar/rss?repo=org%2Fdemo");
    await page.getByRole("button",{name:"取消关注 org/demo"}).click();
    await expect(page.getByRole("heading",{name:/我的仓库/})).toHaveCount(0);
  }finally{await browser.close();await web.stop();await rm(dir,{recursive:true});}
});
