import { load } from "cheerio";

const deepseekUrl = "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/";
const routerUrl = "https://openrouter.ai/api/v1/models";

// Repeat merged headings across their cells so that each quote keeps its model, unit and time band.
function tableGrid($, table) {
  const grid = [];
  const rows = $(table).find("tr").toArray();
  for (const [i, tr] of rows.entries()) {
    const row = grid[i] ??= [];
    let col = 0;
    for (const cell of $(tr).children("th,td").toArray()) {
      while (row[col] !== undefined) col++;
      const height = Number($(cell).attr("rowspan") ?? 1), width = Number($(cell).attr("colspan") ?? 1);
      if (!Number.isInteger(height) || height < 1 || i + height > rows.length || !Number.isInteger(width) || width < 1 || col + width > 128) throw Error("报价表合并单元格异常");
      const value = $(cell).text().trim();
      for (let y = i; y < i + height; y++) {
        const dest = grid[y] ??= [];
        for (let x = col; x < col + width; x++) dest[x] = value;
      }
      col += width;
    }
  }
  return grid;
}

async function deepseek(get) {
  const $ = load(await get(deepseekUrl, true));
  $("article sup").remove();
  const table = $("article table").toArray().find(t => $(t).find("tr").first().children().first().text().trim() === "模型");
  if (!table) throw Error("缺少模型报价表");
  const grid = tableGrid($, table);
  const header = grid[0], models = header.flatMap((v,i) => /^deepseek-[\w.-]+$/i.test(v) ? [{ id: v, column: i }] : []);
  if (!models.length || header.some(v => v !== "模型" && !/^deepseek-[\w.-]+$/i.test(v))) throw Error("无法核实模型列");
  const version = grid.find(r => r[0] === "模型版本");
  const context = grid.find(r => r[0] === "上下文长度");
  const items = [];
  for (const { id, column } of models) {
    const tiers = new Map();
    for (const row of grid.filter(r => r[0] === "价格")) {
      const labels = row.slice(0, column).join(" ");
      const key = /百万\s*tokens?输入.*未命中/i.test(labels) ? "input" : /百万\s*tokens?输入.*命中/i.test(labels) ? "cached" : /百万\s*tokens?输出/i.test(labels) ? "output" : null;
      const tier = row.slice(1,column).find(v => v === "空闲时段" || v === "高峰时段");
      const price = /^(\d+(?:\.\d+)?)\s*元$/.exec(row[column] ?? "");
      if (!key || !tier || !price) throw Error("官网计价档位或单位变更");
      const entry = tiers.get(tier) ?? { id, name: version?.[column] ?? id, context: context?.[column] ?? "", tier };
      if (key in entry) throw Error("报价档位重复");
      entry[key] = Number(price[1]);
      tiers.set(tier, entry);
    }
    if (tiers.size !== 2 || [...tiers.values()].some(e => ![e.input, e.output, e.cached].every(Number.isFinite))) throw Error("模型价格不完整");
    items.push(...tiers.values());
  }
  return items;
}

function perMillion(raw) {
  if (typeof raw !== "number" && !(typeof raw === "string" && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw.trim()))) return null;
  const value = Number(raw) * 1e6;
  return Number.isFinite(value) && value >= 0 ? Number(value.toPrecision(12)) : null;
}

async function openrouter(get) {
  const response = await get(routerUrl);
  if (!Array.isArray(response.data)) throw Error("模型目录格式异常");
  return response.data.flatMap(m => {
    if (!m.architecture?.output_modalities?.includes("text") || !m.architecture?.input_modalities?.includes("text")) return [];
    const input = perMillion(m.pricing?.prompt), output = perMillion(m.pricing?.completion);
    if (input == null || output == null) return []; // Dynamic routing can return -1 for both rates.
    if (typeof m.id !== "string" || !m.id || typeof m.name !== "string") throw Error("报价缺少型号");
    return [{ id: m.id, name: m.name, tier: "", context: Number.isSafeInteger(m.context_length) && m.context_length > 0 ? String(m.context_length) : "",
      modalities:m.architecture.input_modalities, outputs:m.architecture.output_modalities,
      input, output, cached: perMillion(m.pricing.input_cache_read) }];
  }).sort((a,b) => a.id.localeCompare(b.id, "en"));
}

export async function modelPrices(previous, get, now = new Date()) {
  const sources = {};
  let successes = 0;
  for (const [key, read] of [["deepseek", deepseek], ["openrouter", openrouter]]) {
    try {
      const items = await read(get);
      if (!items.length || new Set(items.map(r => r.id + "|" + r.tier)).size !== items.length) throw Error("报价为空或型号重复");
      sources[key] = { items, checkedAt: now.toISOString() };
      successes++;
    } catch (e) {
      console.warn("prices", key, e.message);
      if (previous.sources?.[key]) sources[key] = previous.sources[key];
    }
  }
  if (!successes) throw Error("官方报价均未读取，保留上次快照");
  return { sources };
}
