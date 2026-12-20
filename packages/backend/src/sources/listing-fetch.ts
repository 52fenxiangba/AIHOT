import { AsyncLocalStorage } from "node:async_hooks";
// Free listing reads: one retry for transient transport/upstream failures within the original deadline.
import { setTimeout } from "node:timers/promises";
import { guardedFetch, type GuardedFetchOptions, type GuardedResponse } from "../lib/http-fetch.ts";

const RETRY_DELAY_MS = 1000;
const TRANSIENT_CODES = new Set(["ECONNRESET", "EPIPE", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);

function transientTransport(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || TRANSIENT_CODES.has((error as NodeJS.ErrnoException).code ?? "")) return true;
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(transientTransport);
  return transientTransport(error.cause);
}

function youtubeFeed(input: string): boolean {
  const url = new URL(input);
  return url.protocol === "https:" && ["youtube.com", "www.youtube.com"].includes(url.hostname)
    && url.pathname === "/feeds/videos.xml" && /^UC[\w-]{22}$/.test(url.searchParams.get("channel_id") ?? "");
}

function transientResponse(input: string, res: GuardedResponse): boolean {
  // A working YouTube channel feed can intermittently return 404. Other missing URLs stay errors.
  return [500, 502, 503, 504].includes(res.status) || res.status === 404 && youtubeFeed(input) && youtubeFeed(res.url);
}

export async function fetchListing(input: string, opts: GuardedFetchOptions = {}): Promise<GuardedResponse> {
  const repeatable = (opts.method ?? "GET").toUpperCase() === "GET" && opts.body === undefined;
  const deadline = Date.now() + (opts.timeoutMs ?? 20_000);
  for (let attempt = 0; ; attempt++) {
    const canRetry = () => repeatable && attempt === 0 && deadline - Date.now() > RETRY_DELAY_MS;
    try {
      // Listing addresses come from the source configuration, so a listed private feed host may serve them.
      const { res, reason } = await measuredRead(input, { ...opts, collection: true, privateFeedHost: true, timeoutMs: Math.max(1, deadline - Date.now()) }, listingTrace.getStore() ?? {});
      // JSON collectors report the failing path and the upstream error message.
      if (res.status >= 200 && res.status < 300 && reason !== "响应正常" && reason !== "接口返回错误") throw new Error(reason);
      if (!canRetry() || !transientResponse(input, res)) return res;
    } catch (error) {
      if (!canRetry() || !transientTransport(error)) throw error;
    }
    await setTimeout(RETRY_DELAY_MS);
  }
}

type Trace = { network?: string };
export const listingTrace = new AsyncLocalStorage<Trace>();

export function diagnoseResponse(status: number, body: string, kind?: string): string {
  if (status === 304) return "内容未变";
  if (status === 407) return "代理认证失败";
  const sample = body.slice(0, 16384).trim();
  const html = /^(?:<!doctype html|<html|<head|<title|<script|<div|<meta)/i.test(sample);
  if (html && /cf-chl-|challenge-platform|<title[^>]*>\s*(?:Just a moment|安全验证|验证码|人机验证|访问验证|Attention Required)|verify you are human|请完成安全验证/i.test(sample)) return "访问受限 · 验证页面";
  if (status === 403) return /^[{[]/.test(sample) ? "接口拒绝访问 · 核对权限和配额" : "访问受限 · 请对比线路";
  if (status === 401) return "接口认证失败";
  if (status === 429) return "请求限流";
  if (status >= 500) return "上游服务或网关异常";
  if (status >= 400) return "接口地址或请求异常";
  if (!body.trim() || /^<html[^>]*>\s*<body[^>]*>\s*<\/body>\s*<\/html>$/i.test(sample)) return "空白响应";
  if (html && /<title[^>]*>\s*(?:[45]\d\d\b|Error\b|Forbidden|Access Denied|Bad Gateway|Service Unavailable|访问被拒|页面不存在|系统错误)/i.test(sample)) return "错误页面";
  if (kind === "rss" && !/<(?:rss|feed|rdf:RDF)\b/i.test(sample)) return "未识别到 RSS 或 Atom";
  if (kind === "json_list" && !/^[{[]/.test(sample)) return "接口未返回 JSON";
  if (/^\{/.test(sample)) {
    let obj;
    try { obj = JSON.parse(body); } catch { return "JSON 不完整"; }
    if (obj?.success === false || (obj?.error && !obj.data && !obj.items)) return "接口返回错误";
  }
  return "响应正常";
}

export async function measuredRead(input: string, opts: GuardedFetchOptions, trace: Trace, kind?: string) {
  const start = performance.now();
  const routes: string[] = [];
  const line = () => routes.join(" → ") || "连接前检查";
  const save = (message: string) => { trace.network = line() + " · " + Math.round(performance.now() - start) + " ms · " + message; };
  try {
    const res = await guardedFetch(input, { ...opts, onRoute(route) {
      if (routes.at(-1) !== route) routes.push(route);
    } });
    const reason = diagnoseResponse(res.status, res.text(), kind);
    save("HTTP " + res.status + " · " + reason);
    return { res, reason };
  } catch (e) {
    const msg = e instanceof Error ? e.message + " " + String(e.cause) : "";
    save(msg.includes("domestic unavailable") ? "国内代理未启用或目标不适用" :
      /407|proxy authentication/i.test(msg) ? "代理认证失败" :
      /socks|proxy|代理/i.test(msg) ? "代理连接异常" :
      /timeout|timed out/i.test(msg) ? "连接超时" : "网络、证书或地址检查失败");
    throw e;
  }
}

export async function probeListing(url: string, kind: string) {
  const target = URL.parse(url);
  if (!target || !["http:", "https:"].includes(target.protocol) || target.username || target.password) return ["请检查信源地址"];
  const lines = await Promise.all([false, true].map(async proxy => {
    const trace: Trace = {};
    if (proxy && target.protocol !== "https:" && target.search) return "代理测试 · 跳过带查询参数的明文 HTTP 地址";
    try {
      await measuredRead(url, { collection: true, probeDomestic: proxy, route: proxy ? "egress" : "direct",
        redirectPolicy: "same-origin", timeoutMs: 12000, maxBytes: 2_000_000, truncate: true }, trace, kind);
    } catch { /* Only return the sanitized diagnosis. */ }
    return (proxy ? "代理测试 · " : "直连测试 · ") + trace.network;
  }));
  const [direct, proxy] = lines;
  const ok = (s: string) => s.includes("响应正常");
  if (ok(direct) && !ok(proxy) && proxy.includes("国内代理 ")) lines.push("建议检查代理节点或该出口的访问权限，直连可用。");
  if (ok(proxy) && !ok(direct)) lines.push("仅代理测试成功，请核对国内代理域名设置。");
  if (direct.includes("HTTP 403") && proxy.includes("HTTP 403")) lines.push("两条线路都被拒绝，请核对接口授权或联系站方。");
  return lines;
}
