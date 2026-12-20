import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import type { HotEntryView } from "@aihot/contracts/site";
import { compareHours } from "../app/features/hot/comparison.ts";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

const at = "2026-12-05T02:24:00Z";
function entry(id: string, rank: number, spark: Array<number | null>): HotEntryView {
  return { rank, story:{publicId:id,title:"事件"+id}, heat: 12, trend:"up", trendPct:10,
    badges:[], participantCount:2,sourceCount:2,sourceNames:["日报", id],
    participants:[{name:"日报",kind:"editorial"},{name:id,kind:"editorial"},{name:"热搜",kind:"signal"}],
    spark,summary:null,latest:"进展"+id,cover:null };
}
const a = entry("A",1,[0,null,5,5]);
const b = entry("B",2,[2,3,null,5]);
test("compare aligned completed hourly samples, including zero and missing hours", () => {
  const c = compareHours(a,b,6,at);
  assert.equal(c.rows.length,7);
  assert.equal(c.rows.at(-1)?.at,"2026-12-05T02:00:00.000Z");
  assert.deepEqual([c.leading,c.trailing,c.tied,c.paired],[0,1,1,2]);
  assert.deepEqual(c.common,["日报"]);
  assert.equal(c.peakA?.at,c.rows.at(-1)?.at);
  assert.equal(compareHours(entry("C",3,[]),b,24,at).peakA,null);
});
test("mobile comparison supports sharing selection, text export and automatic withdrawal", async () => {
  let entries = [a,b,entry("C",3,[1,10])];
  const web = await startWebServer(fakeApi(url => url.pathname === "/api/site/hot" ? {computedAt:at,entries,windowHours:48} : undefined));
  try {
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    try {
      const page = await browser.newPage({viewport:{width:390,height:844}});
      await visit(page,web.origin+"/hot/compare");
      await expect(page.getByLabel("事件甲",{exact:true})).toHaveValue("A");
      await page.getByLabel("对比时段").selectOption("6");
      await page.getByRole("button",{name:"交换事件"}).click();
      await expect(page.getByLabel("事件乙",{exact:true})).toHaveValue("A");
      const url = new URL(page.url());
      assert.deepEqual([url.searchParams.get("a"),url.searchParams.get("b"),url.searchParams.get("hours")],["B","A","6"]);
      await page.clock.install();
      await page.reload();
      await expect(page.getByRole("row")).toHaveCount(8);
      await expect(page.getByRole("link",{name:"事件B",exact:true})).toHaveAttribute("href","/story/B");
      const downloading = page.waitForEvent("download");
      await page.getByRole("button",{name:"导出逐小时明细"}).click();
      const file = await downloading;
      assert.match(await readFile((await file.path())!,"utf8"),/甲：事件B/);
      entries = [a];
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(page.getByText(/需要两个不同的在榜事件/)).toBeVisible();
      entries = [a,b];
      await page.clock.fastForward(60001);
      await expect(page.getByRole("button",{name:"导出逐小时明细"})).toBeVisible();
    } finally { await browser.close(); }
  } finally { await web.stop(); }
});
