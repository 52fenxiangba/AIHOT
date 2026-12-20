import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fakeApi,startWebServer} from "./web-server.ts";
test("旧项目、工具、Skill 榜与指定产品公告在 HTML 中有中文说明",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"aihot-zh-"));
  const web=await startWebServer(fakeApi(),{RESOURCE_CACHE_DIR:dir});
  try {
    await writeFile(join(dir,"skills-official.json"),JSON.stringify({source:"https://github.com/topics/agent-skills",importedAt:"2026-12-04",items:[],board:{date:"2026-12-04",rows:[{id:1,repo:"anthropics/skills",stars:123}]}}));
    for(const [path,word] of [["skills","技能示例库"],["tools","在代码编辑器里"],["projects","分步使用工具"],["codex-reset","已确认重置日期间隔中位数"],["claude-reset","https://x.com/claudedevs"],["monitor?target=antigravity","https://x.com/_mohansolo"]]){
      const res=await fetch(web.origin+"/"+path);assert.equal(res.status,200);
      assert.ok((await res.text()).split("</main>")[0]?.includes(word!),path);
    }
  } finally {await web.stop();await rm(dir,{recursive:true});}
});
