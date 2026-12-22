"use strict";
const VERSION="2.0";
const $=s=>document.querySelector(s);
// Text from YouTube is untrusted: always escape it.
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num=n=>n==null?"n/a":Number(n).toLocaleString();
const short=n=>n==null?"n/a":new Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(n);
const when=t=>t?new Date(t).toLocaleString():"never";

let tab="home",seg="topics",data=null,status=null,ideas=[],running=false,search="",sort="score",only="",shown=20;
const filterQuery=()=>`days=${$("#fDays").value}&kind=${$("#fKind").value}&relevant=${$("#fRel").checked?1:0}`;
const link=(url,inner,cls="")=>`<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>`;
const option=(v,label,cur)=>`<option value="${v}" ${v===cur?"selected":""}>${label}</option>`;

let hideTimer=null;
function banner(text,isError,progress){
  clearTimeout(hideTimer);
  if(text&&!isError&&progress==null)hideTimer=setTimeout(()=>banner(""),5000);   // good news fades; errors stay
  $("#status").hidden=!text;
  $("#status").innerHTML=text?`<div class="note ${isError?"err":""}">${esc(text)}${progress==null?"":`<div class="bar"><b style="width:${Math.round(progress)}%"></b></div>`}
    ${progress==null?'<div class="row gap"><button class="chip" id="dismiss">Dismiss</button></div>':""}</div>`:"";
}
async function refresh(){
  [data,ideas,status]=await Promise.all([api("/api/report?"+filterQuery()),api("/api/saved"),api("/api/status")]);
  render();
}
async function poll(){
  const j=(await api("/api/status")).job;
  if(j.running){banner(j.message+" · keep this page open",false,j.progress);setTimeout(poll,500);return}
  running=false;await refresh();
  if(j.error)banner(j.error+" (Anything collected before the error was kept.)",true);
  else banner("Research complete."+(j.warnings.length?` ${j.warnings.length} channel(s) could not be read.`:""));
}

function videoCard(v){
  const p=v.score_parts;
  return `<article class="card"><div class="vtop">
  ${link(v.url,`<img loading="lazy" src="${esc(v.thumbnail)}" alt="">`,"thumb")}
  <div><h3>${link(v.url,esc(v.title))}</h3><div class="muted">${esc(v.channel)} · ${new Date(v.published).toLocaleDateString()}</div></div></div>
  <div style="margin-top:8px"><b>${short(v.views)}</b> views · <b>${short(v.views_per_day)}</b>/day${v.multiple==null?"":` · <b>${v.multiple}×</b> usual`}</div>
  <div><span class="badge ${esc(v.status.split(" ")[0])}">${esc(v.status)}</span><span class="badge">${v.kind==="short"?(v.shape_known?"Likely Short":"Possible Short"):"Long"}</span><span class="badge">${esc(v.format)}</span></div>
  <details><summary>${v.score==null?"Why no score?":`Outlier score ${v.score}/100${v.confidence==="low"?" (low confidence)":""}`}</summary><div class="muted">
  ${v.score==null?(v.channel_checked?`Only ${v.peers} comparable videos on this channel; 5 are needed.`:"This channel was not compared. Raise “channels to compare” in Research.")
   :`${v.multiple}× the channel median of ${num(v.channel_median)} views (${v.peers} comparable videos).<br>Channel ${p.channel}/60 + speed ${p.velocity}/25 + subscriber reach ${p.reach==null?"hidden (rescaled from 85)":p.reach+"/15"}.`}
  <br>Views: ${num(v.views)} · Subscribers: ${num(v.subscribers)}${v.views_per_sub==null?"":` · ${v.views_per_sub} views per subscriber`}<br>Fetched ${esc(when(v.fetched_at))}</div></details>
  <div class="row gap">${link(v.url,"Watch","btn")}<button data-save-video="${esc(v.id)}">★ Save</button></div></article>`;
}
const videoList=l=>l.length?`<div class="list videos">${l.map(videoCard).join("")}</div>`:`<p class="muted">Nothing matches yet.</p>`;
function sorted(list,key){
  const f={score:v=>v.score??-1,views:v=>v.views??-1,newest:v=>Date.parse(v.published),vpd:v=>v.views_per_day??-1,multiple:v=>v.multiple??-1,relevance:v=>-v.rank}[key];
  return [...list].sort((a,b)=>f(b)-f(a));
}
const topicList=l=>l.length?`<div class="list">${l.map(t=>`<button class="topic" data-topic="${esc(t.topic)}"><h3>${esc(t.topic)} ›</h3>
  <div class="muted">${t.videos} videos · ${t.channels} channels · ${short(t.median_vpd)} views/day · ${t.above} of ${t.compared} beat their channel</div>
  ${t.tags.map(x=>`<span class="badge ok">${esc(x)}</span>`).join("")}</button>`).join("")}</div>`
  :`<p class="muted">No topic appears in 3 videos from 2 channels yet. Collect more data or widen the filters.</p>`;

