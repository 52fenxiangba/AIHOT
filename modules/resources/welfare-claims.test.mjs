import assert from "node:assert/strict";
import test from "node:test";
import { daysUntil, isClaimed, monthEntries, nextBeijingMidnightCountdown, readClaims, setClaim, yuanSubtotal } from "./web/welfare-claims.ts";

const gift = { id: "gift", group: "daily", headline: "每日赠金", valueLabel: "≈¥0.30", expiresOn: null };
test("旧标记迁入月账、跨日追加、面额快照、撤销和月切换", () => {
  const old = readClaims({ gift: "2026-12-01", invalid: "2026-13-44" });
  const mark = (state, day, on, offer = gift) => setClaim(state, offer, day, on, [offer]);
  const day2 = mark(old, "2026-12-02", true);
  assert.equal(mark(day2, "2026-12-02", true), day2);
  const day3 = mark(day2, "2026-12-03", true, { ...gift, valueLabel: "¥1.10" });
  const entries = monthEntries(readClaims(JSON.parse(JSON.stringify(day3))), "2026-12-03", []);
  assert.deepEqual(entries.map(r => r.label), ["¥1.10", "≈¥0.30", ""]);
  assert.deepEqual(yuanSubtotal(entries), { priced: 2, yuan: 1.4 });
  const undo = mark(day3, "2026-12-03", false);
  assert.equal(isClaimed(gift, undo, "2026-12-03"), false);
  assert.equal(monthEntries(undo, "2026-12-03", []).length, 2);
  assert.equal(monthEntries(undo, "2027-01-01", []).length, 0);
  assert.equal(mark(undo, "2027-01-01", true, { ...gift, expiresOn: "2026-12-31" }), undo);
});
test("月度和一次性标记按原周期撤销，金额排除积分、美元与起步价", () => {
  for (const group of ["monthly", "other"]) {
    const offer = { ...gift, group };
    const state = setClaim({}, offer, "2026-12-01", true, []);
    assert.equal(isClaimed(offer, state, "2026-12-30"), true);
    assert.equal(isClaimed(offer, state, "2027-01-01"), group === "other");
    assert.deepEqual(monthEntries(setClaim(state, offer, "2026-12-30", false, []), "2026-12-30", []), []);
  }
  const labels = ["2 美元", "¥2 起", "30 积分", "免费", "¥5.05", "≈¥0.30"];
  assert.deepEqual(yuanSubtotal(labels.map(label => ({ label }))), { priced: 2, yuan: 5.35 });
});

test("每周周期跨周一自动重置，支持截止天数与北京时间次日刷新倒计时", () => {
  const weeklyOffer = { ...gift, id: "w1", group: "weekly" };
  const s = setClaim({}, weeklyOffer, "2026-12-10", true, []);
  assert.equal(isClaimed(weeklyOffer, s, "2026-12-13"), true);
  assert.equal(isClaimed(weeklyOffer, s, "2026-12-14"), false);
  assert.equal(daysUntil("2026-12-15", "2026-12-10"), 5);
  assert.equal(daysUntil("2026-12-10", "2026-12-10"), 0);
  assert.equal(nextBeijingMidnightCountdown(Date.parse("2026-12-10T11:13:00Z")), "还有 4 小时 47 分");
});
