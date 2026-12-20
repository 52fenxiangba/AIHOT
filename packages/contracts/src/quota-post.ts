export interface ResetTargetAuthor {
  handle: string;
  name: string;
}

export interface ResetTarget {
  id: string;
  slug: string;
  product: string;
  vendor: string;
  handle: string;
  handles: readonly ResetTargetAuthor[];
  hasResetCards: boolean;
  openApiSlug: string;
  statusSite?: string;
  subtitle: string;
  unofficialNotice: string;
  timingHint: string;
}

export const RESET_TARGETS: readonly ResetTarget[] = [
  {
    id: "codex",
    slug: "codex-reset",
    product: "Codex",
    vendor: "OpenAI",
    handle: "thsottiaux",
    handles: [
      { handle: "thsottiaux", name: "Tibo" },
      { handle: "ajambrosino", name: "Andrew" },
    ],
    hasResetCards: true,
    openApiSlug: "codex-resets",
    statusSite: "https://status.openai.com",
    subtitle: "盯着 OpenAI 的 Tibo 和 Andrew 公布的 Codex 额度重置和重置卡发放：什么时候生效、谁能用上、原话怎么说",
    unofficialNotice: "非 OpenAI 官方页面",
    timingHint: "历史重置多集中在太平洋时间 16:30–21:30（北京时间次日 08:30–13:30）。推算仅供参考，以官方确认和你 Codex 内的实际用量为准。",
  },
  {
    id: "antigravity",
    slug: "antigravity-reset",
    product: "Antigravity",
    vendor: "Google",
    handle: "_mohansolo",
    handles: [{ handle: "_mohansolo", name: "Varun" }],
    hasResetCards: false,
    openApiSlug: "antigravity-resets",
    subtitle: "盯着 Google 的 Varun 公布的 Antigravity 额度重置与故障线索：什么时候生效、谁能用上、原话怎么说",
    unofficialNotice: "非 Google 官方页面",
    timingHint: "Varun 重置额度没有固定时段，未写时间的预告先按发帖后半天内推算。推算仅供参考，以官方确认和你 Antigravity 内的实际用量为准。",
  },
  {
    id: "claude",
    slug: "claude-reset",
    product: "Claude",
    vendor: "Anthropic",
    handle: "claudedevs",
    handles: [
      { handle: "claudedevs", name: "ClaudeDevs" },
      { handle: "lydiahallie", name: "Lydia" },
    ],
    hasResetCards: true,
    openApiSlug: "claude-resets",
    statusSite: "https://status.claude.com",
    subtitle: "盯着 Anthropic 的 ClaudeDevs 和 Lydia 公布的 Claude 额度重置和重置卡发放：什么时候生效、谁能用上、原话怎么说",
    unofficialNotice: "非 Anthropic 官方页面",
    timingHint: "Claude 重置额度与重置卡没有固定时段，未写时间的预告先按发帖后半天内推算。推算仅供参考，以官方确认和你 Claude 内的实际用量为准。",
  },
  {
    id: "grok-bot",
    slug: "grok-bot-reset",
    product: "Grok Bot",
    vendor: "xAI",
    handle: "bot",
    handles: [{ handle: "bot", name: "@bot" }],
    hasResetCards: false,
    openApiSlug: "grok-bot-resets",
    subtitle: "盯着 xAI 的 @bot 公布的 Grok Bot 额度重置：什么时候生效、谁能用上、原话怎么说",
    unofficialNotice: "非 xAI 官方页面",
    timingHint: "@bot 重置额度没有固定时段，未写时间的预告先按发帖后半天内推算。推算仅供参考，以官方确认和你 Grok Bot 内的实际用量为准。",
  },
];

export function findResetTarget(idOrSlug: string | null | undefined): ResetTarget {
  const key = (idOrSlug ?? "").trim().toLowerCase();
  return RESET_TARGETS.find((t) => t.id === key || t.slug === key) ?? RESET_TARGETS[0]!;
}

