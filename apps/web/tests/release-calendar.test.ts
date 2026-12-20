import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("发布工作台的检索、近期范围、排行、版本对比及全量 CSV", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-report-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const now = new Date().toISOString();
    const projects = ["one", "two"].map(name => ({
      name, repo: "org/" + name, slug: name,
      releaseHistory: Array.from({length: 20}, (_,i) => ({
        tag: "v" + (20-i), published: new Date(Date.parse(now) - i * 3600000).toISOString(),
      })),
    }));
    projects[1]!.releaseHistory[19] = { tag: "old", published: "2000-01-01T00:00:00Z" };
    await writeFile(join(dir,"projects-official.json"), JSON.stringify({items:projects}));
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    try {
      const screen = await browser.newPage({viewport:{width:390,height:844}});
      await visit(screen, web.origin + "/release-calendar");
      await screen.getByLabel("近期发布").selectOption("7");
      await screen.getByRole("button",{name:"查看发布记录"}).click();
      await expect(screen.getByText(/39 条发布记录/)).toBeVisible();
      await screen.getByText("仓库发布次数排行").click();
      await expect(screen.locator("main ol li")).toHaveText(["org/one · 20 次","org/two · 19 次"]);
      const path = await screen.getByRole("link",{name:"导出匹配记录 CSV"}).getAttribute("href");
      const csv = await (await fetch(web.origin + path)).text();
      assert.equal(csv.trimEnd().split("\r\n").length,40);
      assert.ok(!csv.includes('"old"'));
      await screen.getByLabel("检索发布记录").fill("V20");
      await screen.getByRole("button",{name:"查看发布记录"}).click();
      await expect(screen.getByText(/2 条发布记录/)).toBeVisible();
      await expect(screen.getByRole("link",{name:"与上次收录版本比较"}).first()).toHaveAttribute("href","https://github.com/org/one/compare/v19...v20");
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir,{recursive:true}); }
});

test("发布日历按北京时间归月，仓库订阅兼容旧快照并正确编码版本标签", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-releases-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const release = { tag: "v1&test", published: "2026-11-30T18:00:00Z" };
    await writeFile(join(dir, "projects-official.json"), JSON.stringify({ items: [
      { slug: "a", repo: "org/a", name: "A", release },
      { slug: "b", repo: "org/b", name: "B", releaseHistory: [{ ...release, tag: "v2" }] },
      { slug: "c", repo: "org/c", name: "C", release },
    ] }));
    const page = await fetch(web.origin + "/release-calendar?month=2026-12&repo=org%2Fa");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /2026-12-01/);
    const response = await fetch(web.origin + "/release-calendar/rss?repo=org%2Fa");
    assert.match(response.headers.get("content-type") ?? "", /application\/rss\+xml/);
    const xml = await response.text();
    assert.equal(XMLValidator.validate(xml), true);
    const { item } = new XMLParser().parse(xml).rss.channel;
    assert.equal(item.title, "org/a · v1&test");
    assert.equal(item.link, "https://github.com/org/a/releases/tag/v1%26test");
    const all = await fetch(web.origin + "/release-calendar/rss");
    assert.equal(new XMLParser().parse(await all.text()).rss.channel.item.length, 3);
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const screen = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await visit(screen, web.origin + "/release-calendar");
      await screen.getByText(/选择发布仓库/).click();
      await screen.getByLabel("org/a", { exact: true }).check();
      await screen.getByLabel("查找仓库").fill("org/c");
      await screen.getByLabel("org/c", { exact: true }).check();
      await screen.getByRole("button", { name: "查看发布记录" }).click();
      const feed = screen.getByRole("link", { name: "订阅当前 2 个仓库的 RSS" });
      await expect(feed).toBeVisible();
      await screen.reload();
      const path = await feed.getAttribute("href");
      const combined = await fetch(web.origin + path + "&repo=org%2Fa");
      const channel = new XMLParser().parse(await combined.text()).rss.channel;
      assert.deepEqual(channel.item.map((r: {title: string}) => r.title), ["org/a · v1&test", "org/c · v1&test"]);
      assert.deepEqual(new URL(channel.link).searchParams.getAll("repo"), ["org/a", "org/c"]);
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});

test("版本范围、组织和版本变化共同作用于详情统计和导出", async () => {
  const dir = await mkdtemp(join(tmpdir(),"aihot-release-analysis-"));
  const web = await startWebServer(fakeApi(), {RESOURCE_CACHE_DIR:dir});
  try {
    const releases = ["v1.0.0","v1.1.0","v2.0.0"].map((tag,i) => ({tag,published:"2026-11-0"+(i+1)+"T01:00:00Z"}));
    const projects = ["org/a","other/b"].map(repo => ({repo,name:repo,slug:repo.split("/")[1],releaseHistory:releases}));
    await writeFile(join(dir,"projects-official.json"),JSON.stringify({items:projects}));
    const query = "owner=org&start=2026-11-02&end=2026-11-03&order=oldest";
    const csv = async (params:string) => (await (await fetch(web.origin+"/release-calendar/export?"+params)).text()).trim().split("\r\n").slice(1);
    const rows = await csv(query);
    assert.equal(rows.length,2);
    assert.match(rows[0]!,/v1\.1\.0/);
    assert.match(rows[1]!,/v2\.0\.0/);
    assert.deepEqual(await csv(query+"&latest=1"),[rows[1]]);
    assert.deepEqual(await csv(query+"&step="+encodeURIComponent("次版本")),[rows[0]]);
    const res = await fetch(web.origin+"/release-calendar?"+query);
    assert.equal(res.status,200);
    const html = (await res.text()).split("<script").join(" ");
    for (const text of ["每日发布分布","平均间隔 1.0 天","生成发布简报","org/a/tree/v2.0.0","org/a/archive/refs/tags/v2.0.0.zip"]) assert.ok(html.includes(text),text);
  } finally { await web.stop(); await rm(dir,{recursive:true}); }
});
