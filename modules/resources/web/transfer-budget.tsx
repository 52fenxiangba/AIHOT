import { useState } from "react";
import { GIB, weightSize } from "./catalog.ts";

type File = { repo: string; path: string; bytes: number; done: boolean };
const size = (n:number) => n === 0 ? "0 MiB" : weightSize(n);
const specs = [
  ["reserve","磁盘预留（GiB）"],
  ["quota","剩余流量（GiB）"],
  ["price","每 GiB 费用（元）"],
  ["hours","目标完成时长（小时）"],
  ["window","每日下载窗口（小时）"],
] as const;
type Field = typeof specs[number][0];
function amount(text:string) {
  const n = Number(text);
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : NaN;
}

export function TransferBudget({files,disk,speed}:{files:File[];disk:string;speed:string}) {
  const [values,setValues] = useState<Record<Field,string>>({reserve:"8",quota:"50",price:"0",hours:"4",window:"2"});
  const pending = files.filter(f => !f.done);
  const unknown = pending.filter(f => !f.bytes);
  const bytes = pending.reduce((n,f) => n + f.bytes,0);
  const total = files.reduce((n,f) => n + f.bytes,0);
  const groups = new Map<string,number>();
  for (const f of pending) groups.set(f.repo,(groups.get(f.repo) ?? 0) + f.bytes);
  const largest = pending.filter(f => f.bytes > 0).sort((a,b) => b.bytes-a.bytes).slice(0,5);
  const quota = amount(values.quota)*GIB;
  const usable = (amount(disk)-amount(values.reserve))*GIB;
  const price = amount(values.price), hours = amount(values.hours), window = amount(values.window);
  const rate = amount(speed), validRate = rate > 0;
  return <details className="my-3 rounded-card border border-line p-3">
    <summary>下载预算与排期</summary>
    <div className="my-3 flex flex-wrap gap-3">{specs.map(([k,label]) =>
      <label key={k}>{label}<input className="block border border-line px-2" type="number" min="0" step="any"
        value={values[k]} onChange={e=>setValues({...values,[k]:e.target.value})}/></label>)}</div>
    <p>按文件大小计算的完成进度：{files.some(f=>!f.bytes) || !total ? "大小不全，无法计算" : ((total-bytes)/total*100).toFixed(1)+"%"}</p>
    <h3 className="mt-2 font-semibold">各仓库剩余下载量</h3>
    {[...groups].map(([repo,n])=><p key={repo}>{repo} · 已知 {size(n)}</p>)}
    <h3 className="mt-2 font-semibold">最大的待下载文件</h3>
    <ol>{largest.map(f=><li key={f.repo+"/"+f.path}>{f.repo}/{f.path} · {size(f.bytes)}</li>)}</ol>
    <p>大小待核实：{unknown.length ? unknown.map(f=>f.repo+"/"+f.path).join("、") : "无"}</p>
    {unknown.length ? <p>待下载文件大小不全，补齐后可计算完整预算。</p> : <div className="mt-2 space-y-1">
      <p>预留磁盘后：{Number.isFinite(usable) ? (usable>=bytes?"富余 ":"还差 ")+size(Math.abs(usable-bytes)) : "请填写有效容量"}</p>
      <p>流量额度：{Number.isFinite(quota) ? (quota>=bytes?"富余 ":"还差 ")+size(Math.abs(quota-bytes)) : "请填写有效额度"}</p>
      <p>预计传输费用：{Number.isFinite(price) ? (bytes/GIB*price).toFixed(2)+" 元" : "请填写有效单价"}</p>
      <p>目标时长所需平均带宽：{hours>0 ? (bytes*8/(hours*3600*1e6)).toFixed(2)+" Mbps" : "请填写正数小时"}</p>
      <p>每日限时下载：{validRate && window>0 && window<=24 ? Math.ceil(bytes*8/(rate*1e6*3600*window))+" 个下载窗口" : "请填写有效带宽和 0 至 24 小时内的正数"}</p>
      <h3 className="font-semibold">不同有效带宽的耗时</h3>
      {[25,100,500].map(mbps=><p key={mbps}>{mbps} Mbps · {Math.ceil(bytes*8/(mbps*1e6*60))} 分钟</p>)}
    </div>}
  </details>;
}