function opportunityList(){
  if(!data.opportunities.length)return `<p class="muted">No promising topic yet. Collect more data or widen the filters.</p>`;
  const byId=Object.fromEntries(data.videos.map(v=>[v.id,v]));
  return `<p class="muted">Evidence comes from your data. Ideas and hooks are fill-in templates, not AI, so reword them and check claims in-game.</p>`+
  data.opportunities.map((o,i)=>`<div class="card"><h3>${esc(o.topic)}</h3><span class="badge">Evidence: ${o.evidence}</span>${o.tags.map(t=>`<span class="badge ok">${esc(t)}</span>`).join("")}
  <details><summary>Why it is working</summary><p>${esc(o.why)} <span class="muted">A correlation, not proof.</span></p><p>${esc(o.interesting)}</p></details>
  <p class="muted">${esc(o.suggested_format)}</p>
  <details><summary>3 video ideas</summary><ol>${o.ideas.map((x,n)=>`<li>${esc(x)}<br><button class="chip" data-save-opp="${i}" data-n="${n}">★ Save</button></li>`).join("")}</ol></details>
  <details><summary>5 hooks</summary><ul>${o.hooks.map(x=>`<li>${esc(x)}<br><button class="chip" data-copy="${esc(x)}">Copy</button></li>`).join("")}</ul></details>
  <details><summary>Example videos</summary><ul>${o.examples.map(id=>`<li>${link(byId[id].url,esc(byId[id].title))} <span class="muted">${num(byId[id].views)} views, fetched ${esc(when(byId[id].fetched_at))}</span></li>`).join("")}</ul></details>
  <div class="row gap"><button data-supply="${esc(o.topic)}">Check recent supply (1 search)</button></div><p class="muted" role="status"></p></div>`).join("");
}