export function targetHandleList(target: Pick<ResetTarget, "handle" | "handles">): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of [target.handle, ...target.handles.map((a) => a.handle)]) {
    const low = h.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      out.push(low);
    }
  }
  return out;
}

export function allResetHandles(): string[] {
  return [...new Set(RESET_TARGETS.flatMap((t) => targetHandleList(t)))];
}

function postKind(text: string): "reset_card" | "reset" | "credits" | "trial" | "quota" | "incident" | null {
  if (/[?？]|(?:will not|won't|not going to|no plans to|no more|不会|不再).{0,40}(?:reset|free|credit|重置|免费|赠送)|\bno free (?:tokens?|credits?)/i.test(text)) {
    return null;
  }
  if (/reset credit|one[- ]time(?: full)? reset|free full reset|clau\.de\/reset|发?重置卡|发卡/i.test(text)) {
    return "reset_card";
  }
  if (/\breset\s+(?:(?:has|just|has just)\s+)?(?:landed|lands|landing)\b/i.test(text)) return "reset";
  if (
    /(?:reset(?:ting)?|refill(?:ed)?).{0,55}(?:limits?|quotas?)|(?:limits?|quotas?).{0,55}reset|(?:global|we|all)\s+reset|\breset\s+(?:is\s+done|again)\b|额度.{0,8}重置|重置.{0,8}(?:额度|完成)|全员重置/i.test(
      text,
    )
  ) {
    return "reset";
  }
  if (/(?:free|bonus|complimentary) (?:[\d,.]+\s*)?(?:tokens?|credits?)|赠送.{0,12}(?:额度|积分|tokens?)|免费积分/i.test(text)) {
    return "credits";
  }
  if (/free (?:trial|access|until|through)|temporarily free|限时免费|免费试用/i.test(text)) {
    return "trial";
  }
  if (/(?:increas\w*|doubl\w*|rais\w*|reduc\w*) .{0,35}(?:quota|rate limit|usage limit)|(?:上调|提高|翻倍|下调).{0,10}额度/i.test(text)) {
    return "quota";
  }
  if (/service disruption|service outage|experiencing (?:an outage|elevated errors)|degraded|\binvestigating\b|\bwill debug\b|服务中断|服务异常|故障/i.test(text)) {
    return "incident";
  }
  return null;
}

export function quotaPost(targetId: string, text: string) {
  if (!text) return null;
  // 对于非专注产品账号的通用作者，要求至少与对应产品/额度相关；thsottiaux 等主推重置说明可不强制包含 codex 字样
  if (targetId === "grok-bot" && !/grok|limit|quota|reset|额度|重置/i.test(text)) return null;
  const kind = postKind(text);
  if (!kind) return null;
  if (kind === "reset" || kind === "reset_card") {
    const confirmed = /\b(?:reset (?:has |just |has just )?landed|is done|all done|completed|have reset|just reset|is live)\b|已完成|已重置|确认完成/i.test(text);
    const pending = !confirmed && (/\b(?:reset (?:lands|landing)|will|going to|tomorrow|soon|starting|upcoming)\b|即将|将于|明天/i.test(text));
    return { kind, status: pending ? "announced" : "effective" };
  }
  return { kind, status: kind === "incident" ? "reported" : "effective" };
}

/** Only explicit Pacific offsets. A by-time is a deadline, not confirmation. */
export function resetDeadline(text: string, published: string): string | null {
  const match = /\breset\s+(?:lands|landing)\s+by\s+(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)\s+(PST|PDT)\b/i.exec(text);
  if (!match) return null;
  const offset = match[4]!.toUpperCase() === "PST" ? 8 : 7;
  const hour = Number(match[1]) % 12 + (match[3]!.toLowerCase() === "pm" ? 12 : 0);
  const sent = Date.parse(published);
  if (!Number.isFinite(sent)) return null;
  const deadline = new Date(sent - offset * 3600000);
  deadline.setUTCHours(hour + offset, Number(match[2] ?? 0), 0, 0);
  if (deadline.getTime() < sent) deadline.setUTCDate(deadline.getUTCDate() + 1);
  return deadline.toISOString();
}
