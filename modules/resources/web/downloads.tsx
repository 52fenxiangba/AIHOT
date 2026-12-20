import { modelPurpose } from "./purpose.ts";
import { AddToPlan, DownloadPlan } from "./download-plan.tsx";
import { useLoaderData } from "react-router";
import { useMemo, useState } from "react";
import { buttonClass, Select } from "@aihot/web/components/ui/Controls";
import { edgeTtl } from "@aihot/web/lib/api.server";
import { readResource } from "./resources.server.ts";
import { GIB, matchesSearch, modelUrl, weightSize } from "./catalog.ts";
import { ggufVariants, suggestedVariant, weightCommand, type Variant } from "../weight-files.ts";
import { ExternalLink, NoResults, ResourcePage, SearchInput, resourceHandle, resourceMeta } from "./shared.tsx";

export const loader = () => readResource("downloads");
export const handle = resourceHandle;
export const headers = () => edgeTtl(300);
export const meta = resourceMeta("downloads", "查找模型仓库和量化权重，按显存估算筛选，复制文件下载命令。");

type Model = Awaited<ReturnType<typeof loader>>["items"][number];
const hub = "https://huggingface.co";
const mirror = "https://hf-mirror.com";
const PAGE_SIZE = 24;
const kinds: Record<string, string> = { official: "官方原版", quant: "量化版本", community: "社区版本", unclassified: "未分类" };
const memoryOptions = [4, 6, 8, 12, 16, 24, 32, 48, 64, 80, 96, 128];

function ModelFiles({ model, variants, suggestion }: { model: Model; variants: Variant[]; suggestion?: Variant }) {
  const [choice, setChoice] = useState("");
  const [source, setSource] = useState(hub);
  const [shell, setShell] = useState("bash");
  const [copyStatus, setCopyStatus] = useState("");
  const selected = choice || (suggestion ? "group:" + suggestion.files[0] : variants[0] ? "group:" + variants[0].files[0] : "file:" + model.files[0]?.n);
  const variant = variants.find(v => selected === "group:" + v.files[0]);
  const file = model.files.find(f => selected === "file:" + f.n);
  if (!variant && !file) return <p className="text-ui-label text-ink-3">暂无文件明细，可打开仓库查看。</p>;
  const paths = variant?.files ?? [file!.n];
  const copyText = weightCommand(model.id, paths, source, shell, model.revision);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label={`${model.name} 权重文件`} className="w-full max-w-full sm:max-w-[32rem]" value={selected} onChange={(e) => { setChoice(e.target.value); setCopyStatus(""); }}>
          {variants.length > 0 && <optgroup label="完整 GGUF 权重">{variants.map(v => <option key={v.files[0]} value={"group:" + v.files[0]}>{v.name} · {v.files.length} 个文件 · {weightSize(v.bytes)}</option>)}</optgroup>}
          <optgroup label="单个文件">{model.files.map(entry => <option key={entry.n} value={"file:" + entry.n}>{entry.n} · {weightSize(entry.s)}</option>)}</optgroup>
        </Select>
        <Select aria-label="下载来源" value={source} onChange={(e) => { setSource(e.target.value); setCopyStatus(""); }}>
          <option value={hub}>Hugging Face</option>
          <option value={mirror}>HF 镜像</option>
        </Select>
        <Select aria-label="命令终端" value={shell} onChange={e => { setShell(e.target.value); setCopyStatus(""); }}>
          <option value="bash">Bash</option><option value="powershell">PowerShell</option>
        </Select>
        {paths.length === 1 && <ExternalLink href={modelUrl(source, model.id, paths[0], model.revision)}>下载所选文件</ExternalLink>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-all rounded-control bg-bg-sunk px-3 py-2 text-ui-caption-lg text-ink">{copyText || "此路径请在模型仓库中下载。"}</code>
        <button type="button" disabled={!copyText} className={buttonClass("secondary", "sm")} onClick={async () => {
          try {
            await navigator.clipboard.writeText(copyText);
            setCopyStatus("已复制命令");
          } catch {
            setCopyStatus("可选中命令手动复制");
          }
        }}>复制命令</button>
      </div>
      <p className="text-ui-caption text-ink-4">{variant ? "此命令包含所选 GGUF 主权重的全部 " + paths.length + " 个文件。多模态投影等附加组件请按仓库说明下载。" : "此命令只下载所选文件。"}</p>
      {paths.length > 1 && <details>
        <summary className="cursor-pointer text-ui-label">查看分片下载地址（{paths.length}）</summary>
        <ul className="divide-y divide-line">{paths.map(path => <li className="break-all" key={path}>
          <ExternalLink href={modelUrl(source, model.id, path, model.revision)}>{path}</ExternalLink>
        </li>)}</ul>
      </details>}
      <AddToPlan model={model} paths={paths} />
      {copyStatus && <p role="status" className="text-ui-caption text-ink-3">{copyStatus}</p>}
    </div>
  );
}