const views={
  home(){
    if(!data.stored)return `<div class="card"><h3>${status.has_key?"Ready for your first research run":"Start here"}</h3>
      <p>${status.has_key?"Quick scan uses 3 of your 100 daily searches.":"Add your YouTube API key, then test it."}</p>
      <button class="primary wide" ${status.has_key?'data-preset="quick"':'data-tab="settings"'}>${status.has_key?"Run quick scan":"Add API key"}</button></div>
      <p class="muted">No sample data. Everything shown comes from your own requests.</p>`;
    const v=data.videos,stat=(l,n)=>`<div class="card"><div class="big">${n}</div><div class="muted">${l}</div></div>`;
    const hot=sorted(v.filter(x=>x.status==="Breakout"),"score").slice(0,5);
    return `<div class="stats">${stat("videos",v.length)}${stat("Shorts",v.filter(x=>x.kind==="short").length)}${stat("channels",new Set(v.map(x=>x.channel_id)).size)}
      ${stat("compared",v.filter(x=>x.multiple!=null).length)}${stat("outliers",v.filter(x=>x.status==="Breakout"||x.status==="Outlier").length)}</div>
      <p class="muted">Last run ${esc(when(data.last_run&&data.last_run.time))}. These describe only the videos you collected.</p>
      <h2>Breaking out now</h2>${videoList(hot)}<h2>Trending topics</h2>${topicList(data.topics.slice(0,5))}<h2>Most viewed</h2>${videoList(sorted(v,"views").slice(0,5))}`;
  },
  research(){
    return `<div class="card"><h3>One tap</h3><div class="row gap"><button class="primary" data-preset="quick">Quick scan (3 searches)</button><button data-preset="full">Full scan (8 searches)</button></div>
    <p class="muted">Both look at Shorts from the last 30 days. Today: ${status.usage.search}/100 searches, ${status.usage.units}/10,000 other units (this browser only).</p></div>
    <div class="card"><h3>Custom search</h3>
    <div class="field"><span>Topics</span><div class="checks">${status.topics.map(t=>`<label class="chip"><input type="checkbox" name="topic" value="${t}" checked>${t}</label>`).join("")}</div></div>
    <label class="field"><span>Extra search (optional)</span><input class="wide" id="rCustom" maxlength="80" placeholder="e.g. a brawler name"></label>
    <label class="field"><span>Uploaded within</span><select class="wide" id="rDays">${option("7","7 days","30")}${option("30","30 days","30")}${option("90","90 days","30")}${option("365","1 year","30")}</select></label>
    <label class="field"><span>Order</span><select class="wide" id="rOrder"><option value="viewCount">Views</option><option value="date">Newest</option><option value="relevance">Relevance</option></select></label>
    <label class="chip"><input type="checkbox" id="rShorts" checked> Focus on Shorts</label>
    <details><summary>Advanced</summary>
    <label class="field"><span>Pages per search (50 videos each)</span><select class="wide" id="rPages"><option>1</option><option>2</option><option>3</option></select></label>
    <label class="field"><span>Channels to compare</span><input class="wide" id="rChannels" type="number" inputmode="numeric" min="0" max="150" value="40"></label>
    <label class="field"><span>Region code</span><input class="wide" id="rRegion" value="US" maxlength="2"></label>
    <label class="field"><span>Language</span><input class="wide" id="rLang" value="en" maxlength="2"></label></details>
    <button class="primary wide" id="run">Run custom search</button></div>`;
  },
  videos(){
    return `<input type="search" id="q" placeholder="Search title or channel" value="${esc(search)}">
    <div class="row gap"><select id="sort" aria-label="Sort">${[["score","Outlier score"],["multiple","Channel multiple"],["vpd","Views per day"],["views","Views"],["newest","Newest"],["relevance","Relevance"]].map(o=>option(...o,sort)).join("")}</select>
    <select id="only" aria-label="Status">${["","Breakout","Outlier","Above normal","Normal for channel","Not enough data"].map(s=>option(s,s||"Any status",only)).join("")}</select>
    <button data-csv="videos">CSV</button></div><div id="results">${videoResults()}</div>`;
  },
  trends(){
    const bar=`<div class="seg">${[["topics","Topics"],["ideas","Ideas to make"],["formats","Formats"]].map(([k,l])=>`<button data-seg="${k}" class="${seg===k?"on":""}">${l}</button>`).join("")}</div>`;
    if(seg==="ideas")return bar+opportunityList();
    if(seg==="formats")return bar+`<p class="muted">Guessed from title wording. “Repeats” needs 3+ above-normal videos from 2+ channels.</p>`+data.formats.map(f=>`<div class="card"><h3>${esc(f.format)}</h3>
      <div class="muted">${f.kind==="short"?"Shorts":"Long"} · ${f.videos} videos · ${f.channels} channels · ${short(f.median_vpd)} views/day · ${f.above} of ${f.compared} above normal</div>${f.repeats?'<span class="badge ok">Repeats</span>':""}</div>`).join("");
    return bar+`<p class="muted">Tap a topic to see its videos. “Emerging” compares the last 7 days with older videos in your data.</p>${topicList(data.topics)}<button data-csv="trends">Export topics CSV</button>`;
  },
  saved(){
    return `<div class="card"><label class="field" style="margin-top:0"><span>Your own idea</span><input class="wide" id="own" maxlength="500"></label><button class="primary" id="addOwn">Add</button></div>
    ${ideas.map(s=>`<div class="card"><h3>${esc(s.idea)}</h3>${s.hook?`<p>Hook: ${esc(s.hook)}</p>`:""}<div class="muted">${esc(s.topic)} · ${esc(when(s.created))}</div>
    ${s.source_url?link(s.source_url,esc(s.source_title||"Source video")):""}
    <textarea data-notes="${esc(s.id)}" placeholder="Notes">${esc(s.notes)}</textarea>
    <div class="row"><select data-status="${esc(s.id)}" aria-label="Progress">${["New","Scripting","Filming","Published","Dropped"].map(x=>option(x,x,s.status)).join("")}</select><button data-delete="${esc(s.id)}">Delete</button></div></div>`).join("")||'<p class="muted">Tap ★ on a video or idea to keep it here.</p>'}
    <div class="row"><button data-csv="saved">Export CSV</button><button id="backup">Back up</button><label class="btn">Restore<input type="file" id="restore" accept=".json,application/json" hidden></label></div>`;
  },
  settings(){
    return `<div class="card"><h3>YouTube API key</h3><p>${status.has_key?"✅ Key saved in this browser.":"No key saved yet."}</p>
    <input type="password" id="key" autocomplete="off" placeholder="Paste your key">
    <div class="row gap"><button class="primary" id="saveKey">Save and test</button><button id="testKey">Test</button><button id="delKey">Remove</button></div>
    <p class="muted">Kept in this browser and sent only to Google. Don't save it on a shared device.</p>
    <p class="muted">If the test says “referer blocked”, set the key's website restriction to <b>${esc(location.origin)}/*</b></p></div>
    <div class="card"><h3>Stored data</h3><p class="muted">${data.stored} videos. Deleted after 30 days.</p><button id="clear">Delete collected data</button></div>
    <div class="card"><h3>How scoring works</h3><ul><li>Views per day = views ÷ age in days (at least 1).</li><li>Channel median uses up to 50 recent uploads of the same type, at least 3 days old; 5 are required.</li>
    <li>Score: channel multiple (60), speed among your collected videos (25), views per subscriber (15).</li><li>Breakout: 3× the median, 1,000+ views, 14 days old or less. Outlier: the same but older.</li></ul>
    <h3>Limits</h3><ul><li>The API has no Shorts flag, so it is estimated from length and shape.</li><li>Search returns a sample, not all of YouTube.</li><li>No retention, watch time or view history.</li><li>Data comes from the YouTube Data API v3. Scores, topics and ideas are this app's own, not YouTube's.</li></ul>
    <details><summary>Request log (latest 100)</summary>${data.log.map(l=>`<p class="muted">${esc(when(l.time))} · ${esc(l.endpoint)} · ${l.error?esc(l.error):l.results+" results"}<br>${esc(Object.entries(l.params).map(([k,v])=>k+"="+v).join(" · "))}</p>`).join("")}</details></div>
    <p class="muted">Version ${VERSION}</p>`;
  }
};
function videoResults(){
  const q=search.toLowerCase();
  const list=sorted(data.videos.filter(v=>(v.title+" "+v.channel).toLowerCase().includes(q)&&(!only||v.status===only)),sort);
  return `<p class="muted">${list.length} videos</p>${videoList(list.slice(0,shown))}${list.length>shown?'<button class="wide" id="more" style="margin-top:10px">Show more</button>':""}`;
}
function render(){
  if(!data)return;
  document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("on",b.dataset.tab===tab));
  $("#filters").hidden=!["home","videos","trends"].includes(tab);
  $("#view").innerHTML=views[tab]();
}
const go=t=>{tab=t;shown=20;render();window.scrollTo(0,0)};
async function run(options){
  if(running)return;
  await api("/api/collect",options);running=true;
  $("#fDays").value=String(options.days);go("home");poll();
}
const base={days:30,order:"viewCount",shorts_only:true,pages:1,region:"US",language:"en",custom:""};
const PRESETS={quick:{...base,topics:["facts","update","challenge"],max_channels:20},full:{...base,topics:TOPIC_QUERIES,max_channels:40}};
async function saveIdea(el,item){await api("/api/saved",item);ideas=await api("/api/saved");el.textContent="Saved ✓";el.disabled=true}
async function testKey(){banner("Testing your key…",false,50);await api("/api/test",{});banner("Your key works. Open Research to start.")}

