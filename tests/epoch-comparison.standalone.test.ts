import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { load } from "cheerio";
import { fakeApi, startWebServer } from "../apps/web/tests/web-server.ts";

test("共享链接保留两侧原始记录，区分零分、缺失和无效型号", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-compare-"));
  const base = { vendor: "Lab", released: "", openWeights: false, score: 10, rank: 1, low: null, high: null };
  const score = { benchmark: "Eval", value: 0, version: "v1", source: "Lab A" };
  const items = [
    { ...base, slug: "a", name: "A", results: [score, { ...score, version: "v2", source: "Lab B" }, { ...score, benchmark: "Only A" }] },
    { ...base, slug: "b", name: "B", results: [{ ...score, value: 12, version: "v3" }] },
    { ...base, slug: "c", name: "C", results: [] },
  ];
  await writeFile(join(dir, "epoch-official.json"), JSON.stringify({ items, count: 4, importedAt: "2026-12-01" }));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const page = async (target: string) => {
      const response = await fetch(web.origin + "/leaderboard/epoch/a?compare=" + target);
      assert.equal(response.status, 200);
      return load(await response.text());
    };
    const $ = await page("b");
    const section = $('section[aria-label="模型对比"]');
    assert.equal(section.find("tbody").length, 1);
    assert.deepEqual(section.find("td:first-child .tabular-nums").map((_, el) => $(el).text()).get(), ["0", "0"]);
    assert.match(section.find("td").first().text(), /v1 · Lab A.*v2 · Lab B/);
    assert.match(section.find("td").last().text(), /12.*v3/);
    assert.match(section.text(), /区间 未公布/);
    assert.match((await page("c"))('section[aria-label="模型对比"]').text(), /没有同名评测/);
    for (const target of ["a", "removed"]) {
      const doc = await page(target);
      assert.equal(doc('section[aria-label="模型对比"]').length, 0);
      assert.match(doc("body").text(), /请选择|请选择另一款|请从当前榜单选择/);
    }
  } finally {
    await web.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