function ModelRow({ model, memory, official, variants }: { model: Model; memory: number; official: boolean; variants: Variant[] }) {
  const [expanded, setExpanded] = useState(false);
  const [showAllVariants, setShowAllVariants] = useState(false);
  const suggestion = suggestedVariant(variants, memory * GIB * 0.85);
  const shownVariants = showAllVariants
    ? variants
    : suggestion && !variants.slice(0, 8).includes(suggestion)
      ? [suggestion, ...variants.slice(0, 7)]
      : variants.slice(0, 8);
  return (
    <li className="min-w-0 border-t border-line py-4">
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="break-words text-ui-body-plus font-semibold text-ink">{model.name}</h2><p>{modelPurpose(model)}</p>
          <p className="mt-1 break-all text-ui-caption-lg text-ink-3">
            {official && !model.direct && "历史收录 · "}{model.id} · {kinds[model.kind] ?? model.kind}{model.license && ` · ${model.license}`}{model.gated && " · 需申请访问"}
          </p>
          {model.direct && <p className="mt-1 text-ui-caption-lg text-ink-3">Hugging Face · 下载 {model.downloads.toLocaleString("zh-CN")} · 喜欢 {model.likes.toLocaleString("zh-CN")}</p>}
          {model.base && <p className="mt-1 break-all text-ui-caption text-ink-4">基础模型 {model.base}</p>}
        </div>
        <div className="flex flex-wrap gap-x-3">
          <ExternalLink href={modelUrl(hub, model.id)}>模型仓库</ExternalLink>
          <ExternalLink href={modelUrl(mirror, model.id)}>镜像</ExternalLink>
        </div>
      </div>
      {suggestion && <p className="my-2 break-words text-ui-label text-accent">预算内最大 GGUF 档位 · {suggestion.name} · {weightSize(suggestion.bytes)}</p>}
      {variants.length > 0 && (
        <div className="my-2 space-y-1.5">
          <ul aria-label="可下载的完整 GGUF 档位" className="flex flex-wrap gap-1.5 text-ui-caption-lg text-ink-3">
            {shownVariants.map(v => <li key={v.files[0]} className={`max-w-full break-all rounded-control border border-line px-2 py-1 ${suggestion === v ? "bg-accent-soft text-accent" : ""}`}>{v.name} · {weightSize(v.bytes)}</li>)}
          </ul>
          {variants.length > 8 && (
            <button type="button" onClick={() => setShowAllVariants(!showAllVariants)} className="text-ui-caption text-accent hover:underline">
              {showAllVariants ? "收起档位" : `展开全部 ${variants.length} 个 GGUF 档位`}
            </button>
          )}
        </div>
      )}
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-ui-label text-ink-2">下载文件（{model.files.length}）</summary>
        {expanded && <ModelFiles key={memory} model={model} variants={variants} suggestion={suggestion} />}
      </details>
    </li>
  );
}