document.addEventListener("click",async e=>{
  const el=e.target.closest("button");if(!el)return;const d=el.dataset;
  try{
    if(d.tab)go(d.tab);
    else if(d.seg){seg=d.seg;render()}
    else if(d.topic){search=d.topic;only="";go("videos")}
    else if(d.preset){if(!status.has_key){go("settings");banner("Add your API key first.")}else await run(PRESETS[d.preset])}
    else if(d.csv)await exportCsv(d.csv);
    else if(d.copy){await navigator.clipboard.writeText(d.copy);el.textContent="Copied ✓"}
    else if(el.id==="dismiss")banner("");
    else if(el.id==="more"){shown+=20;$("#results").innerHTML=videoResults()}
    else if(el.id==="run")await run({topics:[...document.querySelectorAll("[name=topic]:checked")].map(x=>x.value),custom:$("#rCustom").value,days:+$("#rDays").value,
      order:$("#rOrder").value,shorts_only:$("#rShorts").checked,pages:+$("#rPages").value,max_channels:+$("#rChannels").value,region:$("#rRegion").value,language:$("#rLang").value});
    else if(el.id==="saveKey"){const key=$("#key").value.trim();if(!key)return;await api("/api/key",{key});await refresh();await testKey()}
    else if(el.id==="testKey")await testKey();
    else if(el.id==="delKey"){await api("/api/key",{key:""});await refresh();banner("Key removed.")}
    else if(el.id==="clear"){if(confirm("Delete all collected videos?")){await api("/api/clear",{});await refresh()}}
    else if(d.saveVideo){const v=data.videos.find(x=>x.id===d.saveVideo);
      await saveIdea(el,{idea:`Original take on a ${v.format} video`,topic:v.format,source_title:v.title,source_url:v.url,video_id:v.id})}
    else if(d.saveOpp){const o=data.opportunities[d.saveOpp],v=data.videos.find(x=>x.id===o.examples[0]);
      await saveIdea(el,{idea:o.ideas[d.n],hook:o.hooks[d.n],topic:o.topic,source_title:v.title,source_url:v.url,video_id:v.id})}
    else if(d.supply){el.disabled=true;const r=await api("/api/supply",{topic:d.supply});
      el.closest(".card").querySelector("[role=status]").textContent=`Last 14 days: ${r.matching} of ${r.returned} results (${r.channels} channels) name this topic in the title${r.capped?"; more exist beyond this page":""}. Checked ${when(r.checked)}.`;
      status=await api("/api/status")}
    else if(el.id==="addOwn"){const idea=$("#own").value.trim();if(idea){await api("/api/saved",{idea});ideas=await api("/api/saved");render()}}
    else if(d.delete){if(confirm("Delete this idea?")){await api("/api/saved",{delete:d.delete});ideas=await api("/api/saved");render()}}
    else if(el.id==="backup")download("trend-radar-ideas.json",JSON.stringify(ideas),"application/json");
  }catch(err){banner(err.message,true);el.disabled=false}
});
document.addEventListener("change",async e=>{
  const el=e.target;
  try{
    if(["fDays","fKind","fRel"].includes(el.id)){shown=20;await refresh()}
    else if(el.id==="sort"){sort=el.value;$("#results").innerHTML=videoResults()}
    else if(el.id==="only"){only=el.value;$("#results").innerHTML=videoResults()}
    else if(el.id==="restore"&&el.files[0]){let items;try{items=JSON.parse(await el.files[0].text())}catch(x){}
      const r=await api("/api/restore",{items});await refresh();banner(`Restored ${r.added} idea(s).`)}
    else if(el.dataset.notes||el.dataset.status){
      await api("/api/saved",el.dataset.notes?{id:el.dataset.notes,notes:el.value}:{id:el.dataset.status,status:el.value});ideas=await api("/api/saved")}
  }catch(err){banner(err.message,true)}
});
document.addEventListener("input",e=>{if(e.target.id==="q"){search=e.target.value;shown=20;$("#results").innerHTML=videoResults()}});
(async()=>{saved=store.get("saved",[]);await openDb();tab="home";await refresh();if(storageWarning)banner(storageWarning,true)})()
  .catch(e=>{$("#view").textContent="The app could not start: "+e.message});
