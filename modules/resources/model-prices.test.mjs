import test from "node:test";
import assert from "node:assert/strict";
import { modelPrices } from "./model-prices.mjs";
import { tokenEstimate } from "./web/catalog.ts";

const priceRows = ["输入（缓存命中）", "输入（缓存未命中）", "输出"].map((label,i) =>
  `<tr>${i ? "" : '<td rowspan="6">价格</td>'}<td rowspan="2">百万tokens${label}</td><td>空闲时段</td><td>${i}元</td><td>${i+2}元</td></tr><tr><td>高峰时段</td><td>${i*2}元</td><td>${i*3}元</td></tr>`).join("");
const html = '<article><table><tr><td colspan="3">模型</td><td>deepseek-test<sup>(1)</sup></td><td>deepseek-pro</td></tr><tr><td colspan="3">上下文长度</td><td colspan="2">1M</td></tr>' + priceRows + '</table></article>';
const model = { id: "org/model", name: "Model", pricing: { prompt: "0.0000015", completion: "0" }, architecture: { input_modalities: ["text"], output_modalities: ["text"] } };
const read = async (_, text) => text ? html : { data: [model, { ...model, pricing: { prompt: "-1", completion: "-1" } }] };
test("按模型展开跨行报价并保留零价，异常源沿用上次核实日期", async () => {
  const first = await modelPrices({}, read, new Date(0));
  assert.equal(first.sources.deepseek.items.length, 4);
  assert.deepEqual(first.sources.deepseek.items.at(-1), { id: "deepseek-pro", name: "deepseek-pro", context: "1M", tier: "高峰时段", cached: 0, input: 3, output: 6 });
  const route = first.sources.openrouter.items;
  assert.equal(route.length, 1);
  assert.deepEqual([route[0].input,route[0].cached,route[0].output], [1.5,null,0]);
  const next = await modelPrices(first, async (_, text) => text ? html.replace("百万tokens输出", "每千 tokens 输出") : { data: [{ ...model, id: "new/model" }] }, new Date(10000));
  assert.deepEqual(next.sources.deepseek, first.sources.deepseek);
  assert.deepEqual(next.sources.openrouter.items.map(r => r.id), ["new/model"]);
  assert.notEqual(next.sources.openrouter.checkedAt, first.sources.openrouter.checkedAt);
  await assert.rejects(modelPrices(first, async () => null));
});
test("缓存命中只计一次，缺失缓存价及非法用量均不产生费用", () => {
  const quote = { input: 2, cached: 0.5, output: 4 };
  assert.equal(tokenEstimate(quote,"1000000","200000","100000"), 2.1);
  assert.equal(tokenEstimate({ ...quote, cached: null },"10","1","20"), null);
  assert.equal(tokenEstimate(quote,"0","0","0"), 0);
  for (const args of [["10","11","0"],["","0","1"],["-2","0","0"],["1","0","0.5"]]) assert.equal(tokenEstimate(quote,...args), null);
});
