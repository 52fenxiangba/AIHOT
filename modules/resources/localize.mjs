import glossary from "./data/purpose-zh.json" with {type:"json"};

// Cache by source text so an edited upstream description is translated again.
export async function localizeCatalog(name, next, previous, token = process.env.RESOURCE_DEEPL_KEY, send = fetch) {
  const refs = new Map();
  function add(row, source, id) {
    if (!row || typeof source !== "string" || !source.trim() || (id && Object.hasOwn(glossary,id.toLowerCase()))) return;
    const text = source.trim().slice(0,2000);
    if (!refs.has(text)) refs.set(text,[]);
    refs.get(text).push(row);
  }
  if (name === "skills") {
    for (const r of [...(next.board?.rows ?? []),...(next.board?.growth ?? []),...(next.newest?.rows ?? [])]) add(r,r.description,r.repo);
    for (const r of next.items) add(r,r.description,r.slug);
  } else if (name === "projects") for (const r of next.items) add(r,r.description,Object.hasOwn(glossary,r.repo?.toLowerCase()) ? r.repo : r.slug);
  else if (name === "tools") for (const r of next.notices ?? []) add(r,r.title);
  else if (name === "events") for (const r of next.items) add(r,r.name);
  else return next;
  const cache = Object.fromEntries([...refs.keys()].flatMap(t => previous.translations && Object.hasOwn(previous.translations,t) ? [[t,previous.translations[t]]] : []));
  const pending = [...refs.keys()].filter(t => !cache[t] && !/[\u3040-\u30ff]/.test(t) && /\p{Script=Han}/u.test(t));
  for (const t of pending) cache[t]=t;
  const missing = [...refs.keys()].filter(t => !cache[t]);
  if (token) for (let i=0;i<missing.length;i+=20) {
    const batch=missing.slice(i,i+20);
    try {
      const host=token.endsWith(":fx")?"api-free.deepl.com":"api.deepl.com";
      const response=await send("https://"+host+"/v2/translate",{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
        headers:{Authorization:"DeepL-Auth-Key "+token,"Content-Type":"application/json"},body:JSON.stringify({text:batch,target_lang:"ZH-HANS"})});
      if(!response.ok) throw Error("HTTP "+response.status);
      const {translations}=await response.json();
      if(translations?.length!==batch.length) throw Error("译文条数不符");
      translations.forEach((r,j)=>{if(typeof r.text==="string" && /\p{Script=Han}/u.test(r.text)) cache[batch[j]]=r.text;});
    } catch(error) { console.warn("中文说明",name,error.message); break; }
  }
  for(const [text,rows] of refs) for(const row of rows) row.zh=Object.hasOwn(cache,text)?cache[text]:undefined;
  return {...next,translations:cache};
}
