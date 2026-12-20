import test from "node:test";
import assert from "node:assert/strict";
import { fakeApi,startWebServer } from "./web-server.ts";
test("福利雷达读取后台公告并在接口失败时保留历史公告", async () => {
  const url="https://x.com/thsottiaux/status/2127987172976529588";
  const data={codex:{count:2,recent:[{title:"新主题发布",url:"https://x.com/thsottiaux/status/19"}],
    events:[{id:"2127987172976529588",targetId:"codex",kind:"reset",status:"announced",announcedAt:new Date().toISOString(),title:"明天重置 Codex 额度",sourceUrl:url}]}};
  let failed=false;
  const web = await startWebServer(fakeApi((url,res) => {
    if (url.pathname === "/api/site/quota-sources") {
      if (failed) res.statusCode=503;
      return failed ? {} : data;
    }
  }));
  try {
    const read = async () => {
      const response=await fetch(web.origin+"/monitor");
      assert.equal(response.status,200);
      return (await response.text()).split("</main>")[0];
    };
    const html=await read();
    assert.match(html,/明天重置 Codex 额度/);
    assert.match(html,/新主题发布/);
    assert.match(html,/近 90 天已公开 2 条动态，其中 1 条匹配公告/);
    assert.ok(!html.includes("其他作者"));
    failed=true;
    const fallback=await read();
    assert.match(fallback,/后台 X 信源数据暂不可用/);
    assert.match(fallback,/历史收录/);
  } finally {await web.stop();}
});

