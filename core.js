"use strict";
// ===== Scoring, trends and ideas (same rules as the Python version) =====
const SHORT_MAX=180, MIN_PEERS=5, PEER_MIN_AGE=3, OUTLIER_MULT=3, MIN_VIEWS=1000, BREAKOUT_AGE=14, EMERGING=7;
const DAY=86400000, RETENTION_DAYS=30, BASELINE_HOURS=12;
const TOPIC_QUERIES=["facts","secrets","update","ranking","lore","guide","challenge","gameplay"];
const WIN=["Breakout","Outlier","Above normal"];
const nowIso=()=>new Date().toISOString().replace(/\.\d+Z$/,"Z");
const toInt=v=>v==null?null:Number(v);
const r1=x=>Math.round(x*10)/10, r2=x=>Math.round(x*100)/100;
const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2};
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const uniq=a=>[...new Set(a)];

function duration(t){const m=/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(t||"");
  if(!m)return 0;const [d,h,mi,s]=m.slice(1).map(x=>Number(x||0));return d*86400+h*3600+mi*60+s}
function normalize(item,fetched){
  const sn=item.snippet, st=item.statistics||{}, p=item.player||{};
  const w=toInt(p.embedWidth), h=toInt(p.embedHeight), seconds=duration((item.contentDetails||{}).duration);
  const vertical=(w&&h)?w<=h:null;
  const kind=(!(seconds>0&&seconds<=SHORT_MAX)||vertical===false)?"long":"short";
  const text=[sn.title||"",sn.description||"",(sn.tags||[]).join(" ")].join(" ").toLowerCase();
  const th=sn.thumbnails||{};
  return {id:item.id,title:sn.title||"",channel_id:sn.channelId,channel:sn.channelTitle||"",published:sn.publishedAt,
    thumbnail:(th.medium||th.default||{}).url||"",views:toInt(st.viewCount),likes:toInt(st.likeCount),comments:toInt(st.commentCount),
    seconds,kind,shape_known:vertical!==null,relevant:/brawl\s*-?\s*stars?|brawlstars|#brawl/.test(text),
    live:(sn.liveBroadcastContent||"none")!=="none",fetched_at:fetched};
}
const ageDays=v=>Math.max((Date.parse(v.fetched_at)-Date.parse(v.published))/DAY,0);
const perDay=v=>v.views==null?null:v.views/Math.max(ageDays(v),1);

