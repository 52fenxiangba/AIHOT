import type { ReportCitation, ReportDetail } from "@aihot/contracts/reports";

export function issueEvents(report: ReportDetail) {
  const events = new Map<string, ReportCitation[]>();
  const citations = [...report.highlights, ...report.sections.flatMap(section => section.items), ...report.flashes];
  for (const [index, c] of citations.entries()) {
    if (!c.available) continue;
    const key = c.storyId ? "story:" + c.storyId : c.itemId ? "item:" + c.itemId : c.sourceUrl ? "url:" + c.sourceUrl : report.key + ":" + index;
    const group = events.get(key) ?? [];
    if (!group.some(entry => entry === c || (c.itemId && entry.itemId === c.itemId) || (c.sourceUrl && entry.sourceUrl === c.sourceUrl))) group.push(c);
    events.set(key, group);
  }
  return events;
}

export function compareIssues(earlier: ReportDetail, later: ReportDetail) {
  const before = issueEvents(earlier);
  const after = issueEvents(later);
  return [...new Set([...after.keys(), ...before.keys()])].map(key => ({
    key,
    group: !before.has(key) ? "new" : after.has(key) ? "both" : "previous",
    earlier: before.get(key) ?? [],
    later: after.get(key) ?? [],
  }));
}
