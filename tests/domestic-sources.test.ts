import "./setup.ts";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getGlobalDispatcher, setGlobalDispatcher, MockAgent } from "undici";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { config } from "@aihot/backend/config";
import { previewStoredSource } from "@aihot/backend/admin/sources";
import { collectSource } from "@aihot/backend/sources/collect";
import { hubModelEntries, hubModelOwner } from "@aihot/backend/sources/hf-models";
import pack from "../industry/domestic-sources.json" with { type: "json" };

after(async () => { await stopBoss(); await closeDb(); });
test("国内信源可按组安装，预览与采集使用同一份参数摘要，重复运行不覆盖设置", async () => {
  const add = () => execFileSync(process.execPath, ["scripts/seed.ts", "--domestic"], { encoding: "utf8" });
  add();
  const id = "hf-releases-deepseek";
  await sql`UPDATE sources SET interval_minutes=75 WHERE id=${id}`;
  assert.match(add(), /0 added, 10 already there/);
  const rows = await sql`SELECT id, interval_minutes FROM sources WHERE id IN ${sql(pack.sources.map(s => s.id))}`;
  assert.equal(rows.length, 10);
  assert.equal(rows.find(s => s.id === id)?.interval_minutes, 75);
  const agent = new MockAgent(), saved = getGlobalDispatcher(), previous = config.allowPrivateNetworkFetch;
  config.allowPrivateNetworkFetch = true;
  setGlobalDispatcher(agent);
  agent.disableNetConnect();
  try {
    const repo = { _id: "stable-id", id: "deepseek-ai/Example", private: false, createdAt: new Date().toISOString(), safetensors: { total: 12000 },
      config: { architectures: ["ExampleModel"], text_config: { max_position_embeddings: 8192 } } };
    agent.get("https://huggingface.co").intercept({ path: /^\/api\/models\?/ }).reply(200,[repo]).persist();
    const preview = await previewStoredSource(id);
    assert.equal(preview?.count, 1);
    assert.match(preview!.items[0].excerpt, /ExampleModel.*12,000.*8,192/);
    const run = await collectSource(id, { force: true });
    assert.equal(run.status, "ok", JSON.stringify(run));
    assert.equal(run.created, 1);
    assert.equal((await collectSource(id, { force: true })).created, 0);
    const [stored] = await sql`SELECT body_text, url, published_at FROM articles WHERE source_id=${id}`;
    assert.equal(stored.url, "https://huggingface.co/deepseek-ai/Example");
    assert.equal(stored.published_at.toISOString(), repo.createdAt);
    assert.equal(stored.body_text, preview!.items[0].excerpt);
  } finally { config.allowPrivateNetworkFetch = previous; setGlobalDispatcher(saved); await agent.close(); }
});

test("仅接收对应官方账号的公开记录，缺失参数时保留缺失", () => {
  assert.throws(() => hubModelOwner("https://example.org/api/models?author=Other"));
  const row = { id: "Qwen/Test", private: false, createdAt: "2026-01-01T00:00:00Z" };
  assert.equal(hubModelEntries([{ ...row, private:true }],"Qwen","通义").length, 0);
  assert.throws(() => hubModelEntries([row],"Other","其他账号"));
  assert.doesNotMatch(hubModelEntries([row],"Qwen","通义")[0].excerpt!, /参数量|架构|位置数/);
});
