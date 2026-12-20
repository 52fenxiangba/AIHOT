import test from "node:test";
import assert from "node:assert/strict";
import {localizeCatalog} from "./localize.mjs";
test("榜单重复条目只翻译一次，简介更新会重译，失败保留已有译文",async()=>{
  const row={repo:"example/reader",description:"Extract tables from scans"};
  const catalog=()=>({items:[],board:{rows:[{...row}],growth:[{...row}]},newest:{rows:[{...row}]}});
  let calls=0;
  const send=async(_url,opts)=>{calls++;assert.deepEqual(JSON.parse(opts.body).text,[row.description]);return Response.json({translations:[{text:"从扫描件提取表格。"}]});};
  const first=await localizeCatalog("skills",catalog(),{},"test",send);
  assert.equal(first.newest.rows[0].zh,"从扫描件提取表格。");
  const second=await localizeCatalog("skills",catalog(),first,"test",send);
  assert.equal(calls,1);
  row.description="Convert notes to slides";
  const next=catalog();
  next.board.rows.push({repo:"another/repo",description:"Extract tables from scans"});
  const offline=await localizeCatalog("skills",next,second,"test",async()=>new Response("",{status:503}));
  assert.equal(offline.board.rows[1].zh,"从扫描件提取表格。");
  assert.equal(offline.board.rows[0].zh,undefined);
});
