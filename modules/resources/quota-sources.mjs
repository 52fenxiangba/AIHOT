import { beijingDate } from "@aihot/contracts/time";
import { z } from "zod";

const cf = "https://developers.cloudflare.com/workers-ai/platform/pricing/";
const hf = "https://huggingface.co/docs/inference-providers/pricing";
const router = "https://openrouter.ai/docs/api_reference/limits";
const modelList = z.object({ data: z.array(z.object({
  id: z.string().min(1), pricing: z.object({ prompt: z.string(), completion: z.string() }),
})).min(1) });

function rows(markdown) {
  return markdown.split(/\r?\n/).filter(line => line.trim().startsWith("|"))
    .map(line => line.trim().slice(1).split("|").map(cell => cell.trim()));
}
function match(value, expression) {
  const result = expression.exec(value ?? "");
  if (!result) throw Error("官网文档字段未识别");
  return result[1];
}

async function cloudflare(get) {
  const doc = await get(cf + "index.md", true);
  const allocation = rows(doc).find(row => row[0] === "Workers Free")?.[1];
  const units = match(allocation, /^(\d{1,3}(?:,\d{3})+|\d+) Neurons per day$/i);
  const reset = doc.match(/limits reset daily at (\d\d:\d\d UTC)/i)?.[1];
  return [{ id: "up-07", product: "Cloudflare", group: "daily", headline: "Workers AI 免费计划每日额度",
    valueLabel: units + " Neurons", terms: ["Workers Free", ...(reset ? ["每日 " + reset + " 重置"] : [])], url: cf, available: Number(units.replaceAll(",", "")) > 0 }];
}

async function huggingFace(get) {
  const doc = await get("https://raw.githubusercontent.com/huggingface/hub-docs/main/docs/inference-providers/pricing.md", true);
  const table = rows(doc);
  if (!table.some(row => row[0] === "Account Type" && row[1] === "Monthly Credits")) throw Error("未识别月度额度表");
  return [["Free Users", "免费账号", "free"], ["PRO Users", "付费 PRO 订阅", "pro"]].map(([key, account, suffix]) => {
    const amount = table.find(row => row[0] === key)?.[1];
    const dollars = amount === "None" ? "0" : match(amount, /^\$([\d]+(?:\.\d+)?)$/);
    return { id: "hf-inference-" + suffix, product: "Hugging Face", group: "monthly", headline: account + "每月内含额度",
      valueLabel: dollars + " 美元", terms: [account, "经 Hugging Face 路由的推理请求可用"], url: hf, available: Number(dollars) > 0 };
  });
}

async function openRouter(get) {
  const [data, doc] = await Promise.all([get("https://openrouter.ai/api/v1/models"), get(router + ".md", true)]);
  const models = modelList.parse(data).data.filter(m => !m.id.startsWith("~") && m.id.endsWith(":free") && /^0(?:\.0+)?$/.test(m.pricing.prompt) && /^0(?:\.0+)?$/.test(m.pricing.completion)).map(m => m.id).sort();
  const table = rows(doc);
  const header = table.findIndex(row => row[0] === "Credits purchased (all time)" && row[1] === "Requests per minute" && row[2] === "Requests per day");
  const tier = table[header + 2];
  if (header < 0 || !/^Less than \d+$/.test(tier?.[0] ?? "")) throw Error("未识别免费模型请求限制");
  const perMinute = match(tier[1], /^(\d+)$/), perDay = match(tier[2], /^(\d+)$/);
  return [{ id: "openrouter-free-requests", product: "OpenRouter", group: "daily", headline: "免费模型请求额度（基础档）",
    valueLabel: perDay + " 次/天", terms: [perMinute + " 次/分钟", models.length + " 个免费模型", "实际限额取决于账号累计购入积分"], models, url: router, available: models.length > 0 && Number(perDay) > 0 }];
}

export async function quotaCatalog(previous, get, now = Date.now()) {
  const offers = [];
  let success = 0;
  for (const [name, read] of [["Cloudflare", cloudflare], ["Hugging Face", huggingFace], ["OpenRouter", openRouter]]) {
    try {
      const result = await read(get);
      offers.push(...result.map(row => ({ ...row, models: row.models ?? [], verifyDate: beijingDate(now), api: true, expiresOn: null })));
      success++;
      console.log("quotas", name, "available=" + result.filter(r => r.available).length);
    } catch (e) {
      console.warn("quotas", name, "failed", e.message);
      offers.push(...previous.offers.filter(row => row.product === name));
    }
  }
  if (!success) throw Error("厂商额度均未核实，保留旧缓存");
  return { offers };
}
