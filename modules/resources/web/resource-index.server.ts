import { purpose, modelPurpose } from "./purpose.ts";
import { readResource } from "./resources.server.ts";
import { modelUrl } from "./catalog.ts";
export async function resourceIndex(){
    const [tools, projects, models, events] = await Promise.all([
      readResource("tools"), readResource("projects"), readResource("downloads"), readResource("events"),
    ]);
  type Group="tools"|"projects"|"downloads"|"events";
  const rows:{group:Group;id:string;name:string;detail:string;href:string;searchable:string}[]=[];
  function add(group:Group,id:string,name:string,detail:string,href:string,extra:(string|null|undefined)[]) {
    rows.push({group,id:group+"/"+id,name,detail,href,searchable:[name,detail,...extra].join(" ").toLowerCase()});
  }
    for (const t of tools.items) add("tools", t.slug, t.name, [t.slug,purpose(t.slug)].filter(Boolean).join(" · "), /^https?:\/\//i.test(t.homepage ?? "") ? t.homepage! : "/tools", [purpose(t.slug),t.category, ...t.aliases]);
    for (const p of projects.items) add("projects", p.repo, p.name, [p.repo,purpose(p.slug,p.zh,p.description ?? "")].filter(Boolean).join(" · "), "/projects/" + encodeURIComponent(p.slug), [p.language, p.description, p.license, p.release?.tag, ...p.topics ?? []]);
    for (const m of models.items) add("downloads", m.id, m.name, m.id+" · "+modelPurpose(m), modelUrl("https://huggingface.co", m.id), [m.base, m.author, m.license, m.pipeline]);
    for (const e of events.items) add("events", e.id, e.name, [e.zh, e.startDate, e.location].filter(Boolean).join(" · "), "/events?" + new URLSearchParams({ q: e.name }), e.aliases);
  return rows;
}
