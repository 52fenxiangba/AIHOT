export type WeightFile = { n: string; s: number };
export type Variant = { name: string; bytes: number; files: string[] };

export function ggufVariants(files: WeightFile[]): Variant[] {
  const groups = new Map<string, { name: string; total: number; parts: Map<number, WeightFile>; invalid: boolean }>();
  for (const file of files) {
    if (!/\.gguf$/i.test(file.n) || /(?:^|[\/_.-])(?:mmproj|imatrix|mtp|adapter|vision-projector)(?=[\/_.-]|$)/i.test(file.n)) continue;
    const shard = /-(\d+)-of-(\d+)\.gguf$/i.exec(file.n);
    const name = shard ? file.n.slice(0, shard.index) : file.n.slice(0, -5);
    const total = shard ? Number(shard[2]) : 1;
    const index = shard ? Number(shard[1]) : 1;
    const key = (shard ? "split:" : "single:") + name;
    const group = groups.get(key) ?? { name, total, parts: new Map<number, WeightFile>(), invalid: false };
    if (total !== group.total || index < 1 || index > total || group.parts.has(index) || !Number.isSafeInteger(file.s) || file.s <= 0) group.invalid = true;
    group.parts.set(index, file);
    groups.set(key, group);
  }
  const result = [];
  for (const group of groups.values()) {
    if (group.invalid || group.parts.size !== group.total) continue;
    const sorted = [...group.parts].sort(([a], [b]) => a - b).map(([, f]) => f);
    result.push({ name: group.name, bytes: sorted.reduce((n, f) => n + f.s, 0), files: sorted.map(f => f.n) });
  }
  return result;
}

export function suggestedVariant(variants: Variant[], budget: number) {
  let best: Variant | undefined;
  for (const v of variants) if (v.bytes <= budget && (!best || v.bytes > best.bytes)) best = v;
  return best;
}

export function weightCommand(id: string, paths: string[], source: string, shell: string, revision?: string) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(id) || !paths.length ||
      ![id, ...paths].every(p => !/[\\:*?"<>|\[\]\x00-\x1f\x7f‘’‚‛]/u.test(p) && p.split("/").every(s => s && s !== "." && s !== ".."))) return "";
  if (source !== "https://hf-mirror.com" && source !== "https://huggingface.co") return "";
  const ps = shell === "powershell";
  const quote = (s: string) => "'" + s.replaceAll("'", ps ? "''" : "'\"'\"'") + "'";
  const rev = revision && /^[a-f0-9]{40}$/i.test(revision) ? " --revision " + quote(revision) : "";
  const cmd = "hf download --local-dir " + quote("./weights/" + id) + rev + " -- " + [id, ...paths].map(quote).join(" ");
  return ps ? "& {\n  $previousEndpoint = $env:HF_ENDPOINT\n  try {\n    $env:HF_ENDPOINT = " + quote(source) + "\n    " + cmd + "\n  } finally {\n    $env:HF_ENDPOINT = $previousEndpoint\n  }\n}" : "HF_ENDPOINT=" + quote(source) + " " + cmd;
}
