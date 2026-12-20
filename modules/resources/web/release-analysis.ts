export type ReleaseEntry = { repo: string; day: string; published: string; tag: string; url: string };

export function versionStep(tag: string, previous?: string) {
  const parse = (s?: string) => /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[\w.-]+)?$/i.exec(s ?? "")?.slice(1).map(Number);
  const a = parse(previous), b = parse(tag);
  if (!a || !b) return "未分类";
  for (const [i,label] of ["主版本","次版本","补丁"].entries()) {
    if (a[i] !== b[i]) return b[i]! > a[i]! ? label : "未分类";
  }
  return "未分类";
}

export function releaseStats(rows: ReleaseEntry[]) {
  const daily = new Map<string,number>();
  const byRepo = new Map<string,ReleaseEntry[]>();
  for (const r of rows) {
    daily.set(r.day,(daily.get(r.day) ?? 0)+1);
    const group = byRepo.get(r.repo);
    if (group) group.push(r); else byRepo.set(r.repo,[r]);
  }
  const cadence = [...byRepo].map(([repo,items]) => {
    const times = items.map(r=>Date.parse(r.published)).sort((a,b)=>a-b);
    const meanDays = times.length > 1 ? (times.at(-1)!-times[0]!)/(times.length-1)/86400000 : null;
    return {repo,count:items.length,meanDays};
  }).sort((a,b)=>b.count-a.count || a.repo.localeCompare(b.repo));
  return {daily:[...daily].sort(([a],[b])=>b.localeCompare(a)),cadence};
}
