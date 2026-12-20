import assert from "node:assert/strict";
import test from "node:test";
import { collectOfficial } from "./official.mjs";

test("GitHub discovery keeps stable links, adds new repositories and retains a failed read", async () => {
  const repo = { private: false, full_name: "org/new", name: "New", stargazers_count: 7, language: "Go", license: null, homepage: "javascript:bad", html_url: "https://github.com/org/new", pushed_at: "2026-12-01T12:00:00Z", archived: false };
  const old = { repo: "org/missing", slug: "kept", stars: 3 };
  Object.assign(repo, { description: "Local inference", topics: ["llm", "inference"], forks_count: 0, created_at: "2025-01-01T00:00:00Z" });
  const data = await collectOfficial("projects", { items: [old] }, async url => {
    assert.equal(new URL(url).hostname, "api.github.com");
    if (url.includes("/search/")) return { items: [repo] };
    if (url.endsWith("/releases/latest")) return { draft: false, prerelease: false, tag_name: "v1", published_at: repo.pushed_at };
    throw Object.assign(Error("missing"), { status: 404 });
  });
  const added = data.items.find(x => x.repo === "org/new");
  assert.equal(added.stars, 7);
  assert.deepEqual(added.release, { tag: "v1", published: repo.pushed_at });
  assert.deepEqual([added.description, added.topics, added.forks, added.createdAt], ["Local inference", ["inference", "llm"], 0, repo.created_at]);
  assert.equal(added.homepage, null);
  assert.deepEqual(data.items.find(x => x.slug === "kept"), old);
  const again = await collectOfficial("projects", { items: [added] }, async () => ({ items: [repo] }));
  assert.deepEqual(again.items[0], added);
  const removed = await collectOfficial("projects", { items: [added] }, async url => {
    if (url.includes("/search/")) return { items: [repo] };
    throw Object.assign(Error("no release"), { status: 404 });
  });
  assert.equal(removed.items[0].release, null);
  assert.deepEqual(removed.items[0].releaseHistory, [added.release]);
  const next = await collectOfficial("projects", { items: [added] }, async url => url.includes("/search/") ? { items: [repo] } :
    { draft: false, prerelease: false, tag_name: "v2", published_at: "2026-12-02T12:00:00Z" });
  assert.deepEqual(next.items[0].releaseHistory.map(r => r.tag), ["v2", "v1"]);
});

test("Hugging Face discovers a model and counts shards without combining different variants", async () => {
  const model = { id: "org/weights", private: false, likes: 2, downloads: 12, gated: "manual", tags: ["license:mit"],
    siblings: [{ rfilename: "README.md", size: 10 }, { rfilename: "A-Q4_K_M-00001-of-00002.gguf", size: 2 }, { rfilename: "A-Q4_K_M-00002-of-00002.gguf", size: 3 }, { rfilename: "B-Q4_K_M.gguf", size: 7 }] };
  const get = async url => {
    assert.equal(new URL(url).hostname, "huggingface.co");
    return url.includes("blobs=true") ? model : [{ id: model.id }];
  };
  const { items: [row] } = await collectOfficial("downloads", { items: [] }, get);
  assert.equal(row.fileCount, 3);
  assert.equal(row.totalBytes, 12);
  assert.deepEqual(row.tiers.map(t => t.bytes), [5, 7]);
  assert.equal(row.gated, true);
  assert.equal(row.license, "mit");
  await assert.rejects(collectOfficial("downloads", { items: [row] }, async () => { throw Object.assign(Error("rate limit"), { status: 429 }); }));
});

test("Epoch 榜从官方来源读取两份 CSV，保留同分、引号内换行和缺省区间", async () => {
  const scores = 'Model,Display name,eci,eci_ci_low,eci_ci_high,Organization,Country (of organization),date,Accessibility group\r\na,"A, ""one""",90,,,"Lab\nEast",China,2026-01-01,Open weights\r\nb,B,90,80,95,,,2026-01-02,Closed weights\nc,C,75,70,85,C,France,2026-01-03,Closed weights';
  const details = 'Model,benchmark,model_version,performance,source\na,Test,A.1,0,Lab';
  const get = async url => {
    assert.equal(new URL(url).origin, "https://epoch.ai");
    return url.endsWith("eci_scores.csv") ? scores : details;
  };
  const { items, count } = await collectOfficial("epoch", {}, get);
  assert.equal(count, 1);
  assert.deepEqual(items.map(r => r.rank), [1, 1, 3]);
  const model = items.find(r => r.openWeights);
  assert.equal(model.country, "China");
  assert.equal(items.find(r => r.name === "B").country, "");
  await assert.rejects(collectOfficial("epoch", {}, async url => url.endsWith("scores.csv") ? scores.replace("Country (of organization)", "other") : details), /表头/);
  assert.equal(model.low, null);
  assert.equal(model.name, 'A, "one"');
  assert.equal(model.vendor, "Lab\nEast");
  assert.equal(model.results[0].value, 0);
  await assert.rejects(collectOfficial("epoch", {}, async url => url.endsWith("scores.csv") ? scores : details.replace("a,Test", "other,Test")), /无法关联/);
  await assert.rejects(collectOfficial("epoch", {}, async url => url.endsWith("scores.csv") ? scores.replace("b,B,90", "a,B,90") : details), /重复/);
});

test("GGUF 方案只接受同目录同前缀完整分片，忽略附属权重及不完整明细", async () => {
  const { ggufVariants, suggestedVariant, weightCommand } = await import("./weight-files.ts");
  const data = [
    ["q/a-00002-of-00002.gguf", 3], ["q/a-00001-of-00002.gguf", 4], ["alt/a-00001-of-00002.gguf", 2],
    ["mmproj-F16.gguf", 1], ["small.gguf", 5], ["bad-00000-of-00001.gguf", 2], ["z.gguf", 0],
  ].map(([n,s]) => ({ n, s }));
  const groups = ggufVariants(data);
  assert.equal(groups.length, 2);
  assert.equal(suggestedVariant(groups,6).name, "small");
  assert.equal(suggestedVariant(groups,4), undefined);
  const big = suggestedVariant(groups,7);
  assert.deepEqual(big.files, ["q/a-00001-of-00002.gguf", "q/a-00002-of-00002.gguf"]);
  const hf = "https://huggingface.co";
  const cmd = weightCommand("org/model", big.files, hf, "bash", "a".repeat(40));
  assert.ok(cmd.includes("--revision '" + "a".repeat(40) + "'"));
  assert.ok(cmd.endsWith("'q/a-00001-of-00002.gguf' 'q/a-00002-of-00002.gguf'"));
  assert.match(weightCommand("org/model", ["Bob's.gguf"], hf, "powershell"), /'Bob''s\.gguf'/);
  assert.equal(weightCommand("org/model", ["../bad.gguf"], hf, "bash"), "");
  assert.equal(weightCommand("org/model", ["*.gguf"], hf, "powershell"), "");
});
