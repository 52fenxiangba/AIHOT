import { quotePurpose } from "./purpose.ts";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { Link } from "@aihot/web/lib/link";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { readResource } from "./resources.server.ts";
import { ResourcePage, NoResults, resourceHandle, resourceMeta } from "./shared.tsx";

export const handle = resourceHandle;
export const meta = resourceMeta("api-budget", "按实际流量、模型分流和缓存命中率规划文本 API 预算。");
const scenarios = {
  chat: {title:"在线问答",input:1500,output:300,daily:1000},
  digest: {title:"长文摘要",input:16000,output:800,daily:100},
  batch: {title:"批量分类",input:500,output:20,daily:20000},
};
const fields = {
  input:["单次输入 Token",1500,10000000], output:["单次输出 Token",300,10000000],
  daily:["每日请求数",1000,10000000], days:["计划天数",30,366],
  hit:["输入缓存命中率（%）",0,100], share:["副模型流量占比（%）",0,100],
  peak:["单日高峰流量倍数",2,100], budget:["周期预算",100,1000000000],
} as const;
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];
const fmt = new Intl.NumberFormat("zh-CN",{maximumSignificantDigits:8});

export async function loader({request}:LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const {sources} = await readResource("prices");
  const provider = params.get("provider") === "openrouter" ? "openrouter" : "deepseek";
  const unit = provider === "openrouter" ? "USD" : "CNY";
  const snapshot = sources[provider];
  const options = (snapshot?.items ?? []).map(q => ({...q,key:JSON.stringify([q.id,q.tier]),label:[q.id,q.tier].filter(Boolean).join(" · ")}));
  const preset = params.get("preset") ?? "";
  const defaults = Object.hasOwn(scenarios,preset) ? scenarios[preset as keyof typeof scenarios] : scenarios.chat;
  const values = {} as Record<Field,string>;
  const nums = {} as Record<Field,number>;
  let error = "";
  for (const k of keys) {
    const [label,initial,maximum] = fields[k];
    const value = params.get(k) ?? String(k === "input" || k === "output" || k === "daily" ? defaults[k] : initial);
    values[k] = value;
    nums[k] = Number(value);
    const pattern = k === "budget" ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
    if (!pattern.test(value) || nums[k] > maximum || (["days","peak","daily"].includes(k) && nums[k] < 1))
      error ||= label + "超出范围或格式错误";
  }
  const pick = (field:string,index:number) => params.has(field) ? options.find(q => q.key === params.get(field)) : options[index] ?? options[0];
  const main = pick("main",0), alt = pick("alt",1);
  const {input,output,daily,days,hit,share,peak,budget} = nums;
  if ((!main && share < 100) || (!alt && share > 0)) error ||= "所选报价已失效，请重新选择。";
  const mix = [{q:main,w:(100-share)/100},{q:alt,w:share/100}].filter(x => x.w > 0);
  if (mix.some(({q}) => q && input > 0 && hit > 0 && q.cached == null)) error ||= "所选型号未公布缓存价，请将命中率设为 0 或更换型号。";
  const report: {section:string; label:string; value:number|null; unit:string}[] = [];
  if (!error) {
    const rate = (key:"input"|"output"|"cached") => mix.reduce((sum,{q,w}) => sum + w*(q?.[key] ?? 0),0)/1000000;
    const uncached = input*(1-hit/100)*rate("input"), cached = input*hit/100*rate("cached"), generated = output*rate("output");
    const per = uncached+cached+generated, requests = daily*days;
    const row = (section:string,label:string,value:number|null,u=unit) => report.push({section,label,value,unit:u});
    row("用量预测","周期请求数",requests,"次");
    row("用量预测","周期输入",requests*input,"Token");
    row("用量预测","周期输出",requests*output,"Token");
    row("成本预测","单次费用",per);
    row("成本预测","每日费用",daily*per);
    row("成本预测","周期费用",requests*per);
    row("账单拆分","未命中输入",requests*uncached);
    row("账单拆分","缓存命中输入",requests*cached);
    row("账单拆分","生成输出",requests*generated);
    row("缓存收益","相对零命中的周期节省",requests*input*(hit/100)*(rate("input")-rate("cached")));
    if (main && (input*hit === 0 || main.cached != null)) {
      const baseline = (input*(1-hit/100)*main.input + input*(hit/100)*(main.cached ?? 0) + output*main.output)/1000000;
      row("双模型分流","全走主模型的周期费用",requests*baseline);
      row("双模型分流","分流后的周期节省",requests*(baseline-per));
    }
    row("双模型分流","预计副模型请求数",requests*share/100,"次");
    row("高峰压力测算","高峰日费用",daily*peak*per);
    row("高峰压力测算","周期内一天达峰的总费用",(requests+daily*(peak-1))*per);
    row("预算容量","剩余预算",budget-per*requests);
    row("预算容量","预算可覆盖请求数",per ? Math.floor(budget/per) : null,"次");
    const outputBudget = budget/requests-uncached-cached;
    row("输出上限反推",outputBudget < 0 ? "仅输入费用已超预算" : "预算内每次最多输出",
      outputBudget < 0 ? 0 : rate("output") ? Math.floor(outputBudget/rate("output")) : null,"Token");
  }
  const canonical = new URLSearchParams({provider,...values});
  if(main) canonical.set("main",main.key);
  if(alt) canonical.set("alt",alt.key);
  return {provider,unit,options:options.map(q => ({key:q.key,label:q.label,zh:quotePurpose(q)})),main:main?.key,alt:alt?.key,
    checked:snapshot?.checkedAt,values,error,report,canonical:"/api-budget?"+canonical};
}

