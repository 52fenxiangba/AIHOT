import test from "node:test";
import assert from "node:assert/strict";
import { groupSourcePosts } from "../apps/api/src/routes/quota-sources.ts";
import { quotaPost, resetDeadline, RESET_TARGETS } from "../packages/contracts/src/quota-post.ts";

test("信源公告按多作者映射匹配，支持 4 个监控目标与重置卡识别", async () => {
  const published = new Date();
  const data = groupSourcePosts([
    { handle: "thsottiaux", published, id: "2127987172976529588", text: "We will reset Codex usage limits tomorrow.", title: "明天重置 Codex 额度" },
    { handle: "thsottiaux", published, id: "2128395632465576043", text: "My dot just confirmed that the reset is done", title: "确认重置完成" },
    { handle: "thsottiaux", published, id: "19", text: "Codex shipped a new theme.", title: "新主题发布" },
    { handle: "ajambrosino", published, id: "2127000000000000001", text: "Codex one-time reset credit is live now", title: "Andrew 发重置卡" },
    { handle: "_mohansolo", published, id: "2129336314948681895", text: "Resetting Gemini quota for everyone!", title: "Antigravity 重置" },
    { handle: "claudedevs", published, id: "2120275296637321476", text: "Free full reset credit via clau.de/reset", title: "Claude 发重置卡" },
    { handle: "bot", published, id: "2119871982946971659", text: "We have reset weekly limits for all Grok Bot users.", title: "Grok Bot 重置" },
    { handle: "other", published, id: "18", text: "Codex usage limits reset", title: "其他作者" },
  ]);

  assert.deepEqual(
    RESET_TARGETS.map((t) => t.id),
    ["codex", "antigravity", "claude", "grok-bot"],
  );
  assert.equal(data.codex.count, 4);
  assert.equal(data.codex.events.length, 3);
  assert.equal(data.codex.events[0].status, "announced");
  assert.equal(data.codex.events[1].status, "effective");
  assert.equal(data.codex.events[2].kind, "reset_card");
  assert.equal(data.antigravity.events.length, 1);
  assert.equal(data.claude.events[0].kind, "reset_card");
  assert.equal(data["grok-bot"].events.length, 1);
  assert.equal(quotaPost("codex", "Will we reset tomorrow?"), null);
});

test("Codex 短预告和确认分别进入日历，保留 X 帖号", () => {
  const rows = [
    ["2131494304573215049", "Reset lands by 8pm PST. Enjoy."],
    ["2131602423676641488", "Happy GPT-6.3 Astra day. Reset landed."],
  ] as const;
  const result = groupSourcePosts(rows.map(([id, text]) => ({
    id, text, title: text, handle: "thsottiaux", published: new Date(),
  })));
  assert.deepEqual(result.codex.events.map(e => [e.id, e.status]), [
    [rows[0][0], "announced"], [rows[1][0], "effective"],
  ]);
  assert.equal(resetDeadline(rows[0][1], "2026-12-11T21:00:18Z"), "2026-12-12T04:00:00.000Z");
  assert.equal(resetDeadline(rows[1][1], "2026-12-12T04:09:55Z"), null);
  assert.equal(quotaPost("codex", "Has the reset landed?"), null);
  assert.equal(quotaPost("codex", "The patch landed."), null);
});
