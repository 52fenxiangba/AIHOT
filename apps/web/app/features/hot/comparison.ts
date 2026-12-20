import type { HotEntryView } from "@aihot/contracts/site";

export function compareHours(left: HotEntryView, right: HotEntryView, hours: number, at: string) {
  const end = Math.floor(Date.parse(at) / 3_600_000) * 3_600_000;
  const rows = Array.from({ length: hours + 1 }, (_, i) => {
    const offset = i - hours - 1;
    return {
      at: new Date(end + (i - hours) * 3_600_000).toISOString(),
      a: left.spark.at(offset) ?? null, b: right.spark.at(offset) ?? null,
    };
  });
  const paired = rows.filter(row => row.a !== null && row.b !== null);
  const leading = paired.filter(row => row.a! > row.b!).length;
  const tied = paired.filter(row => row.a === row.b).length;
  const peak = (key: "a" | "b") => rows.reduce<(typeof rows)[number] | null>((best, row) =>
    row[key] !== null && (!best || row[key]! >= best[key]!) ? row : best, null);
  const editorial = (entry: HotEntryView) => new Set(entry.participants.filter(p => p.kind === "editorial").map(p => p.name));
  const bSources = editorial(right);
  return { rows, leading, tied, trailing: paired.length - leading - tied, paired: paired.length,
    peakA: peak("a"), peakB: peak("b"), common: [...editorial(left)].filter(name => bSources.has(name)) };
}