export default function Planner() {
  const data = useLoaderData<typeof loader>();
  const {provider,options,values,report} = data;
  function exportCsv() {
    const records = [["项目","数值","单位"],["报价来源",provider,data.unit],["报价更新时间",data.checked ?? "",""],
      ["主模型",options.find(q => q.key === data.main)?.label ?? "",""],["副模型",options.find(q => q.key === data.alt)?.label ?? "",""],
      ...keys.map(k => [fields[k][0],values[k],""]),...report.map(r => [r.label,String(r.value ?? "无费用上限"),r.unit])];
    const cell = (s:string) => '"' + (/^[\s]*[=+@-]/.test(s) && !Number.isFinite(Number(s)) ? "'" : "") + s.replaceAll('"','""') + '"';
    const url = URL.createObjectURL(new Blob(["\uFEFF",records.map(r => r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a"); a.href=url; a.download="api-budget.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  return <ResourcePage path="api-budget">
    <nav className="mb-3 flex flex-wrap gap-3" aria-label="报价来源">{["deepseek","openrouter"].map(id =>
      <Link key={id} className="text-accent" aria-current={provider===id?"page":undefined} to={"?provider="+id}>{id==="deepseek"?"DeepSeek 直连（CNY）":"OpenRouter（USD）"}</Link>)}</nav>
    <nav className="mb-3 flex gap-3" aria-label="场景模板">{Object.entries(scenarios).map(([k,s]) =>
      <Link key={k} className="text-accent" to={"?provider="+provider+"&preset="+k}>{s.title}</Link>)}</nav>
    {options.length === 0 ? <NoResults>暂无该来源报价。</NoResults> : <>
      <form key={JSON.stringify([provider,values,data.main,data.alt])} method="get" className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="provider" value={provider}/>
        {(["main","alt"] as const).map(k => <label key={k}>{k==="main"?"主模型及计价档":"副模型及计价档"}
          <select name={k} defaultValue={data[k]} className="block w-full border border-line p-2">{options.map(q => <option key={q.key} value={q.key}>{q.label} · {q.zh}</option>)}</select></label>)}
        {keys.map(k => <label key={k}>{fields[k][0]}{k==="budget"?"（"+data.unit+"）":""}
          <input required name={k} type="number" min={["days","peak","daily"].includes(k)?1:0} max={fields[k][2]} step={k==="budget"?"0.01":"1"}
            defaultValue={values[k]} className="block w-full border border-line p-2"/></label>)}
        <button className={buttonClass("primary","sm")}>计算方案</button>
      </form>
      {data.error ? <p role="alert">{data.error}</p> : <>
        <p className="my-3 text-ink-3">主模型承担默认请求，副模型按设定比例分担流量。按所选档位的文本单价估算。报价快照 {data.checked || "日期未知"}，输出上限仅考虑费用。</p>
        <div className="grid gap-4 sm:grid-cols-2">{[...new Set(report.map(r => r.section))].map(section => <section key={section} className="rounded-card border border-line p-3">
          <h2 className="font-bold">{section}</h2><dl>{report.filter(r => r.section===section).map(r => <div key={r.label} className="flex flex-wrap justify-between gap-2 py-1">
            <dt>{r.label}</dt><dd>{r.value===null?"无费用上限":fmt.format(r.value)+" "+r.unit}</dd></div>)}</dl></section>)}</div>
        <div className="my-4 flex gap-4"><a className="text-accent" href={data.canonical}>可分享的方案链接</a>
          <button className={buttonClass("secondary","sm")} onClick={exportCsv}>导出方案 CSV</button></div>
      </>}
    </>}
  </ResourcePage>;
}
