import assert from "node:assert/strict";
import test from "node:test";
import { welfareNews } from "./welfare-news.mjs";

test("直采保留大整数帖 ID，限官方作者，翻译一次，分页失败不推进游标", async () => {
  const id = "2127987172976529572", now = new Date().toISOString();
  let translations = 0;
  const request = async (address, options) => {
    const url = new URL(address);
    if (url.hostname.startsWith("status.")) return { incidents: [] };
    if (url.hostname.includes("deepl")) {
      translations++;
      assert.deepEqual(JSON.parse(options.body).text, ["We will reset Codex usage limits tomorrow."]);
      return { translations: [{ text: "我们将于明天重置 Codex 使用额度。" }] };
    }
    assert.equal(options.headers.Authorization, "Bearer example");
    return { meta: { result_count: 2 }, includes: { users: [{ id: "1", username: "thsottiaux" }] },
      data: [ { id, author_id: "1", text: "We will reset Codex usage limits tomorrow.", lang: "en", created_at: now },
        { id: "22", author_id: "1", text: "Should we reset Codex usage limits?", created_at: now } ] };
  };
  const options = { token: "example", translationKey: "test:fx", openFeed: false, request };
  const saved = await welfareNews({}, options);
  assert.equal(saved.events.length, 1);
  assert.equal(saved.cursor, id);
  assert.equal(saved.events[0].status, "announced");
  assert.match(saved.events[0].translation, /明天/);
  const next = await welfareNews(saved, options);
  assert.equal(next.events.length, 1);
  assert.equal(translations, 1);
  const failed = await welfareNews(next, { ...options, request: async (address, options) => {
    if (!address.startsWith("https://api.x.com/")) return request(address, options);
    if (address.includes("next_token=")) throw Error("HTTP 429");
    return { meta: { result_count: 0, next_token: "next" } };
  } });
  assert.equal(failed.cursor, id);
  assert.equal(failed.xCheckedAt, next.xCheckedAt);
  assert.deepEqual(failed.events, next.events);
});

test("无账号密钥时更新 Claude/Codex 公开事故，已恢复记录覆盖旧状态", async () => {
  let status = "investigating";
  const options = { token: "", translationKey: "", openFeed: false, request: async address => address.includes("status.claude.com") ? ({ incidents: [
    { id: "claude-1", name: "Claude Code rate limit issues", status, created_at: "2026-12-02T00:00:00Z" },
  ] }) : ({ incidents: [
    { id: "example", name: "Codex errors", status, created_at: "2026-12-02T00:00:00Z" },
    { id: "chat", name: "Chat only", status, created_at: "2026-12-01T00:00:00Z" },
  ] }) };
  const first = await welfareNews({}, options);
  assert.equal(first.events.filter(e => e.targetId === "codex").length, 1);
  assert.equal(first.events.filter(e => e.targetId === "claude").length, 1);
  status = "resolved";
  const next = await welfareNews(first, options);
  assert.equal(next.events.length, first.events.length);
  assert.ok(next.events.every(e => e.status === "resolved"));
});
