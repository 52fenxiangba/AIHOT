import { Socks5ProxyAgent, buildConnector } from "undici";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isIP } from "node:net";
import { config } from "../config.ts";
import { createEgressProxy } from "./egress-proxy.ts";
import { guardedLookup, isBlockedAddress } from "./url.ts";

type Settings = { enabled: boolean; address: string; username: string; password: string; domains: string[] };
const file = path.join(config.dataDir, "private", "domestic-proxy.json");
async function read(): Promise<Settings> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { enabled: false, address: "", username: "", password: "", domains: ["fromgeek.com"] };
  }
}

export async function publicProxy() {
  const { password, ...settings } = await read();
  return { ...settings, hasPassword: !!password };
}

function invalid(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

export async function saveProxy(input: Record<string, unknown>) {
  const previous = await read();
  let raw = typeof input.address === "string" ? input.address.trim() : "";
  if (input.protocol !== undefined) {
    const host = String(input.host ?? "").trim();
    const port = Number(input.port);
    if (!/^[a-z0-9.-]+$/i.test(host) && !/^\[[a-f0-9:]+\]$/i.test(host)) invalid("请填写代理 IP 或域名");
    if (!Number.isInteger(port) || port < 1 || port > 65535) invalid("端口范围为 1 到 65535");
    if (!["http", "https", "socks5"].includes(String(input.protocol))) invalid("代理协议无效");
    raw = input.protocol + "://" + host + ":" + port;
  }
  const url = URL.parse(raw);
  if (!url || !/^(https?|socks5):$/.test(url.protocol) || url.username || url.password || (url.pathname && url.pathname !== "/") || url.search || url.hash || raw.length > 512)
    return invalid("请填写 SOCKS5、HTTP 或 HTTPS 代理地址，账号密码单独填写");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const socks = url.protocol === "socks5:";
  if (socks && (!url.port || !isIP(host) || isIP(host) !== 4)) invalid("SOCKS5 请填写 IPv4 地址和端口");
  const address = socks ? "socks5://" + host + ":" + url.port : url.origin;
  if (isIP(host) && isBlockedAddress(host) && !trustedTunnel(url)) invalid("内网代理需先在服务器指定隧道地址");
  const domains = [...new Set(String(input.domains ?? "").toLowerCase().split(/[\s,，]+/).filter(Boolean))];
  if (domains.length > 100 || domains.some(d => d.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)))
    invalid("最多填写 100 个域名，每行一个，不含协议、路径或通配符");
  const username = typeof input.username === "string" ? input.username.trim() : "";
  const password = typeof input.password === "string" && input.password || (username && previous.address === address && previous.username === username ? previous.password : "");
  if (!!username !== !!password || username.includes(":") || username.length > 256 || password.length > 1024)
    invalid("请同时填写账号和密码，或同时留空。更换地址或账号时需重新填写密码");
  if (socks && (Buffer.byteLength(username) > 255 || Buffer.byteLength(password) > 255)) invalid("SOCKS5 账号和密码各不能超过 255 字节");
  const value: Settings = { address, username, password, domains, enabled: input.enabled === true };
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + randomUUID();
  try {
    await writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

function trustedTunnel(url: URL) {
  return isIP(url.hostname) === 4 && !!url.port && process.env.AIHOT_PROXY_TUNNEL === url.host;
}

// Undici 8.12.3 uses this hook before TLS. Pin the destination without changing Host or SNI.
class PublicSocksAgent extends Socks5ProxyAgent {
  async createSocks5Connection(host: string, port: number) {
    const addresses = await lookup(host, { all: true });
    if (!addresses.length || addresses.some(a => isBlockedAddress(a.address))) throw Error("禁止代理访问内部地址");
    const target = addresses.find(a => a.family === 4) ?? addresses[0]!;
    // @ts-expect-error Undici omits the tunnel hook from its public type declarations.
    return super.createSocks5Connection(target.address, port);
  }
}

let current: { key: string; agent: ReturnType<typeof createEgressProxy> | PublicSocksAgent } | undefined;
export function domesticHost(host: string, domains: readonly string[]) {
  return host.endsWith(".cn") || domains.some(d => host === d || host.endsWith("." + d));
}

export async function domesticAgent(host: string, probe = false) {
  const settings = await read();
  const key = settings.enabled ? JSON.stringify(settings) : "";
  if (current && current.key !== key) {
    void current.agent.close().catch(() => {});
    current = undefined;
  }
  if (!settings.enabled || !probe && !domesticHost(host, settings.domains)) return;
  if (!current) {
    const url = new URL(settings.address);
    url.username = encodeURIComponent(settings.username);
    url.password = encodeURIComponent(settings.password);
    const tunnel = trustedTunnel(url);
    if (isIP(url.hostname) && isBlockedAddress(url.hostname) && !tunnel) throw Error("代理隧道未授权");
    const agent = url.protocol === "socks5:"
      ? new PublicSocksAgent(url, { connect: buildConnector({ timeout: 10000, lookup: guardedLookup as never }) })
      : createEgressProxy(url.href, async name => (await lookup(name, { all: true })).map(a => a.address), undefined, true, !tunnel);
    current = { key, agent };
  }
  return { agent: current.agent, address: settings.address };
}
