import { buttonClass } from "@aihot/web/components/ui/Controls";
import { useEffect, useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { beijingDate } from "@aihot/contracts/time";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { Link } from "@aihot/web/lib/link";
import { releaseCalendar } from "./releases.server.ts";
import { ExternalLink, SearchInput, ResourcePage, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("release-watch","跟踪关注仓库的新版本，对照正在使用的版本查看代码变化。");
export async function loader() {
  const {repos,releases} = await releaseCalendar(new URLSearchParams());
  return {repos, releases: releases.map(({repo,tag,published,step,url})=>({repo,tag,published,step,url}))};
}

type Watch = {repo:string; seen:string[]; installed:string};
const watches=createLocalStore<Watch[]>("aihot-release-watch-v1",raw=>Array.isArray(raw)
  ? raw.filter(w=>w && typeof w.repo==="string" && typeof w.installed==="string" && Array.isArray(w.seen) && w.seen.every((t:unknown)=>typeof t==="string")) : [],[]);

export default function ReleaseWatch(){
  const {repos,releases}=useLoaderData<typeof loader>();
  const refresh=useRevalidator();
  const tracked=watches.use();
  const [repo,setRepo]=useState(""), [all,setAll]=useState(false), [step,setStep]=useState("");
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    function update(){if(document.visibilityState==="visible" && refresh.state==="idle")void refresh.revalidate();}
    const timer=setInterval(update,300000);
    document.addEventListener("visibilitychange",update);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",update);};
  },[refresh.revalidate,refresh.state]);
  function write(rows:Watch[]){setNotice(watches.save(rows)?"":"当前浏览器仅在本次访问保存关注记录");}
  function follow(){
    const rows=watches.fresh();
    if(!repos.includes(repo)){setNotice("请从目录选择有效的仓库名");return;}
    if(rows.some(w=>w.repo===repo)){setNotice("已关注该仓库");return;}
    write([...rows,{repo,seen:releases.filter(r=>r.repo===repo).map(r=>r.tag),installed:""}]);setRepo("");
  }
  function edit(id:string,fn:(w:Watch)=>Watch|null){
    write(watches.fresh().flatMap(w=>w.repo===id ? fn(w) ?? [] : [w]));
  }
  const lookup=new Map(tracked.map(w=>[w.repo,w]));
  const matching=releases.filter(r=>lookup.has(r.repo));
  const unread=matching.filter(r=>!lookup.get(r.repo)!.seen.includes(r.tag));
  const rows=(all?matching:unread).filter(r=>!step||r.step===step);
  const params=new URLSearchParams(tracked.map(w=>["repo",w.repo]));
  return <ResourcePage path="release-watch">
    <p>开始关注时，当前已收录的版本会作为起点。此后新收录的版本进入未读列表。</p>
    <form className="my-3 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();follow();}}>
      <SearchInput aria-label="仓库名" list="release-watch-repos" value={repo} onChange={e=>setRepo(e.target.value)} required placeholder="输入组织名或仓库名" className="h-11 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 text-[1rem] sm:max-w-sm"/>
      <datalist id="release-watch-repos">{repos.map(r=><option key={r} value={r}/>)}</datalist>
      <button className={buttonClass("primary","sm")+" min-h-11"}>关注仓库</button>
    </form>
    <p role="status">{notice}</p>
    {tracked.length>0 && <>
      <h2 className="mt-4 font-semibold">我的仓库 · {tracked.length}</h2>
      <ul className="divide-y divide-line">{tracked.map(w=>{
        const history=matching.filter(r=>r.repo===w.repo);
        return <li key={w.repo} className="flex flex-wrap items-center gap-3 py-2"><strong>{w.repo}</strong>
          <span>{repos.includes(w.repo)?history.length+" 个已收录版本":"当前目录未收录"}</span>
          <label>使用中的版本 <select value={w.installed} onChange={e=>edit(w.repo,v=>({...v,installed:e.target.value}))}>
            <option value="">未指定</option>{Array.from(new Set([w.installed,...history.map(r=>r.tag)].filter(Boolean))).map(tag=><option key={tag}>{tag}</option>)}
          </select></label>
          <button className="chip" onClick={()=>edit(w.repo,()=>null)}>取消关注 {w.repo}</button></li>;
      })}</ul>
      <div className="my-3 flex flex-wrap gap-3"><Link to={"/release-calendar?"+params}>查看组合发布日历</Link>
        <a href={"/release-calendar/rss?"+params}>订阅组合 RSS</a></div>
      <h2 className="font-semibold">版本收件箱 · 未读 {unread.length}</h2>
      <div className="my-2 flex flex-wrap gap-3"><label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> 包含已读</label>
        <select aria-label="版本变化" value={step} onChange={e=>setStep(e.target.value)}><option value="">全部版本变化</option>{["主版本","次版本","补丁","未分类"].map(s=><option key={s}>{s}</option>)}</select>
        <button className="chip" onClick={()=>refresh.revalidate()}>刷新版本</button>
      </div>
      {!rows.length && <p>当前范围没有匹配的版本。</p>}
      <ul className="divide-y divide-line">{rows.map(r=>{
        const w=lookup.get(r.repo)!;
        const seen=w.seen.includes(r.tag);
        return <li key={r.url} className="flex flex-wrap items-center gap-3 py-2"><ExternalLink href={r.url}>{r.repo} · {r.tag}</ExternalLink>
          <span>{beijingDate(r.published)} · {r.step}</span>
          {w.installed && w.installed!==r.tag && <ExternalLink href={"https://github.com/"+r.repo+"/compare/"+encodeURIComponent(w.installed)+"..."+encodeURIComponent(r.tag)}>与使用版本比较</ExternalLink>}
          <button className="chip" onClick={()=>edit(r.repo,v=>({...v,seen:v.seen.includes(r.tag)?v.seen.filter(t=>t!==r.tag):[...v.seen,r.tag]}))}>{seen?"恢复未读":"标为已读"}</button>
        </li>;
      })}</ul>
    </>}
  </ResourcePage>;
}
