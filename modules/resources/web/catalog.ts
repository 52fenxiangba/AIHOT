export function matchesSearch(query: string, terms: Array<string | undefined>): boolean {
  const value = query.trim().toLowerCase();
  return terms.some((term) => term?.toLowerCase().includes(value));
}

export type PriceQuote = {
  id: string; name: string; tier: string; context: string; modalities?:string[]; outputs?:string[];
  input: number; cached: number | null; output: number;
};

export function validTokenUsage(input: string, cached: string, output: string) {
  return [input, cached, output].every(v => /^\d+$/.test(v) && Number.isSafeInteger(Number(v))) && Number(cached) <= Number(input);
}

export function tokenEstimate(quote: PriceQuote, input: string, cached: string, output: string) {
  if (!validTokenUsage(input, cached, output)) return null;
  const [total, hits, generated] = [input, cached, output].map(Number);
  if (hits > 0 && quote.cached == null) return null;
  return ((total - hits) * quote.input + hits * (quote.cached ?? 0) + generated * quote.output) / 1_000_000;
}

export type EventStatus = "ongoing" | "upcoming" | "past";

export function eventStatus(start: string, end: string, today: string): EventStatus {
  if (today < start) return "upcoming";
  return today > end ? "past" : "ongoing";
}

export const GIB = 1024 ** 3;

export function weightSize(bytes: number): string {
  if (bytes <= 0) return "大小未知";
  return bytes >= GIB ? `${(bytes / GIB).toFixed(2)} GiB` : `${Math.ceil(bytes / (1024 ** 2))} MiB`;
}

export function modelUrl(base: string, id: string, fileName?: string, revision?: string): string {
  const path = (value: string) => value.split("/").map(encodeURIComponent).join("/");
  return `${base}/${path(id)}${fileName ? `/resolve/${revision && /^[a-f0-9]{40}$/i.test(revision) ? revision : "main"}/${path(fileName)}` : ""}`;
}
