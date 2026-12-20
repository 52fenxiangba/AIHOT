import { useEffect, useState } from "react";
import { useLoaderData, useRevalidator, type LoaderFunctionArgs } from "react-router";
import { Link } from "@aihot/web/lib/link";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { resourceIndex } from "./resource-index.server.ts";
import { ExternalLink, ResourcePage, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("resource-watch","跨工具、项目、模型与活动跟踪关键词，集中阅读匹配资源。");
const groups = { tools:"工具", projects:"项目", downloads:"模型", events:"活动" };
const strings = (raw:unknown):string[] => Array.isArray(raw) ? raw.filter((v):v is string=>typeof v==="string") : [];
const saved = createLocalStore("aihot-watch-terms-v1",strings,[]);
const read = createLocalStore("aihot-watch-read-v1",strings,[]);
const address = (terms:string[]) => "/resource-watch?" + new URLSearchParams(terms.map(t=>["term",t]));
export async function loader({request}:LoaderFunctionArgs) {
  const terms = [...new Set(new URL(request.url).searchParams.getAll("term").map(t=>t.trim().toLowerCase().slice(0,80)).filter(Boolean))].slice(0,8);
  const queries = terms.map(term=>({term,words:term.split(/\s+/)}));
  const rows = terms.length ? (await resourceIndex()).flatMap(row=>{
    const matches=queries.filter(q=>q.words.every(w=>row.searchable.includes(w))).map(q=>q.term);
    if (!matches.length) return [];
    const {searchable:_, ...entry}=row;
    return [{...entry,matches}];
  }).sort((a,b)=>b.matches.length-a.matches.length || a.name.localeCompare(b.name,"zh-CN")) : [];
  return {terms,rows};
}
export default function Watch() {
  const {terms,rows}=useLoaderData<typeof loader>();
  const stored=saved.use(), marked=new Set(read.use());
  const refresh=useRevalidator();
  const [message,setMessage]=useState("");
  const [group,setGroup]=useState(""), [unread,setUnread]=useState(false);
  const [limit,setLimit]=useState(40);
  useEffect(()=>{
    const update=()=>{if(document.visibilityState==="visible" && refresh.state==="idle") void refresh.revalidate();};
    const timer=setInterval(update,300000);
    document.addEventListener("visibilitychange",update);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",update);};
  },[refresh.state,refresh.revalidate]);
  const visible=rows.filter(r=>(!group || r.group===group) && (!unread || !marked.has(r.id)));
  function mark(ids:string[],value:boolean){
    const next=new Set(read.fresh());
    for(const id of ids) {if(value)next.add(id);else next.delete(id);}
    setMessage(read.save([...next])?"":"阅读记录仅在本次访问保存");
  }
  return <ResourcePage path="resource-watch">
    <form method="get" className="flex flex-wrap gap-2" onSubmit={e=>{
      const input=e.currentTarget.elements.namedItem("term-input") as HTMLInputElement;
      const term=input.value.trim().toLowerCase();
      e.preventDefault();
      if(!term || terms.includes(term)){setMessage("请输入新的关键词");return;}
      location.assign(address([...terms,term]));
    }}>
      <input className="rounded-control border border-line px-3" aria-label="追踪关键词" name="term-input" maxLength={80} required placeholder="例如 Qwen、推理框架"/>
      <button disabled={terms.length>=8} className="chip">添加关键词</button>
    </form>
    <p className="my-2 text-ui-caption-lg">最多追踪 8 个关键词。复制页面地址可分享当前组合。</p>
    <div className="flex flex-wrap gap-2">{terms.map(t=><Link className="chip" key={t} to={address(terms.filter(v=>v!==t))} aria-label={"移除关键词 "+t}>{t} ×</Link>)}</div>
    {(terms.length>0 || stored.length>0) && <div className="my-3 flex flex-wrap gap-3">
      <button className="chip" onClick={()=>setMessage(saved.save(terms)?"已保存当前组合":"仅本次访问有效")}>保存当前组合</button>
      {!!stored.length && <Link className="chip" to={address(stored)}>打开已保存组合</Link>}
    </div>}
    <p role="status">{message}</p>
    {terms.length>0 && <>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <select aria-label="资源类型" value={group} onChange={e=>{setGroup(e.target.value);setLimit(40);}}><option value="">全部资源</option>{Object.entries(groups).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <label><input type="checkbox" checked={unread} onChange={e=>setUnread(e.target.checked)}/> 仅未读</label>
        <button className="chip" disabled={!visible.length} onClick={()=>mark(visible.map(r=>r.id),true)}>将全部匹配项标为已读</button>
      </div>
      <p>{visible.length} 项匹配 · 当前筛选未读 {visible.filter(r=>!marked.has(r.id)).length} 项</p>
      <ul className="divide-y divide-line">{visible.slice(0,limit).map(r=><li key={r.id} className="py-3">
        {r.href.startsWith("/")?<Link className="text-accent" to={r.href}>{r.name}</Link>:<ExternalLink href={r.href}>{r.name}</ExternalLink>}
        <p>{r.detail}</p><small>{groups[r.group]} · 命中 {r.matches.join("、")}</small>
        <button className="chip ml-2" onClick={()=>mark([r.id],!marked.has(r.id))}>{marked.has(r.id)?"恢复未读":"标为已读"}</button>
      </li>)}</ul>
      {visible.length>limit && <button className="chip" onClick={()=>setLimit(limit+40)}>再显示 40 项</button>}
    </>}
  </ResourcePage>;
}
