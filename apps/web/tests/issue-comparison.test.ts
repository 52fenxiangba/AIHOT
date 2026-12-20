import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReportCitation, ReportDetail } from "@aihot/contracts/reports";
import { compareIssues } from "../app/features/report/issue-comparison.ts";

function citation(itemId: string, storyId?: string, available = true): ReportCitation {
  return { itemId, title: "同名标题", summary: null, sourceId: "one", sourceName: "来源", sourceUrl: "https://example.org/" + itemId,
    sourceIconUrl: null, firstParty: false, publishedAt: null, available, storyId };
}
function issue(key: string, highlights: ReportCitation[]): ReportDetail {
  return { key, highlights, sections: [], flashes: [], kind: "daily", title: key, generatedAt: key, issueNumber: 1, lead: null,
    leadItemId: null, overview: null, cover: null, metrics: {}, readingMinutes: 1, prev: null, next: null, mentions: [] };
}
test("对读按事件或原条目标识匹配，同名不合并，撤稿和重复引用不计数", () => {
  const a = issue("2026-12-01", [citation("1","shared"), citation("2"), citation("same")]);
  const b = issue("2026-12-02", [citation("3","shared"), citation("4"), citation("4"), citation("5",undefined,false), citation("same")]);
  const events = compareIssues(a,b);
  assert.deepEqual(events.map(e => [e.group,e.earlier.length,e.later.length]), [
    ["both",1,1], ["new",0,1], ["both",1,1], ["previous",1,0],
  ]);
});
