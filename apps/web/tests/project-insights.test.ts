import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeApi, startWebServer } from "./web-server.ts";

test("生态观察的五个维度、仓库明细与快照刷新", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-insights-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  const file = join(dir, "projects-official.json");
  const a = {repo:"Acme/demo", slug:"demo", language:"Go", license:"MIT", topics:["agent","Agent","only-one"], pushedAt:new Date().toISOString(), stars:20};
  const b = {repo:"org/tools", slug:"tools", license:"NOASSERTION", topics:["agent"], archived:true};
  const page = async (view: string, group?: string) => {
    const p = new URLSearchParams({view});
    if (group) p.set("group",group);
    const response = await fetch(web.origin + "/project-insights?" + p);
    assert.equal(response.status,200,web.logs());
    return (await response.text()).split("</main>")[0];
  };
  try {
    await writeFile(file,JSON.stringify({items:[a,b]}));
    for (const [view,group,slug] of [["owner","acme","demo"],["language","Go","demo"],["license","未标明","tools"],
      ["topic","agent","tools"],["activity","0–6 天","demo"],["activity","已归档","tools"]] as const) {
      assert.ok((await page(view)).includes(group),view);
      assert.ok((await page(view,group)).includes('href="/projects/'+slug+'"'));
    }
    assert.ok(!(await page("topic")).includes("only-one"));
    assert.ok(!(await page("topic","only-one")).includes('href="/projects/demo"'));
    await writeFile(file,JSON.stringify({items:[a]}));
    assert.ok((await page("topic")).includes("当前快照暂无符合条件的分组"));
  } finally {await web.stop(); await rm(dir,{recursive:true});}
});
