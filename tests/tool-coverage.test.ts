import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { readToolCoverage } from "@aihot/backend/publication/tool-coverage";
import { ITEM_COLUMNS, ITEM_FROM, toFeedItemSummary, type ItemRow } from "@aihot/backend/publication/items";
import { mediaSource, report } from "./topic-fixtures.ts";

before(async () => {
  await sql`INSERT INTO sources (id, name, kind, tier, participation_mode) VALUES (${mediaSource}, 'Fixture', 'rss', 'T2', 'editorial')`;
});
after(async () => { await stopBoss(); await closeDb(); });
test("同稿多个别名计一次并排除未发布、撤回和词中误匹配", async () => {
  const at = new Date("2012-01-01");
  const first = await report({ at, title: "深度求索 DeepSeek 深度求索" });
  await report({ at, title: "DeepSeeker" });
  await report({ at: new Date("2012-02-01"), title: "DeepSeek future" });
  const hidden = await report({ at, title: "DeepSeek withdrawn" });
  await sql`UPDATE publications SET visibility='withdrawn' WHERE article_id=${hidden}`;
  const result = await readToolCoverage(new Date("2012-01-02"));
  assert.equal(result.deepseek.total, 1);
  assert.equal(result.deepseek.recent[0].id, first);
  await sql`UPDATE articles SET cover = '{"url":"https://example.org/cover.jpg"}'::jsonb WHERE id=${first}`;
  const picture = async () => {
    const [row] = await sql<ItemRow[]>`SELECT ${ITEM_COLUMNS} ${ITEM_FROM} WHERE p.article_id=${first}`;
    return toFeedItemSummary(row).newsPicture;
  };
  await sql`UPDATE publications SET body_mode='full', suppress_original=false WHERE article_id=${first}`;
  assert.match((await picture())?.cover ?? "", /img-proxy/);
  await sql`UPDATE publications SET body_mode='summary', suppress_original=true WHERE article_id=${first}`;
  assert.equal((await picture())?.cover, null);
  await sql`UPDATE publications SET body_mode='summary', suppress_original=false WHERE article_id=${first}`;
  assert.equal((await picture())?.cover, null);
});