function scoreVideos(videos,channels){
  const pools={};
  videos.forEach(v=>{const s=perDay(v);if(s!=null)(pools[v.kind]=pools[v.kind]||[]).push(s)});
  return videos.map(v=>{
    const ch=channels[v.channel_id]||{}, r={...v}, vpd=perDay(v);
    r.url=(v.kind==="short"?"https://www.youtube.com/shorts/":"https://www.youtube.com/watch?v=")+encodeURIComponent(v.id);
    r.age_days=r1(ageDays(v)); r.views_per_day=vpd==null?null:Math.round(vpd); r.subscribers=ch.subscribers??null;
    const peers=(ch.baseline||[]).filter(p=>p.id!==v.id&&p.kind===v.kind&&p.views!=null&&ageDays(p)>=PEER_MIN_AGE);
    r.peers=peers.length; r.channel_checked="baseline" in ch;
    const typical=peers.length>=MIN_PEERS?median(peers.map(p=>p.views)):null;
    r.channel_median=typical==null?null:Math.round(typical);
    r.multiple=(!typical||v.views==null)?null:r2(v.views/typical);
    r.views_per_sub=(r.subscribers&&v.views!=null)?r2(v.views/r.subscribers):null;
    r.score=null; r.score_parts=null;
    if(r.multiple!=null){
      const chPts=60*Math.min(1,Math.log10(Math.max(r.multiple,1))), pool=pools[v.kind];
      const velPts=25*pool.filter(x=>x<=vpd).length/pool.length;
      const parts={channel:r1(chPts),velocity:r1(velPts),reach:null};
      let total=chPts+velPts, outOf=85;
      if(r.views_per_sub!=null){const reach=15*Math.min(1,Math.log10(1+r.views_per_sub)/Math.log10(11));parts.reach=r1(reach);total+=reach;outOf=100}
      r.score=Math.round(100*total/outOf); r.score_parts=parts;
    }
    const big=(v.views||0)>=MIN_VIEWS;
    r.status=r.multiple==null?"Not enough data":r.multiple>=OUTLIER_MULT&&big?(r.age_days<=BREAKOUT_AGE?"Breakout":"Outlier")
      :r.multiple>=1.5&&big?"Above normal":"Normal for channel";
    r.confidence=r.multiple==null?null:(r.peers<10||r.age_days<2)?"low":"normal";
    r.format=classify(v.title);
    return r;
  });
}
const classify=title=>{const low=title.toLowerCase();const f=FORMATS.find(([,p])=>p.test(low));return f?f[0]:"Gameplay / other"};
function terms(title){
  const low=title.toLowerCase().replace(/['’]/g,"").replace(/brawl\s*stars?/g," | ");
  const out=new Set();
  low.split(/[|!?.,:;()\[\]\-–—\/"+&]+/).forEach(chunk=>{
    const words=chunk.match(/[\p{L}\p{N}]+/gu)||[];
    const keep=words.map(w=>!STOP.has(w)&&w.length>2&&!/^\d+$/.test(w));
    words.forEach((w,i)=>{if(keep[i]){out.add(w);if(keep[i+1])out.add(w+" "+words[i+1])}});
  });
  return out;
}
function groupStats(rows){
  const speeds=rows.map(r=>r.views_per_day).filter(x=>x!=null), comp=rows.filter(r=>r.multiple!=null);
  return {videos:rows.length,channels:uniq(rows.map(r=>r.channel_id)).length,median_vpd:speeds.length?Math.round(median(speeds)):0,
    compared:comp.length,outliers:comp.filter(r=>r.status==="Breakout"||r.status==="Outlier").length,
    above:comp.filter(r=>WIN.includes(r.status)).length,recent:rows.filter(r=>r.age_days<=EMERGING).length};
}
function findTopics(rows){
  const index=new Map();
  rows.forEach(r=>terms(r.title).forEach(t=>{if(!index.has(t))index.set(t,[]);index.get(t).push(r)}));
  const cand=new Map([...index].filter(([,g])=>g.length>=3&&uniq(g.map(r=>r.channel_id)).length>=2));
  const chosen=[], words=t=>t.split(" ").length;
  [...cand.keys()].sort((a,b)=>words(b)-words(a)||cand.get(b).length-cand.get(a).length||cmp(a,b)).forEach(term=>{
    const ids=new Set(cand.get(term).map(r=>r.id));
    const dup=chosen.some(([,o])=>{const both=[...ids].filter(i=>o.has(i)).length;return both/(ids.size+o.size-both)>=0.8});
    if(!dup)chosen.push([term,ids]);
  });
  const all=rows.length?groupStats(rows):null, recentShare=all?all.recent/all.videos:0;
  return chosen.map(([term])=>{
    const g=cand.get(term), t=groupStats(g); t.topic=term;
    const lift=all.median_vpd?t.median_vpd/all.median_vpd:0; t.speed_lift=r2(lift);
    const share=t.recent/t.videos, rch=uniq(g.filter(r=>r.age_days<=EMERGING).map(r=>r.channel_id)).length;
    t.tags=[];
    if(recentShare<=0.67&&t.recent>=3&&rch>=2&&share>=0.6&&share>=1.5*recentShare)t.tags.push("Emerging");
    if(t.videos<=6&&lift>=1.5)t.tags.push("Few videos, strong interest");
    if(t.outliers>=2)t.tags.push("Repeat outliers");
    t.strength=Math.round(Math.min(t.channels,10)*3+Math.min(lift,3)*15+(t.compared?t.above/t.compared:0)*25);
    t.promising=t.above>=1||lift>=1.25;
    const best=[...g].sort((a,b)=>(b.score||0)-(a.score||0));
    t.examples=best.slice(0,5).map(r=>r.id);
    const f=best.slice(0,10).map(r=>r.format), n=x=>f.filter(y=>y===x).length;
    t.format=f.reduce((a,b)=>n(b)>n(a)?b:a);
    return t;
  }).sort((a,b)=>b.strength-a.strength||cmp(a.topic,b.topic)).slice(0,40);
}
function findFormats(rows){
  const groups=new Map();
  rows.forEach(r=>{const k=r.format+"|"+r.kind;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)});
  return [...groups.values()].map(g=>{const w=g.filter(r=>WIN.includes(r.status));
    return {...groupStats(g),format:g[0].format,kind:g[0].kind,repeats:w.length>=3&&uniq(w.map(r=>r.channel_id)).length>=2}})
    .sort((a,b)=>b.repeats-a.repeats||(b.compared?b.above/b.compared:0)-(a.compared?a.above/a.compared:0)||b.median_vpd-a.median_vpd);
}
function findOpps(topics,rows){
  const byId=Object.fromEntries(rows.map(r=>[r.id,r]));
  return topics.filter(t=>t.promising).slice(0,12).map(t=>{
    const [interesting,ideas,hooks]=PLAYBOOK[t.format];
    const name=t.topic.replace(/(^|\s)\S/g,c=>c.toUpperCase()), fill=s=>s.split("{T}").join(name);
    const why=[`${t.videos} videos from ${t.channels} channels mention it.`,
      `Median speed is ${t.median_vpd.toLocaleString("en-US")} views/day, ${t.speed_lift}x the median of this data set.`,
      t.compared?`${t.above} of ${t.compared} channel-compared videos reached at least 1.5x their channel's median.`:"No channel comparison is available yet, so treat this as weak evidence."];
    const g=t.examples.map(i=>byId[i]), shorts=g.filter(r=>r.kind==="short");
    const shape=shorts.length*2>=g.length?`Vertical Short, about ${Math.trunc(median(shorts.map(r=>r.seconds)))} seconds (median of the example Shorts)`
      :`Long-form video, about ${Math.max(1,Math.round(median(g.filter(r=>r.kind==="long").map(r=>r.seconds))/60))} minutes (median of the examples)`;
    return {topic:t.topic,tags:t.tags,format:t.format,evidence:(t.channels<3||t.compared<3)?"Thin":t.videos<10?"Moderate":"Broader",
      why:why.join(" "),interesting,ideas:ideas.map(fill),hooks:hooks.map(fill),suggested_format:`${t.format}. ${shape}.`,examples:t.examples.slice(0,3)};
  });
}

// ===== Storage (stays in this browser) =====
const store={get(k,d){try{return JSON.parse(localStorage.getItem("radar."+k))??d}catch(e){return d}},
  set(k,v){try{localStorage.setItem("radar."+k,JSON.stringify(v))}catch(e){throw new Error("This browser blocked saving. Turn off private browsing and try again.")}}};
const emptyDb=()=>({videos:{},channels:{},log:[],last_run:null});
let db=emptyDb(), saved=[], idb=null, storageWarning="";
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
async function openDb(){
  try{const open=indexedDB.open("trend-radar",1);open.onupgradeneeded=()=>open.result.createObjectStore("kv");
    idb=await req(open);db=(await req(idb.transaction("kv").objectStore("kv").get("db")))||emptyDb();
  }catch(e){storageWarning="This browser is not letting the app keep data, so results will be lost when you close the page."}
}
async function persist(){if(!idb)return;try{await req(idb.transaction("kv","readwrite").objectStore("kv").put(db,"db"))}
  catch(e){storageWarning="Could not save results in this browser (storage may be full)."}}
async function purge(){
  const cutoff=Date.now()-RETENTION_DAYS*DAY, fresh=t=>Date.parse(t)>cutoff;
  for(const b of ["videos","channels"])db[b]=Object.fromEntries(Object.entries(db[b]).filter(([,v])=>fresh(v.fetched_at)));
  db.log=db.log.filter(e=>fresh(e.time));
  let changed=false;
  saved.forEach(s=>{if(s.source_fetched&&!fresh(s.source_fetched)){s.source_title=s.source_fetched="";changed=true}});
  if(changed)store.set("saved",saved);
}

// ===== YouTube API =====
const job={running:false,message:"",progress:0,error:null,warnings:[]};
const pacificDay=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"}).format(new Date());
function usage(){const u=store.get("usage",{});return u.day===pacificDay()?u:{day:pacificDay(),search:0,units:0}}
class ApiError extends Error{constructor(m,fatal){super(m);this.fatal=fatal}}
async function yt(endpoint,params){
  const key=store.get("key","");
  const clean=Object.fromEntries(Object.entries(params).filter(([,v])=>v!=null&&v!==""));
  const record=(count,error)=>{const u=usage();u[endpoint==="search"?"search":"units"]++;try{store.set("usage",u)}catch(e){}
    const p={...clean};if(p.id)p.id=p.id.split(",").length+" ids";
    db.log=[...db.log,{time:nowIso(),endpoint:endpoint+".list",results:count,error,params:p}].slice(-500)};
  let res,data;
  try{res=await fetch("https://www.googleapis.com/youtube/v3/"+endpoint+"?"+new URLSearchParams(clean),
      {headers:{"X-Goog-Api-Key":key},signal:AbortSignal.timeout?AbortSignal.timeout(30000):undefined});
    data=await res.json();
  }catch(e){const t="Could not reach YouTube. Check your internet connection and keep this page open.";record(0,t);throw new ApiError(t,true)}
  if(!res.ok){
    const err=data.error||{}, reason=((err.errors||[])[0]||{}).reason||"", msg=err.message||"";
    const text=`YouTube API error ${res.status} ${reason}: ${msg}`.split(key).join("[key]");
    record(0,text);
    const fatal=/quota|api key|keyinvalid|not been used|disabled|forbidden|blocked|ratelimit/i.test(reason+" "+msg)
      &&!(endpoint==="playlistItems"&&reason==="playlistNotFound");
    throw new ApiError(text,fatal);
  }
  record((data.items||[]).length,null);
  return data;
}
async function searchIds(q,after,order,pages,region,language,short){
  let ids=[],token=null;
  for(let i=0;i<pages;i++){
    const d=await yt("search",{part:"id",q,type:"video",order,maxResults:50,publishedAfter:after,regionCode:region,
      relevanceLanguage:language,videoDuration:short?"short":null,pageToken:token});
    ids.push(...(d.items||[]).map(x=>x.id&&x.id.videoId).filter(Boolean));
    token=d.nextPageToken;if(!token)break;
  }
  return ids;
}
async function batched(endpoint,ids,extra){
  const out=[];
  for(let i=0;i<ids.length;i+=50)out.push(...((await yt(endpoint,{...extra,id:ids.slice(i,i+50).join(",")})).items||[]));
  return out;
}
const getVideos=ids=>batched("videos",ids,{part:"snippet,statistics,contentDetails,player",maxHeight:720});

async function collect(o){
  const after=new Date(Date.now()-o.days*DAY).toISOString().replace(/\.\d+Z$/,"Z");
  let queries=o.topics.map(t=>"brawl stars "+t);
  if(o.custom)queries.push("brawl stars "+o.custom);
  if(o.shorts_only)queries=queries.map(q=>q+" #shorts");
  const found=new Map();let stopped=null;
  for(const [i,q] of queries.entries()){
    job.message=`Searching ${i+1} of ${queries.length}: ${q}`;job.progress=5+45*i/queries.length;
    let ids;
    try{ids=await searchIds(q,after,o.order,o.pages,o.region,o.language,o.shorts_only)}
    catch(e){if(!found.size)throw e;stopped=e;break}
    ids.forEach((id,rank)=>{if(!found.has(id))found.set(id,{});found.get(id)[q]=rank});
  }
  job.message=`Getting statistics for ${found.size} videos`;job.progress=52;
  const stamp=nowIso(), fresh=[];
  for(const item of await getVideos([...found.keys()])){
    const v=normalize(item,stamp);if(v.live)continue;
    const hit=found.get(v.id), old=db.videos[v.id]||{};
    v.queries=uniq([...(old.queries||[]),...Object.keys(hit)]).sort();v.rank=Math.min(...Object.values(hit));
    db.videos[v.id]=v;fresh.push(v);
  }
  db.last_run={time:stamp,queries,found:fresh.length,options:o};
  await persist();
  if(stopped)throw stopped;
  const order=fresh.filter(v=>v.relevant).sort((a,b)=>(perDay(b)||0)-(perDay(a)||0));
  const wanted=uniq(order.map(v=>v.channel_id)).slice(0,o.max_channels);
  const stale=Date.now()-BASELINE_HOURS*3600000;
  const todo=wanted.filter(c=>!(db.channels[c]&&db.channels[c].baseline&&Date.parse(db.channels[c].fetched_at)>stale));
  if(!todo.length)return;
  job.message=`Reading ${todo.length} channels`;
  const channels=await batched("channels",todo,{part:"snippet,statistics,contentDetails"});
  for(const [n,ch] of channels.entries()){
    job.message=`Comparing channel ${n+1} of ${channels.length}: ${ch.snippet.title}`;job.progress=60+40*n/channels.length;
    const st=ch.statistics||{};
    const entry={title:ch.snippet.title,fetched_at:nowIso(),subscribers:st.hiddenSubscriberCount?null:toInt(st.subscriberCount)};
    try{
      const list=await yt("playlistItems",{part:"contentDetails",playlistId:ch.contentDetails.relatedPlaylists.uploads,maxResults:50});
      const items=await getVideos((list.items||[]).map(i=>i.contentDetails.videoId)), at=nowIso();
      entry.baseline=items.map(i=>normalize(i,at)).filter(v=>!v.live)
        .map(v=>({id:v.id,views:v.views,published:v.published,kind:v.kind,fetched_at:v.fetched_at}));
    }catch(e){if(!(e instanceof ApiError)||e.fatal)throw e;job.warnings.push(entry.title+": "+e.message)}
    db.channels[ch.id]=entry;
  }
}
async function runJob(o){
  let lock=null;
  try{lock=await navigator.wakeLock.request("screen")}catch(e){}   // keep the screen on during a run
  try{await purge();await collect(o);job.message="Done"}
  catch(e){job.error=e instanceof ApiError?e.message:"Unexpected error: "+e.message}
  finally{await persist();job.running=false;if(lock)lock.release()}
}

async function report(q){
  await purge();
  const days=Number(q.get("days")||30), kind=q.get("kind")||"all", only=(q.get("relevant")||"1")==="1";
  const videos=Object.values(db.videos), cutoff=Date.now()-days*DAY;
  const rows=scoreVideos(only?videos.filter(v=>v.relevant):videos,db.channels)
    .filter(r=>Date.parse(r.published)>=cutoff&&(kind==="all"||r.kind===kind));
  const topics=findTopics(rows);
  return {videos:rows,topics,formats:findFormats(rows),opportunities:findOpps(topics,rows),
    stored:videos.length,last_run:db.last_run,log:db.log.slice(-100).reverse()};
}

// ===== Stands in for the Python server =====
async function api(path,body){
  const url=new URL(path,"https://local.invalid"), p=url.pathname;
  if(p==="/api/status")return {has_key:!!store.get("key",""),job:{...job},usage:usage(),topics:TOPIC_QUERIES};
  if(p==="/api/report")return report(url.searchParams);
  if(p==="/api/saved"&&!body)return [...saved];
  if(p==="/api/key"){
    const key=String(body.key||"").trim();
    if(key&&!/^[A-Za-z0-9._-]{20,200}$/.test(key))throw new Error("That does not look like an API key.");
    store.set("key",key);return {ok:true};
  }
  if((p==="/api/collect"||p==="/api/supply"||p==="/api/test")&&!store.get("key",""))throw new Error("Add your API key in Settings first.");
  if(p==="/api/test"){try{await yt("videoCategories",{part:"snippet",regionCode:"US"});return {ok:true}}finally{await persist()}}
  if(p==="/api/restore"){
    if(!Array.isArray(body.items))throw new Error("That is not a backup file from this app.");
    const have=new Set(saved.map(s=>s.id));let added=0;
    for(const x of body.items.slice(0,1000)){if(!x||typeof x.idea!=="string")continue;
      const item=Object.fromEntries(["id","topic","idea","hook","notes","status","created","source_title","source_url","source_fetched"].map(k=>[k,String(x[k]||"").slice(0,2000)]));
      if(!/^https:\/\/www\.youtube\.com\//.test(item.source_url))item.source_url="";
      if(!item.id||have.has(item.id))continue;have.add(item.id);saved.push(item);added++}
    store.set("saved",saved);await purge();return {added};
  }
  if(p==="/api/collect"){
    const clamp=(v,a,b,d)=>Math.max(a,Math.min(Math.trunc(Number.isFinite(+v)?+v:d),b));
    const o={topics:(body.topics||[]).filter(t=>TOPIC_QUERIES.includes(t)),custom:String(body.custom||"").trim().slice(0,80),
      days:clamp(body.days,1,365,30),order:["viewCount","date","relevance"].includes(body.order)?body.order:"viewCount",
      pages:clamp(body.pages,1,3,1),region:String(body.region||"").toUpperCase().slice(0,2),
      language:String(body.language||"").toLowerCase().slice(0,2),shorts_only:!!body.shorts_only,max_channels:clamp(body.max_channels,0,150,40)};
    if(!o.topics.length&&!o.custom)throw new Error("Pick at least one search topic.");
    if(job.running)throw new Error("A research run is already in progress.");
    Object.assign(job,{running:true,message:"Starting",progress:2,error:null,warnings:[]});
    runJob(o);return {ok:true};
  }
  if(p==="/api/supply"){
    const topic=String(body.topic||"").slice(0,60);
    try{
      const ids=await searchIds("brawl stars "+topic,new Date(Date.now()-14*DAY).toISOString().replace(/\.\d+Z$/,"Z"),"relevance",1);
      const videos=(await getVideos(ids)).map(i=>normalize(i,nowIso())), words=topic.toLowerCase().split(/\s+/);
      const match=videos.filter(v=>v.relevant&&words.every(w=>v.title.toLowerCase().includes(w)));
      return {returned:videos.length,matching:match.length,capped:ids.length>=50,channels:uniq(match.map(v=>v.channel_id)).length,checked:nowIso()};
    }finally{await persist()}
  }
  if(p==="/api/saved"){
    if(body.delete)saved=saved.filter(s=>s.id!==body.delete);
    else if(body.id)saved.forEach(s=>{if(s.id===body.id)for(const k of ["notes","status"])if(k in body)s[k]=String(body[k]).slice(0,2000)});
    else{
      const item=Object.fromEntries(["topic","idea","hook","source_title","source_url"].map(k=>[k,String(body[k]||"").slice(0,500)]));
      const v=db.videos[body.video_id];
      saved.unshift({...item,id:Math.random().toString(36).slice(2,10),created:nowIso(),notes:"",status:"New",source_fetched:v?v.fetched_at:""});
    }
    store.set("saved",saved);return {ok:true};
  }
  if(p==="/api/clear"){
    if(job.running)throw new Error("Wait for the current run to finish.");
    db=emptyDb();saved.forEach(s=>s.source_title=s.source_fetched="");store.set("saved",saved);await persist();return {ok:true};
  }
  throw new Error("Not found");
}

// ===== Downloads =====
function download(name,text,type){
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
async function exportCsv(what){
  let cols,rows;
  if(what==="saved"){cols=["created","topic","idea","hook","notes","status","source_title","source_url"];rows=saved}
  else{const d=await report(new URLSearchParams(filterQuery()));
    if(what==="trends"){cols=["topic","tags","format","videos","channels","median_vpd","speed_lift","compared","above","outliers","recent","strength"];
      rows=d.topics.map(t=>({...t,tags:t.tags.join("; ")}))}
    else{cols=["title","url","channel","kind","format","published","fetched_at","views","views_per_day","subscribers","views_per_sub","channel_median","multiple","peers","score","status","confidence"];rows=d.videos}}
  const cell=v=>{let t=v==null?"":String(v);if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
  const text="\ufeff"+[cols,...rows.map(r=>cols.map(c=>r[c]))].map(r=>r.map(cell).join(",")).join("\r\n");
  download(`brawl-${what}-${new Date().toISOString().slice(0,10)}.csv`,text,"text/csv");
}
