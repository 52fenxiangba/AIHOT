import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm,writeFile,readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium,expect } from "@playwright/test";
import { fakeApi,startWebServer,visit } from "./web-server.ts";

test("跨仓库清单分片、容量与带宽、持久化、命令、导出及快照更新",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"aihot-plan-"));
  const web=await startWebServer(fakeApi(),{RESOURCE_CACHE_DIR:dir});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const model={name:"分片模型",id:"org/one",kind:"quant",tiers:[],revision:"a".repeat(40),downloads:4,likes:1,
      files:["q-01-of-02.gguf","q-02-of-02.gguf"].map(n=>({n,s:2**30}))};
    const snapshot=()=>writeFile(join(dir,"downloads-official.json"),JSON.stringify({items:[model,{...model,name:"第二模型",id:"org/two",files:[{n:"single.onnx",s:2**30}]}]}));
    await snapshot();
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await visit(page,web.origin+"/downloads");
    await page.getByText("下载文件（2）").click();
    await page.getByText("加入下载清单").click();
    await page.getByText("加入下载清单").click();
    await expect(page.getByText("所选文件已在清单中")).toBeVisible();
    await page.getByText("下载文件（1）").click();
    await page.getByText("加入下载清单").last().click();
    const plan=page.locator("#download-plan");
    await expect(plan).toContainText("待下载 3 个");
    await plan.getByLabel("已下载").first().check();
    await plan.getByLabel("可用磁盘").fill("1");
    await plan.getByLabel("有效带宽").fill("100");
    await expect(plan).toContainText("磁盘还差 1.00 GiB");
    await expect(plan).toContainText("预计传输 3 分钟");
    await plan.getByText("下载预算与排期").click();
    await plan.getByLabel("每 GiB 费用").fill("3");
    await plan.getByLabel("每日下载窗口").fill("0");
    for (const value of ["33.3%","预计传输费用：6.00 元","目标时长所需平均带宽：1.19 Mbps","流量额度：富余 48.00 GiB","预留磁盘后：还差 9.00 GiB","25 Mbps · 12 分钟","大小待核实：无","请填写有效带宽"]) await expect(plan).toContainText(value);
    await page.reload();
    await expect(plan).toContainText("剩余下载量 2.00 GiB");
    await plan.getByText("生成待下载文件的批量命令").click();
    await plan.getByLabel("清单命令终端").selectOption("powershell");
    await plan.getByLabel("清单下载来源").selectOption("https://hf-mirror.com");
    await expect(plan.locator("pre")).toContainText("org/two");
    await expect(plan.locator("pre")).not.toContainText("q-01-of-02");
    const download=page.waitForEvent("download");
    await plan.getByText("导出 JSON 清单").click();
    const rows=JSON.parse(await readFile((await (await download).path())!,"utf8"));
    assert.equal(rows.length,3);
    assert.equal(rows[0].url,"https://hf-mirror.com/org/one/resolve/"+"a".repeat(40)+"/q-01-of-02.gguf");
    model.revision="b".repeat(40); await snapshot(); await page.reload();
    await expect(plan.getByText("仓库版本有更新")).toHaveCount(3);
    await plan.getByText("移除",{exact:true}).last().click();
    await expect(plan).toContainText("待下载 1 个");
  } finally {await browser.close();await web.stop();await rm(dir,{recursive:true});}
});
