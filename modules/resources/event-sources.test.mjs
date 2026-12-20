import test from "node:test";
import assert from "node:assert/strict";
import { eventCatalog } from "./event-sources.mjs";

test("date changes, removals, source outages and repeat collection", async () => {
  const lf = "https://lfaidata.foundation";
  const venue = { id: 7, status: "publish", title: "AI Workshop", url: lf + "/event/a", all_day: false, venue: [],
    start_date: "2026-12-02 22:00:00", end_date: "2026-12-02 23:00:00", utc_start_date: "2026-12-02 21:00:00", utc_end_date: "2026-12-02 22:00:00" };
  const gdg = { id: 2, title: "Gemini Lab", status: "Published", is_test: false, is_hidden: false,
    url: "https://gdg.community.dev/events/b/", start_date: "2026-12-02T18:00:00Z", end_date: "2026-12-02T20:00:00Z" };
  let gdgBody = { pagination: { current_page: 1 }, results: [gdg, {...gdg, id: 3, is_hidden: true}] };
  const get = async url => url.startsWith(lf) ? { events: [venue], total: 1, total_pages: 1 } : gdgBody;
  const first = await eventCatalog({ items: [{id:"legacy", officialUrl:null}] }, get);
  assert.equal(first.items.length, 3);
  assert.equal(first.items[1].startDate, "2026-12-03");
  assert.deepEqual(await eventCatalog(first,get),first);
  venue.end_date = venue.utc_end_date = "2026-12-05 12:00:00";
  gdgBody = {};
  const stale = await eventCatalog(first,get);
  assert.equal(stale.items[1].endDate,"2026-12-05");
  assert.deepEqual(stale.items[2],first.items[2]);
  gdgBody = { pagination: {current_page:1}, results: [] };
  assert.equal((await eventCatalog(stale,get)).items.length,2);
  await assert.rejects(eventCatalog(stale,async () => {throw Error("503")}));
});

test("论文截止只取完整论文行；不同会议独立保留成功记录，待公布会撤回旧时间", async () => {
  const { conferenceDeadlines } = await import("./conference-deadlines.mjs");
  const events = [{ id: "iclr-2027" }, { id: "icml-2027" }, { id: "other-2027" }];
  const row = (label, stamp) => '<tr><td><span>' + label + '</span></td><td><script>var deadline = "' + stamp + '";</script></td></tr>';
  const full = row("Abstract Submission Deadline", "2026/10/01 12:00:00 UTC") + row("Paper\n        Deadline", "2026/10/03 16:30:00 UTC");
  const previous = await conferenceDeadlines(events, { items: [] }, async () => full, Date.UTC(2026,9,1));
  assert.equal(previous.items.length, 2);
  assert.equal(previous.items[0].at, "2026-10-03T16:30:00.000Z");
  const next = await conferenceDeadlines(events, previous, async url => url.includes("iclr.cc") ? "<html>maintenance</html>" : "<tr><td>Full Paper Submission Deadline</td><td>TBD</td></tr>", Date.UTC(2026,9,2));
  assert.deepEqual(next.items[0], previous.items[0]);
  assert.equal(next.items[1].at, null);
  await assert.rejects(conferenceDeadlines(events, next, async () => row("Camera Ready Deadline", "2027/01/01 13:00:00 UTC")), /保留缓存/);
});
