import test from "node:test";
import assert from "node:assert/strict";
import { quotaCatalog } from "./quota-sources.mjs";

const fixture = {
  cf: "| Workers Free | 10,000 Neurons per day |",
  hf: "| Account Type | Monthly Credits |\n| Free Users | None |\n| PRO Users | $2.00 |",
  limits: "| Credits purchased (all time) | Requests per minute | Requests per day |\n|---|---|---|\n| Less than 10 | 20 | 50 |",
  models: { data: [
    { id: "vendor/a:free", pricing: { prompt: "0", completion: "0.0" } },
    { id: "vendor/b:free", pricing: { prompt: "0", completion: "0.1" } },
    { id: "vendor/c", pricing: { prompt: "0", completion: "0" } },
  ] },
};
function source(overrides = {}) {
  const data = { ...fixture, ...overrides };
  return async url => {
    const key = url.includes("cloudflare.com") ? "cf" : url.includes("githubusercontent") ? "hf" : url.endsWith("limits.md") ? "limits" : "models";
    return data[key];
  };
}
test("只发布符合两项零费率的免费模型，区分免费和订阅账号", async () => {
  const { offers } = await quotaCatalog({ offers: [] }, source());
  assert.equal(offers.find(o => o.id === "up-07").valueLabel, "10,000 Neurons");
  assert.equal(offers.find(o => o.id === "hf-inference-free").available, false);
  assert.equal(offers.find(o => o.id === "hf-inference-pro").valueLabel, "2.00 美元");
  assert.deepEqual(offers.find(o => o.product === "OpenRouter").models, ["vendor/a:free"]);
});
test("单个厂商结构变更只保留该厂商旧结果与日期，其他来源仍可增减额度", async () => {
  const before = await quotaCatalog({ offers: [] }, source(), Date.UTC(2026, 0, 1));
  const after = await quotaCatalog(before, source({ cf: "| Workers Free | 1,0 Neurons per day |", hf: fixture.hf.replace("None", "$0.25"), limits: fixture.limits.replace("50", "45") }), Date.UTC(2026, 0, 2));
  assert.deepEqual(after.offers[0], before.offers[0]);
  assert.equal(after.offers.find(o => o.id === "hf-inference-free").available, true);
  assert.equal(after.offers.find(o => o.product === "OpenRouter").valueLabel, "45 次/天");
  assert.notEqual(after.offers[1].verifyDate, before.offers[1].verifyDate);
});
test("全部请求失败时保留已有文件", async () => {
  await assert.rejects(quotaCatalog({ offers: [] }, async () => { throw Error("HTTP 503"); }), /保留旧缓存/);
});
