import { TransferBudget } from "./transfer-budget";
import { useState } from "react";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { buttonClass, Select } from "@aihot/web/components/ui/Controls";
import { GIB, modelUrl, weightSize } from "./catalog.ts";
import { weightCommand } from "../weight-files.ts";

type Entry = { repo:string; path:string; revision:string; bytes:number; done:boolean };
const hub = "https://huggingface.co";
const key = (e:Entry) => JSON.stringify([e.repo,e.revision,e.path]);
const size = (n:number) => n === 0 ? "0 MiB" : weightSize(n);
const store = createLocalStore<Entry[]>("aihot-download-plan-v1",raw =>
  Array.isArray(raw) ? raw.filter((e): e is Entry => e && typeof e.repo==="string" && typeof e.path==="string" &&
    typeof e.revision==="string" && Number.isSafeInteger(e.bytes) && e.bytes>=0 && typeof e.done==="boolean") : [], []);
type Model = {id:string;revision?:string; files:{n:string;s:number}[]};

export function AddToPlan({model,paths}:{model:Model;paths:string[]}) {
  const [message,setMessage] = useState("");
  function add() {
    const current = store.fresh();
    const revision = model.revision && /^[a-f0-9]{40}$/i.test(model.revision) ? model.revision : "main";
    if (current.some(e => e.repo===model.id && e.revision!==revision)) {
      setMessage("清单已有该仓库的其他版本。请先移除旧版本文件，再加入新版本。"); return;
    }
    const selected = new Set(paths);
    const entries = new Map(current.map(e => [key(e),e]));
    for (const f of model.files) if (selected.has(f.n)) {
      const e = {repo:model.id,path:f.n,revision,bytes:Number.isSafeInteger(f.s) && f.s>0 ? f.s : 0,done:false};
      if (!entries.has(key(e))) entries.set(key(e),e);
    }
    const n = entries.size-current.length;
    const persisted = store.save([...entries.values()]);
    setMessage((n ? "已加入 "+n+" 个文件" : "所选文件已在清单中") + (persisted ? "" : "（仅本次访问保存）"));
  }
  return <div className="flex flex-wrap items-center gap-2"><button type="button" className={buttonClass("secondary","sm")} onClick={add}>加入下载清单</button>
    <a className="text-accent" href="#download-plan">查看清单</a><span role="status">{message}</span></div>;
}

export function DownloadPlan({models}:{models:Model[]}) {
  const entries = store.use();
  const [disk,setDisk] = useState("64"), [speed,setSpeed] = useState("100");
  const [source,setSource] = useState(hub), [shell,setShell] = useState("bash");
  const [message,setMessage] = useState("");
  const pending = entries.filter(e => !e.done);
  const bytes = pending.reduce((sum,e) => sum+e.bytes,0);
  const known = pending.every(e => e.bytes>0);
  const revisions = new Map(models.map(m => [m.id,m.revision]));
  const groups = new Map<string,Entry[]>();
  for (const e of pending) {
    const rows = groups.get(e.repo);
    if (rows) rows.push(e);
    else groups.set(e.repo,[e]);
  }
  const commands = [...groups.values()].map(rows => weightCommand(rows[0]!.repo,rows.map(e => e.path),source,shell,rows[0]!.revision));
  const diskBytes = Number(disk)*GIB;
  const seconds = Math.ceil(bytes*8/(Number(speed)*1000000));
  function edit(entry:Entry,remove:boolean) {
    const next = store.fresh().flatMap(e => key(e)!==key(entry) ? [e] : remove ? [] : [{...e,done:!e.done}]);
    setMessage(store.save(next) ? "" : "更改仅在本次访问保存");
  }
  function exportPlan() {
    const manifest = entries.map(e => ({...e,url:modelUrl(source,e.repo,e.path,e.revision)}));
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:"application/json"}));
    const a=document.createElement("a"); a.href=url; a.download="model-download-plan.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  return <section id="download-plan" className="mb-5 rounded-card border border-line p-3">
    <h2 className="font-bold">我的下载清单</h2>
    {entries.length===0 ? <p>展开模型的「下载文件」，选择权重档位或单个文件加入清单。</p> : <>
      <p className="my-2">{entries.length} 个文件 · 待下载 {pending.length} 个 · {known ? "剩余下载量" : "已知部分大小"} {size(bytes)}</p>
      <div className="flex flex-wrap gap-3">
        <label>可用磁盘（GiB）<input type="number" min="0" step="any" value={disk} onChange={e=>setDisk(e.target.value)} className="block border border-line px-2"/></label>
        <label>有效带宽（Mbps）<input type="number" min="0" step="any" value={speed} onChange={e=>setSpeed(e.target.value)} className="block border border-line px-2"/></label>
        <Select aria-label="清单下载来源" value={source} onChange={e=>setSource(e.target.value)}><option value={hub}>Hugging Face</option><option value="https://hf-mirror.com">HF 镜像</option></Select>
      </div>
      <p className="my-2">{!known ? "部分文件大小未知，无法完整估算空间和耗时。" : <>
        {disk!=="" && Number.isFinite(diskBytes) && diskBytes>=0 ? (diskBytes>=bytes ? "下载后预计余量 " : "磁盘还差 ")+size(Math.abs(diskBytes-bytes)) : "请输入有效磁盘空间"}
        {" · "}{Number(speed)>0 && Number.isFinite(seconds) ? "预计传输 "+Math.ceil(seconds/60)+" 分钟" : "请输入有效带宽"}
      </>}</p>
      <TransferBudget files={entries} disk={disk} speed={speed} />
      <ul>{entries.map(e => <li key={key(e)} className="flex flex-wrap items-center gap-2 border-t border-line py-2">
        <label><input type="checkbox" checked={e.done} onChange={()=>edit(e,false)}/> 已下载</label>
        <a className="break-all text-accent" href={modelUrl(source,e.repo,e.path,e.revision)}>{e.repo}/{e.path}</a>
        <small>{weightSize(e.bytes)} · {e.revision==="main" ? "跟随 main" : e.revision.slice(0,8)}</small>
        {!revisions.has(e.repo) ? <small>当前目录已无此仓库</small> : revisions.get(e.repo) && revisions.get(e.repo)!==e.revision ? <small>{e.revision==="main" ? "当前目录已有固定版本" : "仓库版本有更新"}</small> : null}
        <button onClick={()=>edit(e,true)}>移除</button>
      </li>)}</ul>
      <div className="my-2 flex gap-3"><button onClick={exportPlan} className={buttonClass("secondary","sm")}>导出 JSON 清单</button></div>
      {pending.length>0 && <details><summary>生成待下载文件的批量命令</summary>
        <Select aria-label="清单命令终端" value={shell} onChange={e=>setShell(e.target.value)}><option value="bash">Bash</option><option value="powershell">PowerShell</option></Select>
        {commands.every(Boolean) ? <pre className="whitespace-pre-wrap break-all">{commands.join("\n")}</pre> : <p>部分路径无法生成命令，请使用上方文件链接。</p>}
      </details>}
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
