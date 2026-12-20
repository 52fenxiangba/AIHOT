import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { migrationPlan } from "../../../scripts/migration-safety.ts";
import {
  defaultDisplayName,
  hashPassword,
  normalizeEmail,
  verifyPassword,
} from "../backend/auth.ts";
import { mergeSyncDocs } from "../backend/sync.ts";
import { isThreadCategory } from "../backend/threads.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

const starItem = (id: string, title: string) => ({
  id,
  title,
  summary: null,
  sourceName: "测试来源",
  savedAt: "2026-12-10T00:00:00.000Z",
  publishedAt: "2026-12-10T00:00:00.000Z",
  score: 9,
  aiSelected: false,
});

const claimItem = (id: string, day: string) => ({
  id,
  day,
  title: `福利 ${id}`,
  label: "已领取",
});

test("auth: 密码哈希与校验", () => {
  const hash = hashPassword("StrongPass123!");
  assert.ok(hash.startsWith("scrypt:"));
  assert.equal(verifyPassword("StrongPass123!", hash), true);
  assert.equal(verifyPassword("wrong-pass", hash), false);
  assert.equal(verifyPassword("StrongPass123!", null), false);
  assert.equal(verifyPassword("StrongPass123!", "invalid-format"), false);
});

test("auth: 邮箱规范化与默认昵称", () => {
  assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail(""), null);
  assert.equal(defaultDisplayName("alice_zhang@example.com"), "alice_zhang");
  assert.equal(defaultDisplayName("alice.zhang@example.com"), "alicezhang");
});

test("sync: CRDT 双向合并保留新增与最新删除标记", () => {
  const id1 = "a1b2c3d4e5f6";
  const id2 = "b2c3d4e5f6a1";
  const id3 = "c3d4e5f6a1b2";

  const cloud = {
    stars: {
      [id1]: { v: starItem(id1, "旧标题"), t: 100 },
      [id2]: { v: starItem(id2, "云端保留"), t: 200 },
    },
    claims: {
      "welfare-a": { v: claimItem("welfare-a", "2026-12-09"), t: 100 },
    },
  };
  const incoming = {
    stars: {
      [id1]: { v: starItem(id1, "新标题"), t: 300 },
      [id2]: { v: null, t: 250 },
      [id3]: { v: starItem(id3, "本地新增"), t: 150 },
    },
    claims: {
      "welfare-b": { v: claimItem("welfare-b", "2026-12-10"), t: 200 },
    },
  };

  const merged = mergeSyncDocs(cloud, incoming);
  assert.equal(merged.stars[id1]?.v?.title, "新标题");
  assert.equal(merged.stars[id1]?.t, 300);
  assert.deepEqual(merged.stars[id2], { v: null, t: 250 });
  assert.equal(merged.stars[id3]?.v?.title, "本地新增");
  assert.equal(merged.claims["welfare-a"]?.v?.day, "2026-12-09");
  assert.equal(merged.claims["welfare-b"]?.v?.day, "2026-12-10");
});

test("threads: 分类校验", () => {
  assert.equal(isThreadCategory("discussion"), true);
  assert.equal(isThreadCategory("models"), true);
  assert.equal(isThreadCategory("tools"), true);
  assert.equal(isThreadCategory("show"), true);
  assert.equal(isThreadCategory("qa"), true);
  assert.equal(isThreadCategory("unknown"), false);
});

test("migrations: 全部 0200-0207 迁移满足安全规则", () => {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.equal(files.length, 8);
  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    const plan = migrationPlan(sql);
    assert.ok(plan.kind === "transaction" || plan.kind === "index", `${file} 迁移计划类型意外: ${plan.kind}`);
  }
});
