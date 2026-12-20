import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { fakeApi, startWebServer } from "./web-server.ts";

test("Agent Skill installation follows the configured origin and discovers the live guide", async () => {
  const base = "https://news.example.org";
  const web = await startWebServer(fakeApi(), { SITE_URL: base });
  try {
    const page = load(await (await fetch(web.origin + "/agent")).text());
    assert.equal(page("#agent-tab-skill").attr("aria-selected"), "true");
    const install = page("#agent-panel a").attr("href");
    assert.equal(install, base + "/aihot-skill/README.md");
    for (const [name, content] of [["README.md", "/aihot-skill/SKILL.md"], ["SKILL.md", "/api/v1/agent"]]) {
      const res = await fetch(web.origin + "/aihot-skill/" + name);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /text\/markdown/);
      assert.ok((await res.text()).includes(base + content));
    }
    assert.equal((await fetch(web.origin + "/aihot-skill/missing.md")).status, 404);
  } finally { await web.stop(); }
});
