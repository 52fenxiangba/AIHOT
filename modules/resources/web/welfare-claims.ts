import { isValidDate } from "@aihot/contracts/time";

export type ClaimOffer = {
  id: string;
  group: string;
  headline: string;
  valueLabel: string;
  expiresOn: string | null;
  valueDetail?: string;
  howTo?: string;
  modelsSummary?: string;
  validity?: string;
};
type Entry = { id: string; day: string; title: string; label: string };
export type Claims = Record<string, string | Entry[]>;
// Keep the v1 id -> date fields readable by the previous release.
const journal = ":monthly-entries:";

export function readClaims(raw: unknown): Claims {
  const state: Claims = Object.create(null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
  for (const [id, value] of Object.entries(raw)) {
    if (id === journal && Array.isArray(value)) {
      state[id] = value.filter((r): r is Entry => r && typeof r.id === "string" && typeof r.title === "string" &&
        typeof r.label === "string" && typeof r.day === "string" && isValidDate(r.day));
    } else if (id !== journal && typeof value === "string" && isValidDate(value)) state[id] = value;
  }
  return state;
}

function weekKey(day: string): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ms)) return day;
  const d = new Date(ms);
  const offset = (d.getUTCDay() + 6) % 7;
  return new Date(ms - offset * 86400_000).toISOString().slice(0, 10);
}

export function isClaimed(offer: ClaimOffer, state: Claims, today: string) {
  const day = state[offer.id];
  if (typeof day !== "string") return false;
  if (offer.group === "daily") return day === today;
  if (offer.group === "weekly") return weekKey(day) === weekKey(today);
  if (offer.group === "monthly") return day.slice(0, 7) === today.slice(0, 7);
  return true;
}

export function monthEntries(state: Claims, today: string, offers: ClaimOffer[]) {
  const month = today.slice(0, 7);
  const saved = state[journal];
  const entries = Array.isArray(saved) ? saved.filter(r => r.day.startsWith(month)) : [];
  const recorded = new Set(entries.map(r => JSON.stringify([r.id, r.day])));
  for (const [id, day] of Object.entries(state)) {
    if (typeof day === "string" && day.startsWith(month) && !recorded.has(JSON.stringify([id, day]))) {
      entries.push({ id, day, title: offers.find(o => o.id === id)?.headline ?? id, label: "" });
    }
  }
  return entries.sort((a, b) => b.day.localeCompare(a.day));
}

export function setClaim(state: Claims, offer: ClaimOffer, today: string, mark: boolean, offers: ClaimOffer[]): Claims {
  if (mark === isClaimed(offer, state, today) || (mark && offer.expiresOn && offer.expiresOn < today)) return state;
  const entries = monthEntries(state, today, offers);
  const next = { ...state };
  if (mark) {
    next[offer.id] = today;
    next[journal] = [...entries, { id: offer.id, day: today, title: offer.headline, label: offer.valueLabel }];
  } else {
    const remaining = entries.filter(r => r.id !== offer.id || r.day !== state[offer.id]);
    next[journal] = remaining;
    const prior = remaining.find(r => r.id === offer.id);
    if (prior) next[offer.id] = prior.day;
    else delete next[offer.id];
  }
  return next;
}

export function parseYuanAmount(label: string): number | null {
  const amount = /^(?:≈\s*)?[¥￥]\s*(\d+)(?:\.(\d{1,2}))?$/.exec(label.trim());
  if (!amount) return null;
  return (Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0"))) / 100;
}

export function yuanSubtotal(entries: Entry[]) {
  let cents = 0;
  let priced = 0;
  for (const { label } of entries) {
    const yuan = parseYuanAmount(label);
    if (yuan === null) continue;
    cents += Math.round(yuan * 100);
    priced++;
  }
  return { yuan: cents / 100, priced };
}

export function daysUntil(expiresOn: string | null, today: string): number | null {
  if (!expiresOn || !isValidDate(expiresOn) || !isValidDate(today)) return null;
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
}

export function nextBeijingMidnightCountdown(nowMs: number): string {
  const bjMs = nowMs + 8 * 3600_000;
  const intoDay = ((bjMs % 86400_000) + 86400_000) % 86400_000;
  const remainMins = Math.max(1, Math.ceil((86400_000 - intoDay) / 60_000));
  const hours = Math.floor(remainMins / 60);
  const mins = remainMins % 60;
  return hours > 0 ? `还有 ${hours} 小时 ${mins} 分` : `还有 ${mins} 分`;
}
