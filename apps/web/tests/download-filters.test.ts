import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { fakeApi, startWebServer, visit } from "./web-server.ts";

test("组合筛选权重格式与访问条件，切换镜像保留分片路径和版本", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aihot-weights-"));
  const web = await startWebServer(fakeApi(), { RESOURCE_CACHE_DIR: dir });
  try {
    const revision = "a".repeat(40);
    const parts = ["sub/Q4-01-of-02.GGUF", "sub/Q4-02-of-02.GGUF"];
    const model = { name: "公开模型", id: "org/open", gated: false, kind: "quant", files: parts.map(n => ({ n, s: 10 })), tiers: [], downloads: 5, likes: 0, revision };
    await writeFile(join(dir, "downloads-official.json"), JSON.stringify({ source: "https://huggingface.co/models", importedAt: "2026-12-03", items: [
      model, { ...model, name: "受限模型", id: "org/gated", gated: true, files: [{ n: "net.onnx", s: 10 }] },
    ] }));
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await visit(page, web.origin + "/downloads");
      await page.getByLabel("权重格式").selectOption("gguf");
      await page.getByLabel("访问条件").selectOption("gated");
      await expect(page.locator("main li h2")).toHaveCount(0);
      await page.getByLabel("访问条件").selectOption("open");
      await expect(page.locator("main li h2")).toHaveText(["公开模型"]);
      await page.getByText("下载文件（2）").click();
      await page.getByText("查看分片下载地址（2）").click();
      for (const host of ["https://huggingface.co", "https://hf-mirror.com"]) {
        await page.getByLabel("下载来源").selectOption(host);
        for (const part of parts) await expect(page.getByRole("link", { name: part })).toHaveAttribute("href", host + "/org/open/resolve/" + revision + "/" + part);
      }
    } finally { await browser.close(); }
  } finally { await web.stop(); await rm(dir, { recursive: true }); }
});
