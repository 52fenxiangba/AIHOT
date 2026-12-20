import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium,expect} from "@playwright/test";
import {fakeApi,startWebServer,visit} from "./web-server.ts";

test("预算方案的十项操作、缓存缺价与报价刷新", async () => {
  const dir=await mkdtemp(join(tmpdir(),"aihot-budget-"));
  const web=await startWebServer(fakeApi(),{RESOURCE_CACHE_DIR:dir});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const items=[{id:"A",name:"A",tier:"",context:"",input:4,output:10,cached:2},
      {id:"B",name:"B",tier:"",context:"",input:2,output:6,cached:0}];
    const persist=()=>writeFile(join(dir,"prices-official.json"),JSON.stringify({sources:{deepseek:{items,checkedAt:"2026-12-03"}}}));
    await persist();
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await visit(page,web.origin+"/api-budget");
    await page.getByRole("link",{name:"长文摘要"}).click();
    await expect(page.locator('[name=input]')).toHaveValue("16000");
    const inputs={input:1000000,output:1000000,daily:10,days:2,hit:50,share:50,peak:3,budget:220};
    for(const [key,value] of Object.entries(inputs)) await page.locator('[name="'+key+'"]').fill(String(value));
    await page.getByRole("button",{name:"计算方案"}).click();
    for(const [label,amount] of Object.entries({"周期请求数":"20 次","周期费用":"200 CNY","未命中输入":"30 CNY",
      "缓存命中输入":"10 CNY","生成输出":"160 CNY","相对零命中的周期节省":"20 CNY","分流后的周期节省":"60 CNY",
      "高峰日费用":"300 CNY","周期内一天达峰的总费用":"400 CNY","预算可覆盖请求数":"22 次","预算内每次最多输出":"1,125,000 Token"}))
      await expect(page.getByText(label,{exact:true}).locator("..").locator("dd")).toHaveText(amount);
    const link=await page.getByRole("link",{name:"可分享的方案链接"}).getAttribute("href");
    await page.goto(web.origin+link);
    await expect(page.locator("[name=share]")).toHaveValue("50");
    const download=page.waitForEvent("download");
    await page.getByRole("button",{name:"导出方案 CSV"}).click();
    const saved=await download;
    assert.match(await readFile((await saved.path())!,"utf8"),/"周期费用","200","CNY"/);
    items[0]!.output=20; await persist(); await page.reload();
    await expect(page.getByText("周期费用",{exact:true}).locator("..").locator("dd")).toHaveText("300 CNY");
    await writeFile(join(dir,"prices-official.json"),JSON.stringify({sources:{deepseek:{items:items.map(q=>({...q,cached:null}))}}}));
    await page.reload(); await expect(page.getByRole("alert")).toContainText("未公布缓存价");
  } finally {await browser.close();await web.stop();await rm(dir,{recursive:true});}
});