export default function DownloadsPage() {
  const catalog = useLoaderData<typeof loader>();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [memory, setMemory] = useState(0);
  const [page, setPage] = useState(1);
  const [author, setAuthor] = useState("");
  const [sort, setSort] = useState("downloads");
  const [format, setFormat] = useState("");
  const [access, setAccess] = useState("");
  const authors = [...new Set(catalog.items.map(m => m.id.split("/")[0]!))].sort((a,b) => a.localeCompare(b));
  const rows = useMemo(() => catalog.items.map(model => ({
    model, variants: ggufVariants(model.files), hasGGUF: model.files.some(f => /\.gguf$/i.test(f.n)) || model.tiers.length > 0,
  })), [catalog.items]);
  const budget = memory * GIB * 0.85;
  const items = rows.filter(({ model, variants, hasGGUF }) => (!kind || model.kind === kind) &&
    (!author || model.id.split("/")[0] === author) &&
    (!access || (access === "open" ? model.gated === false : model.gated === true)) &&
    (!format || model.files.some(file => file.n.toLowerCase().endsWith("." + format))) &&
    (!memory || (hasGGUF ? !!suggestedVariant(variants, budget) : model.totalBytes > 0 && model.totalBytes <= budget)) &&
    matchesSearch(query, [model.id, model.name, model.base, model.author, model.license, model.vendor]))
    .sort((a, b) => (sort === "likes" ? b.model.likes - a.model.likes : b.model.downloads - a.model.downloads) || a.model.id.localeCompare(b.model.id));
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  return (
    <ResourcePage path="downloads" source={catalog.source} importedAt={catalog.importedAt}>
      <DownloadPlan models={catalog.items} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput aria-label="搜索模型" placeholder="搜索模型、组织或许可证" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <Select aria-label="发布账号" value={author} onChange={e => { setAuthor(e.target.value); setPage(1); }}>
          <option value="">全部发布账号</option>{authors.map(id => <option key={id}>{id}</option>)}
        </Select>
        <Select aria-label="仓库排序" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
          <option value="downloads">下载量优先</option><option value="likes">点赞数优先</option>
        </Select>
        <Select aria-label="权重格式" value={format} onChange={e => { setFormat(e.target.value); setPage(1); }}>
          <option value="">全部权重格式</option>
          {["gguf", "safetensors", "onnx", "bin", "ggml", "pth", "pt", "tflite"].map(ext => <option key={ext} value={ext}>.{ext}</option>)}
        </Select>
        <Select aria-label="访问条件" value={access} onChange={e => { setAccess(e.target.value); setPage(1); }}>
          <option value="">全部访问条件</option><option value="open">无需申请访问</option><option value="gated">需申请访问</option>
        </Select>
        <Select aria-label="模型类型" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="">全部类型</option>
          {Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select aria-label="显存大小" value={memory} onChange={(e) => { setMemory(Number(e.target.value)); setPage(1); }}>
          <option value={0}>不限显存</option>
          {memoryOptions.map((size) => <option key={size} value={size}>{size} GiB 显存</option>)}
        </Select>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-ui-caption-lg">
        <span className="mr-1 text-ink-3">我的显存：</span>
        {[0, 8, 12, 16, 24, 48].map((size) => (
          <button
            key={size}
            type="button"
            onClick={() => { setMemory(size); setPage(1); }}
            className={`rounded-full border px-2.5 py-1 transition ${memory === size ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink"}`}
          >
            {size === 0 ? "不限" : `${size}G`}
          </button>
        ))}
      </div>
      <p className="mb-3 text-ui-label text-ink-3">显存筛选按权重大小预留 15% 空间，实际需求随推理框架和上下文长度而变。</p>
      <p role="status" className="mb-2 text-ui-caption-lg text-ink-4">{items.length} / {catalog.items.length} 个模型仓库</p>
      {items.length === 0 ? <NoResults /> : (
        <ul>
          {items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(({ model, variants }) => <ModelRow variants={variants} key={model.id} model={model} memory={memory} official={catalog.source === hub + "/models"} />)}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="模型列表分页" className="flex flex-wrap items-center gap-3 border-t border-line pt-4 text-ui-label text-ink-3">
          <button type="button" className={buttonClass("secondary", "sm")} disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
          <span aria-live="polite">第 {page} / {pages} 页</span>
          <button type="button" className={buttonClass("secondary", "sm")} disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
        </nav>
      )}
    </ResourcePage>
  );
}
