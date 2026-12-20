import { beijingDate } from "@aihot/contracts/time";

const domains = { iclr: "iclr.cc", icml: "icml.cc", neurips: "neurips.cc" };

function paperDeadline(html) {
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (!cells.some(([, cell]) => /^(?:Full Paper Submission Deadline|Paper Deadline)$/i.test(cell.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()))) continue;
    const stamp = row.match(/\bvar\s+\w+\s*=\s*["'](\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2}:\d{2}) UTC["']/);
    if (stamp) {
      const iso = stamp[1] + "-" + stamp[2] + "-" + stamp[3] + "T" + stamp[4] + ".000Z";
      if (new Date(iso).toISOString() === iso) return iso;
    }
    if (cells.some(([, cell]) => /^(TBD|TBA|To be (announced|determined))$/i.test(cell.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()))) return null;
  }
  throw Error("未识别完整论文截止时间");
}

export async function conferenceDeadlines(events, previous, get, now = Date.now()) {
  const items = [];
  let success = 0;
  for (const { id } of events) {
    const match = /^(iclr|icml|neurips)-(\d{4})$/.exec(id);
    if (!match) continue;
    const url = "https://" + domains[match[1]] + "/Conferences/" + match[2] + "/Dates";
    try {
      const at = paperDeadline(await get(url, true));
      items.push({ id, at, url, checked: beijingDate(now) });
      success++;
    } catch (error) {
      const old = previous.items.find(r => r.id === id);
      if (old) items.push(old);
      console.warn("deadlines", id, error.message);
    }
  }
  if (!success) throw Error("会议日期表均未能核实，保留缓存");
  console.log("deadlines checked=" + success + " available=" + items.filter(r => r.at).length);
  return { items };
}
