import "./setup.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, test } from "node:test";
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from "undici";
import { closeDb, sql } from "@aihot/backend/db";
import { listSources, previewStoredSource } from "@aihot/backend/admin/sources";
import { config } from "@aihot/backend/config";
import { assertSupportedConfig } from "@aihot/backend/sources/config-keys";
import pack from "../industry/expanded-sources.json" with { type: "json" };

after(closeDb);

test("扩展包跳过管理员自建同地址，重复安装保留暂停状态，等级和标签可以组合查询", async () => {
  const own = pack.sources[0]!;
  await sql`INSERT INTO sources (id,name,kind,config,tier,enabled) VALUES
    ('my-own-feed','我的订阅','rss',${sql.json(own.config as never)},'T2',false)`;
  const install = () => execFileSync(process.execPath, ["scripts/seed.ts", "--expanded"], { encoding: "utf8" });
  assert.match(install(), new RegExp((pack.sources.length - 1) + " added, 1 already there"));
  const id = "gh-release-transformers";
  await sql`UPDATE sources SET enabled=false WHERE id=${id}`;
  assert.match(install(), /0 added/);
  const list = await listSources({ q: "开源发布", tier: "T1" });
  assert.equal(list.rows.length, pack.sources.filter(s => s.kind === "json_list").length);
  assert.equal(list.rows.find(s => s.id === id)?.enabled, false);
  assert.equal((await listSources({ q: "开源发布", tier: "T2" })).rows.length, 0);
  const ownRow = await sql`SELECT id,enabled FROM sources WHERE id IN (${own.id},'my-own-feed')`;
  assert.deepEqual(ownRow.map(x => [x.id,x.enabled]), [["my-own-feed",false]]);
});

test("后台预览保留正式版标题和发布时间，排除草稿和预发布", async () => {
  const s = pack.sources.find(x => x.id === "gh-release-transformers")!;
  assertSupportedConfig("json_list", { requireBoolean: { path: "prerelease", equals: false } });
  assert.throws(() => assertSupportedConfig("json_list", { requireBoolean: [{ path: "draft", equals: "false" }] }));
  const mock = new MockAgent(), previous = getGlobalDispatcher(), allowed = config.allowPrivateNetworkFetch;
  const entry = { name: "v9.0", tag_name: "v9.0", id: 1, body: "Stable release", published_at: "2026-01-01T00:00:00Z",
    prerelease: false, draft: false, html_url: "https://github.com/huggingface/transformers/releases/tag/v9.0" };
  const u = new URL(s.config.url!);
  try {
    config.allowPrivateNetworkFetch = true;
    setGlobalDispatcher(mock);
    mock.disableNetConnect();
    mock.get(u.origin).intercept({ path: u.pathname + u.search }).reply(200, [entry, { ...entry, id: 2, draft: true }, { ...entry, id: 3, prerelease: true }]);
    const preview = await previewStoredSource(s.id);
    assert.equal(preview?.count, 1);
    assert.equal(preview.items[0].title, "transformers · v9.0");
    assert.equal(new Date(preview.items[0].publishedAt!).toISOString(), "2026-01-01T00:00:00.000Z");
  } finally {
    setGlobalDispatcher(previous);
    config.allowPrivateNetworkFetch = allowed;
    await mock.close();
  }
});
