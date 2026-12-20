import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("日历按北京时间跨年，统计全部匹配活动并按举办月或截止月分组", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-calendar-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const event = (id: string, startDate: string, endDate = startDate) => ({
      id, name: id, aliases: [], location: "线上", region: "online", eventType: "conf", startDate, endDate,
      recordUrl: id === "跨年会议" ? "https://example.org/replay" : null,
    });
    const upcoming = Array.from({ length: 31 }, (_, i) => event("一月会议" + i, "2027-01-02"));
    const items = [event("跨年会议", "2026-12-30", "2027-01-01"), event("年末论坛", "2026-12-31"), ...upcoming];
    const save = () => writeFile(join(dir, "events-official.json"), JSON.stringify({ source: "organizer-calendars", items }));
    await save();
    await writeFile(join(dir, "deadlines-official.json"), JSON.stringify({ items: [
      { id: "一月会议0", at: "2026-12-31T15:59:59Z", checked: "2026-12-30", url: "https://example.org/dates" },
    ] }));
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.clock.install({ time: new Date("2026-12-31T15:59:00Z") });
      await visit(page, web.origin + "/events");
      const status = page.getByLabel("活动状态");
      await expect(status.getByRole("option", { name: "进行中（2）" })).toHaveCount(1);
      await expect(page.getByText("仅今天")).toBeVisible();
      await expect(page.getByRole("heading", { name: /1 月 · 即将举办.*31 场/ })).toBeVisible();
      await expect(page.locator("main ol li")).toHaveCount(30);
      const downloaded = async (name: string) => {
        const ready = page.waitForEvent("download");
        await page.getByRole("button", { name, exact: true }).first().click();
        return readFile((await (await ready).path())!, "utf8");
      };
      const batch = await downloaded("导出当前结果（33 场）");
      expect(batch.match(/BEGIN:VEVENT/g)).toHaveLength(33);
      expect(batch).toContain("DTSTART;VALUE=DATE:20261230\r\nDTEND;VALUE=DATE:20270102");
      expect(await downloaded("导出投稿截止时间")).toContain("DTSTART:20261231T155959Z");
      await page.getByRole("button", { name: /显示更多活动/ }).click();
      await expect(page.locator("main ol li")).toHaveCount(33);
      await page.getByLabel("搜索活动").fill("跨年");
      await expect(status.getByRole("option", { name: "即将举办（0）" })).toHaveCount(1);
      await expect(page.getByText("距结束 1 天")).toBeVisible();
      await page.getByRole("button", { name: "清空筛选" }).click();
      await page.getByRole("button", { name: "7 日内投稿截止" }).click();
      await expect(page.getByRole("heading", { name: /12 月 · 投稿截止.*1 场/ })).toBeVisible();
      await page.clock.fastForward(60000);
      await expect(page.getByText(/没有匹配的条目/)).toBeVisible();
      await page.getByRole("button", { name: "清空筛选" }).click();
      await expect(page.getByText("今天结束")).toBeVisible();
      await status.selectOption("past");
      await expect(page.getByText("已结束 1 天")).toBeVisible();
      await status.selectOption("");
      await page.getByLabel("举办月份").fill("2027-01");
      await expect(page.getByRole("heading", { name: "跨年会议" })).toHaveCount(1);
      await expect(status.getByRole("option", { name: "全部状态（32）" })).toHaveCount(1);
      items.push(event("新同步的论坛", "2027-01-03"));
      await save();
      await page.reload();
      await expect(status.getByRole("option", { name: "即将举办（32）" })).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole("button", { name: "仅看有回放" }).click();
      await page.getByLabel("搜索活动").fill("跨年");
      const link = page.getByRole("link", { name: "打开可分享的筛选链接" });
      const href = await link.getAttribute("href");
      await visit(page, web.origin + "/events" + href);
      await expect(page.getByLabel("搜索活动")).toHaveValue("跨年");
      await expect(page.getByRole("button", { name: "仅看有回放" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("main ol li")).toHaveCount(1);
      expect((await downloaded("导出活动日程")).match(/BEGIN:VEVENT/g)).toHaveLength(1);
      await expect(page.getByRole("link", { name: "活动回放" })).toHaveAttribute("href", "https://example.org/replay");
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});
