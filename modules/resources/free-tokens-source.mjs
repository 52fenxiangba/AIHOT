import { createHash } from "node:crypto";

export const FREE_TOKENS_MD_URL = "https://aihot.news/free-tokens.md";

const GROUP_MAP = [
  [/每天/, "daily"],
  [/每周/, "weekly"],
  [/每月/, "monthly"],
  [/其他/, "other"],
];

function stableOfferId(url, headline, group) {
  if (/developers\.cloudflare\.com\/workers-ai\/platform\/pricing/i.test(url)) return "up-07";
  const hash = createHash("sha256").update(`${group}|${url}|${headline}`).digest("hex").slice(0, 12);
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 24);
    } catch {
      return "offer";
    }
  })();
  return `ft-${host}-${hash}`;
}

function splitValue(raw) {
  const text = (raw ?? "").trim();
  const m = /^([^（(]+?)(?:[（(](.+)[）)])?$/.exec(text);
  const label = (m?.[1] ?? text).trim();
  const detail = (m?.[2] ?? "").trim();
  return { valueLabel: label || "免费", valueDetail: detail };
}

function parseDatePrefix(raw) {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(raw ?? "");
  return m ? m[1] : null;
}

function extractModelScope(modelsText, terms) {
  if (terms.some((t) => t === "所有模型" || t === "部分模型")) return terms;
  if (/所有模型|全系模型|全部模型/.test(modelsText)) return ["所有模型", ...terms];
  if (modelsText) return ["部分模型", ...terms];
  return terms;
}

function isApiOffer(terms, howTo, headline, modelsSummary) {
  if (terms.some((t) => /限产品内使用/.test(t))) return false;
  if (/API|接口|密钥|Key|Token|Neurons|MaaS|推理/i.test(`${headline} ${howTo} ${modelsSummary}`)) return true;
  return !terms.some((t) => /仅电脑端|客户端签到|限产品内/.test(t));
}

export function parseFreeTokensMarkdown(markdown) {
  const lines = String(markdown ?? "").split(/\r?\n/);
  const updatedMatch = /^- 更新：(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})/.exec(
    lines.find((l) => l.startsWith("- 更新：")) ?? "",
  );
  const updatedAt = updatedMatch ? updatedMatch[1].replace(" ", "T") + ":00+08:00" : new Date().toISOString();

  let currentGroup = null;
  let current = null;
  const rawItems = [];

  const flush = () => {
    if (!current || !currentGroup) return;
    const url = (current["去领"] ?? "").trim();
    if (!/^https?:\/\//i.test(url)) return;
    const product = (current["提供方"] ?? "").trim() || current.headline.split(/\s+/)[0];
    const { valueLabel, valueDetail } = splitValue(current["能领多少"]);
    const howTo = (current["怎么领"] ?? "").trim();
    const modelsSummary = (current["能用在"] ?? "").trim();
    const rawTerms = (current["门槛"] ?? "")
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const terms = extractModelScope(modelsSummary, rawTerms);
    const validity = (current["有效期"] ?? "").trim();
    const expiresOn = parseDatePrefix(current["截止"]);
    const verifyDate = parseDatePrefix(current["核实"]) ?? updatedAt.slice(0, 10);
    const api = isApiOffer(terms, howTo, current.headline, modelsSummary);

    rawItems.push({
      id: stableOfferId(url, current.headline, currentGroup),
      group: currentGroup,
      product,
      headline: current.headline,
      valueLabel,
      valueDetail,
      howTo,
      modelsSummary,
      terms,
      validity,
      verifyDate,
      url,
      expiresOn,
      api,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      flush();
      current = null;
      const heading = line.slice(3).trim();
      const matched = GROUP_MAP.find(([re]) => re.test(heading));
      currentGroup = matched ? matched[1] : null;
      continue;
    }
    if (!currentGroup) continue;
    if (line.startsWith("### ")) {
      flush();
      current = { headline: line.slice(4).trim() };
      continue;
    }
    if (current && line.startsWith("- ")) {
      const idx = line.indexOf("：");
      if (idx > 2) {
        const key = line.slice(2, idx).trim();
        const val = line.slice(idx + 1).trim();
        current[key] = val;
      }
    }
  }
  flush();

  const seen = new Set();
  const offers = rawItems.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  if (!offers.length) throw Error("free-tokens.md 未解析到有效福利条目");
  return { updatedAt, offers };
}

export async function fetchFreeTokens(get) {
  const text = await get(FREE_TOKENS_MD_URL, true);
  return parseFreeTokensMarkdown(text);
}
