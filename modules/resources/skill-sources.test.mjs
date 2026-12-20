import assert from "node:assert/strict";
import test from "node:test";
import { skillCatalog } from "./skill-sources.mjs";

test("official Skill updates preserve failed sources, remove delisted skills and measure seven-day gains", async () => {
  const first = Date.parse("2026-12-01T18:00:00Z");
  let stars = 18, paths = ["./skills/pdf", "./skills/example"], hfOffline = false;
  const get = async address => {
    if (address.includes("anthropics/")) return { plugins: [{ source: "./", skills: paths }] };
    if (address.includes("huggingface/")) {
      if (hfOffline) throw Error("503");
      return { plugins: [{ source: "./skills/hf-cli", skills: "./" }] };
    }
    const isNew = new URL(address).searchParams.get("q").includes("created:>=");
    const items = isNew ? [] : [{ id: 42, full_name: "org/demo", stargazers_count: stars, created_at: "2024-01-01T00:00:00Z" }];
    return { incomplete_results: false, total_count: items.length, items };
  };
  const legacy = { slug: "anthropic-pdf", name: "PDF 处理", category: "office", aliases: ["PDF"] };
  const before = await skillCatalog({ items: [legacy] }, get, first);
  assert.equal(before.items.length, 3);
  assert.equal(before.items.find(x => x.slug === legacy.slug).name, legacy.name);
  assert.equal(before.board.hasBaseline, false);
  assert.deepEqual(before.newest.rows, []);
  assert.deepEqual(await skillCatalog(before, get, first), before);

  paths = ["./skills/pdf"]; stars = 31; hfOffline = true;
  const after = await skillCatalog(before, get, first + 7 * 86400000);
  assert.equal(after.items.some(x => x.slug.endsWith("example")), false);
  assert.ok(after.items.some(x => x.publisher === "huggingface/skills"));
  assert.equal(after.board.growth[0].gain, 13);
  const partial = await skillCatalog(after, async addr => addr.includes("search/") ? { incomplete_results: true } : get(addr), first + 8 * 86400000);
  assert.deepEqual(partial.board, after.board);
  assert.deepEqual(partial.newest, after.newest);
  await assert.rejects(skillCatalog(after, async () => { throw Error("offline"); }, first));
});
