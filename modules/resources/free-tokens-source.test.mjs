import assert from "node:assert/strict";
import test from "node:test";
import { parseFreeTokensMarkdown } from "./free-tokens-source.mjs";

const sample = `# 大模型免费额度与免费 API：Token 羊毛

- 更新：2026-12-10 18:22（北京时间）

## 每天都能领（2 个）

### Cloudflare Workers AI 每天免费 1 万 Neurons

- 提供方：Cloudflare
- 能领多少：1 万 Neurons（每天 · 按次赠送，暂不折价）
- 怎么领：通过 Workers 或 REST API 调用，每天 10,000 Neurons。
- 能用在：Qwen3.8-27B、Gemma 4 26B
- 门槛：免费计划超额即停
- 有效期：每天北京时间 8 点重置
- 核实：2026-12-10 01:56（北京时间）；官方页面
- 去领：https://developers.cloudflare.com/workers-ai/platform/pricing/

### 扣子免费版限时每天登录领 120 积分

- 提供方：字节 扣子
- 能领多少：120 积分（每天 · 暂不折价）
- 怎么领：登录即可领取。
- 能用在：豆包·2.1·turbo
- 门槛：限产品内使用
- 有效期：领取后 1 天有效
- 截止：2026-12-16 00:00（北京时间）
- 核实：2026-12-10 01:56（北京时间）；官方页面
- 去领：https://docs.coze.cn/coze-brand-upgrade-for-personal

## 每周都能领（1 个）

### 云知声 U Plan 免费档每周 2500 积分

- 提供方：云知声
- 能领多少：2500 积分（每周）
- 怎么领：使用套餐分配的 API Key 调用。
- 能用在：所有模型
- 门槛：要实名
- 有效期：每 7 天刷新
- 核实：2026-12-10 00:37（北京时间）；官方页面
- 去领：https://maas.unisound.com/docs/token-plan/overview

## 每月都能领（1 个）

### Rime 每月 50 美元语音模型额度

- 提供方：Rime
- 能领多少：≈¥334（每月 · 50 美元）
- 怎么领：注册后直接使用 API。
- 能用在：所有模型；Prism、Mist v3
- 门槛：无需绑卡、限商业用途
- 有效期：每月刷新
- 核实：2026-12-10 01:56（北京时间）；官方页面
- 去领：https://www.rime.ai/pricing
`;

test("解析 free-tokens.md 四分组、折算价、攻略、门槛、API 判定与 Cloudflare 固定 ID", () => {
  const { updatedAt, offers } = parseFreeTokensMarkdown(sample);
  assert.equal(updatedAt, "2026-12-10T18:22:00+08:00");
  assert.equal(offers.length, 4);

  const cf = offers.find((o) => o.product === "Cloudflare");
  assert.equal(cf.id, "up-07");
  assert.equal(cf.group, "daily");
  assert.equal(cf.api, true);
  assert.equal(cf.valueLabel, "1 万 Neurons");
  assert.match(cf.howTo, /10,000 Neurons/);

  const coze = offers.find((o) => o.product === "字节 扣子");
  assert.equal(coze.api, false);
  assert.equal(coze.expiresOn, "2026-12-16");

  const unisound = offers.find((o) => o.product === "云知声");
  assert.equal(unisound.group, "weekly");
  assert.equal(unisound.api, true);
  assert.equal(unisound.terms[0], "所有模型");

  const rime = offers.find((o) => o.product === "Rime");
  assert.equal(rime.group, "monthly");
  assert.equal(rime.valueLabel, "≈¥334");
  assert.equal(rime.valueDetail, "每月 · 50 美元");
  assert.equal(rime.api, true);
});
