import test from "node:test";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer } from "./web-server.ts";
import { RESOURCE_PAGES } from "../../../modules/resources/module.ts";

test("各屏首页五条热点，资源菜单可直达全部独立页面",async()=>{
  const hot = Array.from({length:6},(_,i)=>({rank:i+1,title:"热点"+i,heat:8,trend:"new",participants:[],participantCount:0,itemId:"i"+i}));
  const web = await startWebServer(fakeApi(u=>u.pathname==="/api/site/timeline"?{hot,filters:{channel:"all"},cards:[],nextCursor:null,dayCounts:{}}:undefined));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const page=await browser.newPage();
    for(const width of [320,390,1024,1440]){
      await page.setViewportSize({width,height:840});
      await page.goto(web.origin);
      await expect(page.locator('[aria-labelledby="hot-topics"] li:visible')).toHaveCount(5);
      const strip = page.locator('[aria-labelledby="hot-topics"]');
      await expect(strip.locator("li").last().getByRole("link")).toHaveAttribute("href", "/items/i4");
      await expect(strip.getByRole("link", { name: "完整榜单" })).toHaveAttribute("href", "/hot");
      const phone=width<700;
      if(phone)await page.getByRole("button",{name:"栏目",exact:true}).click();
      const menu=phone?page.getByRole("dialog"):page.getByRole("navigation",{name:"主导航",exact:true});
      if (!phone) {
        for (const title of ["工具与开源","模型","活动与福利"]) {
          const toggle=menu.getByRole("button",{name:title,exact:true});
          if(await toggle.getAttribute("aria-expanded")==="false"){
            await toggle.focus();await page.keyboard.press("Enter");
          }
        }
      }
      for(const r of RESOURCE_PAGES)await expect(menu.getByRole("link",{name:r.title,exact:true})).toHaveAttribute("href","/"+r.path);
      await menu.getByRole("link",{name:"AI 资源搜索",exact:true}).click();
      await expect(page.getByRole("heading",{name:"AI 资源搜索",exact:true})).toBeVisible();
      if(phone){
        await expect(page.getByRole("button",{name:"栏目",exact:true})).toHaveAttribute("aria-current","location");
        await page.goto(web.origin+"/release-watch");
        await page.addStyleTag({content:"html {font-size:200% !important}"});
        assert.ok(await page.getByLabel("仓库名").evaluate(el=>el.getBoundingClientRect().height>=44));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await expect(page.locator('main nav[aria-label="AI 资源"]')).toHaveCount(0);
    }
    for(const r of RESOURCE_PAGES){
      const response=await fetch(web.origin+"/"+r.path);
      assert.equal(response.status,200,r.path);
      assert.match(await response.text(),new RegExp("<h1[^>]*>"+r.title+"</h1>"));
    }
  }finally{await browser.close();await web.stop();}
});
