const scoreUrl = "https://epoch.ai/data/eci_scores.csv";
const resultsUrl = "https://epoch.ai/data/processed_data_for_eci.csv";

// Accept quoted commas, escaped quotes, and multiline cells in the official CSV exports.
function records(text, required) {
  const csv = text.replace(/^\uFEFF/, "");
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|$)/gy;
  const rows = [];
  let row = [];
  while (field.lastIndex < csv.length) {
    const match = field.exec(csv);
    if (!match) throw Error("ECI CSV 格式错误");
    row.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'));
    if (match[3] !== ",") {
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    } else if (field.lastIndex === csv.length) {
      row.push("");
      rows.push(row);
    }
  }
  const header = rows.shift() ?? [];
  if (!rows.length || new Set(header).size !== header.length || required.some(k => !header.includes(k))) throw Error("ECI 表头或数据缺失");
  return rows.map(cells => {
    if (cells.length !== header.length) throw Error("ECI 行不完整");
    return Object.fromEntries(header.map((key, i) => [key, cells[i].trim()]));
  });
}

function number(value) {
  if (!value || !Number.isFinite(Number(value))) throw Error("ECI 数值无效");
  return Number(value);
}

export async function epochCatalog(get) {
  const [scores, results] = await Promise.all([get(scoreUrl, true), get(resultsUrl, true)]);
  const models = new Map();
  for (const r of records(scores, ["Model", "Display name", "eci", "eci_ci_low", "eci_ci_high", "Organization", "Country (of organization)", "date", "Accessibility group"])) {
    if (!r.Model || !r["Display name"] || models.has(r.Model)) throw Error("ECI 模型标识缺失或重复");
    models.set(r.Model, { slug: Buffer.from(r.Model).toString("base64url"), name: r["Display name"], vendor: r.Organization,
      country: r["Country (of organization)"], released: r.date, openWeights: r["Accessibility group"] === "Open weights", score: number(r.eci),
      low: r.eci_ci_low ? number(r.eci_ci_low) : null, high: r.eci_ci_high ? number(r.eci_ci_high) : null, results: [] });
  }
  let count = 0;
  for (const r of records(results, ["Model", "benchmark", "model_version", "performance", "source"])) {
    const model = models.get(r.Model);
    if (!model) continue;
    if (!r.benchmark) throw Error("评测名缺失");
    model.results.push({ benchmark: r.benchmark, version: r.model_version, value: number(r.performance), source: r.source });
    count++;
  }
  if (!count) throw Error("ECI 明细与评分表无法关联");
  const ranked = [...models.values()].sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug, "en"));
  let rank = 0;
  const items = ranked.map((r, i) => {
    if (!i || ranked[i - 1].score !== r.score) rank = i + 1;
    return { ...r, rank };
  });
  return { items, count };
}
