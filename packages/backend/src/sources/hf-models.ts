import { FetchError, type Candidate } from "./types.ts";

export function hubModelOwner(address: string) {
  const url = new URL(address);
  const owner = url.searchParams.get("author") ?? "";
  if (url.origin !== "https://huggingface.co" || url.pathname !== "/api/models" || url.username || url.password || !/^[\w-]+$/.test(owner)) {
    throw new FetchError("模型信源需要带 author 的 Hugging Face 官方模型列表地址");
  }
  return owner;
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function hubModelEntries(data: unknown, owner: string, sourceName: string): Candidate[] {
  if (!Array.isArray(data)) throw new FetchError("模型列表响应格式异常");
  const entries: Candidate[] = [];
  for (const value of data) {
    const row = object(value);
    if (row.private === true) continue;
    const id = typeof row.id === "string" ? row.id : "";
    const parts = /^([\w-]+)\/([\w.-]+)$/.exec(id);
    if (row.private !== false || !parts || parts[1].toLowerCase() !== owner.toLowerCase() || ["..","."].includes(parts[2])) {
      throw new FetchError("模型仓库缺少公开状态或账号与信源不符");
    }
    const at = typeof row.createdAt === "string" ? new Date(row.createdAt) : null;
    if (!at || !Number.isFinite(at.getTime())) throw new FetchError("模型仓库缺少创建日期");
    const config = object(row.config), language = object(config.text_config);
    const architecture = Array.isArray(config.architectures) ? config.architectures.find(a => typeof a === "string" && a) : null;
    const total = object(row.safetensors).total;
    const active = language.num_active_parameters ?? config.num_active_parameters;
    const context = language.max_position_embeddings ?? config.max_position_embeddings;
    const specs = [];
    if (typeof row.pipeline_tag === "string") specs.push("任务为 " + row.pipeline_tag);
    if (architecture || typeof config.model_type === "string") specs.push("架构为 " + (architecture || config.model_type));
    if (positive(total)) specs.push("Safetensors 记录的参数量为 " + total.toLocaleString("zh-CN"));
    if (positive(active)) specs.push("配置标注的激活参数量为 " + active.toLocaleString("zh-CN"));
    if (positive(context)) specs.push("配置中的最大位置数为 " + context.toLocaleString("zh-CN"));
    const title = sourceName + " · " + parts[2];
    const text = `${owner} 在 Hugging Face 的公开模型仓库 ${id} 创建于 ${at.toISOString().slice(0,10)}（UTC）。`
      + (specs.length ? specs.join("，") + "。" : "");
    entries.push({ title, url: "https://huggingface.co/" + id, author: owner, language: "zh",
      publishedAt: at, publicationTime: at.toISOString(), excerpt: text, bodyText: text, bodyStatus: "ok",
      raw: { externalId: typeof row._id === "string" ? row._id : null } });
  }
  return entries;
}
