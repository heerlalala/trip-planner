/* Voyage final polish: confirm-itinerary checklist + export, a11y helpers. */
(function(){'use strict';
const $=s=>document.querySelector(s);
function txt(el){return (el&&el.textContent||'').replace(/\s+/g,' ').trim()}
function summary(){
 const route=[txt($('#origin-search')&&{textContent:$('#origin-search').value}),txt($('#destination-search')&&{textContent:$('#destination-search').value})].filter(Boolean).join(' → ');
 const itin=txt($('#itinerary-panel')); const cost=txt($('#cost-panel'));
 return ['VOYAGE — CONFIRMED ITINERARY','Route: '+(route||'See plan below'),'Generated: '+new Date().toLocaleString('en-IN'),'',itin||'No itinerary generated yet — use Explore Places first.','',cost,'','Notes: Times/prices are estimates unless labelled live. Verify opening hours, tickets and transport before travel.'].join('\n');
}
function checks(){
 const dest=($('#destination-search')||{}).value||''; const itin=txt($('#itinerary-panel'));
 const dates=[...document.querySelectorAll('input[type=date]')].map(e=>e.value).filter(Boolean);
 const today=new Date().toISOString().slice(0,10);
 return [
  ['Destination chosen',!!dest.trim()],
  ['Itinerary generated',itin.length>80&&!/no itinerary/i.test(itin)],
  ['Dates are in the future',dates.length>0&&dates.every(d=>d>=today)],
  ['Warnings reviewed',!/closed|too late|warning/i.test(itin)||!!localStorage.getItem('voyage.warningsReviewed')],
  ['Share/export ready',true]
 ];
}
(document.readyState==='loading'?fn=>document.addEventListener('DOMContentLoaded',fn):fn=>fn())(()=>{
 const content=$('.sidebar-content'); if(!content)return;
 const card=document.createElement('section');card.className='glass-card voyage-confirm-card';card.id='voyage-confirm-card';card.dataset.vfTab='itinerary';
 card.setAttribute('aria-labelledby','voyage-confirm-title');
 card.innerHTML=`<div class="glass-card-header"><div class="icon" aria-hidden="true">✅</div><h3 id="voyage-confirm-title">Confirm my itinerary</h3></div>
 <p class="vf-note">Final check before you lock the plan. Export works offline once downloaded.</p>
 <ul id="voyage-checklist" aria-live="polite"></ul>
 <label class="vf-note"><input type="checkbox" id="voyage-warn-ok"> I reviewed warnings / closed places</label>
 <div class="vf-row"><button type="button" id="voyage-copy">📋 Copy plan</button><button type="button" id="voyage-download">⬇️ Download .txt</button><button type="button" id="voyage-print">🖨️ Print</button></div>
 <p class="vf-note" id="voyage-confirm-status" role="status" aria-live="polite"></p>`;
 const itin=$('#itinerary-panel'); if(itin&&itin.parentNode)itin.parentNode.insertBefore(card,itin.nextSibling); else content.appendChild(card);
 let lastCheckHtml='';
 function render(){const ul=$('#voyage-checklist');if(!ul)return;
  const html=checks().map(([n,ok])=>`<li>${ok?'✅':'⬜'} ${n}</li>`).join('');
  if(html===lastCheckHtml)return;lastCheckHtml=html;ul.innerHTML=html;
  const all=checks().every(c=>c[1]);$('#voyage-confirm-status').textContent=all?'Ready to confirm — copy or download your plan.':'Finish the unticked checks, then export.';}
 $('#voyage-warn-ok').addEventListener('change',e=>{e.target.checked?localStorage.setItem('voyage.warningsReviewed','1'):localStorage.removeItem('voyage.warningsReviewed');render()});
 $('#voyage-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(summary());$('#voyage-confirm-status').textContent='Plan copied.'}catch(e){$('#voyage-confirm-status').textContent='Copy blocked by browser — use Download.'}});
 $('#voyage-download').addEventListener('click',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([summary()],{type:'text/plain'}));a.download='voyage-itinerary.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)});
 $('#voyage-print').addEventListener('click',()=>window.print());
 let renderQueued=false;
 new MutationObserver(muts=>{if(muts.every(m=>card.contains(m.target)))return;
  if(!renderQueued){renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;render()})}})
  .observe(content,{childList:true,subtree:true,characterData:true});
 document.addEventListener('change',render); render();
 // Keyboard: "/" focuses destination, Esc closes open modals/dropdowns
 document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){e.preventDefault();$('#destination-search')?.focus()}
  if(e.key==='Escape')document.querySelectorAll('.search-results').forEach(el=>el.style.display='none')});
});
})();

/* Voyage final QA layer (23 Dec 2026): analytics-free error log, .ics export,
   community destination filter, share-link size cap + wishlist tombstones.
   Additive only — no payments, no network calls, nothing leaves the device. */
(function(){'use strict';
const $=s=>document.querySelector(s);
const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
const ERR_KEY='voyage.errors.v1',TOMB_KEY='voyage.group.tombstones.v1',WISH_KEY='voyage.group.wishlist.v1';
function load(k,f){try{const v=JSON.parse(localStorage.getItem(k));return v==null?f:v}catch(e){return f}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
/* --- analytics-free error handling: local ring buffer, deduped, no PII --- */
let lastErr='',lastAt=0;
function recordError(msg,src){msg=String(msg||'Unknown error').slice(0,200);
 if(/ResizeObserver loop/i.test(msg))return;
 const now=Date.now();if(msg===lastErr&&now-lastAt<5000)return;lastErr=msg;lastAt=now;
 const a=load(ERR_KEY,[]);a.push({at:new Date(now).toISOString(),msg,src:String(src||'').slice(0,80)});
 save(ERR_KEY,a.slice(-20));
 const s=$('#voyage-confirm-status');if(s)s.textContent='Something hiccuped — your trip is saved on this device. You can copy diagnostics below.';}
window.addEventListener('error',e=>recordError(e.message,e.filename?e.filename.split('/').pop()+':'+e.lineno:''));
window.addEventListener('unhandledrejection',e=>recordError((e.reason&&e.reason.message)||e.reason,'promise'));
/* --- wishlist tombstones: a removed must-do must not resurrect on merge ---
   group.js persists merges to WISH_KEY; filter tombstoned items there and
   hide their rows. Re-adding later (newer `at`) clears the tombstone. */
const tombKey=x=>x&&Number.isFinite(x.lat)&&Number.isFinite(x.lon)
 ? norm(x.title)+'|'+Number(x.lat).toFixed(3)+'|'+Number(x.lon).toFixed(3):'idea|'+norm(x&&x.title);
function applyTombstones(list){const t=load(TOMB_KEY,{});let changed=false;
 const out=(list||[]).filter(x=>{const at=t[tombKey(x)]||t['idea|'+norm(x.title)];if(!at)return true;
  if(Number(x.at)>at){delete t[tombKey(x)];delete t['idea|'+norm(x.title)];changed=true;return true}return false});
 if(changed)save(TOMB_KEY,t);return out}
try{const orig=localStorage.setItem.bind(localStorage);
 localStorage.setItem=function(k,v){if(k===WISH_KEY){try{v=JSON.stringify(applyTombstones(JSON.parse(v)))}catch(e){}}return orig(k,v)}}catch(e){}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-wish-remove]');if(!b)return;
 const wish=load(WISH_KEY,[]).find(x=>x.id===b.dataset.wishRemove);
 const row=b.closest('.group-wish-row');const title=wish?wish.title:(row?row.querySelector('.ev-name').textContent.replace(/^[⭐💡]\s*/,''):'');
 if(!title)return;const t=load(TOMB_KEY,{});t[tombKey(wish||{title})]=Date.now();t['idea|'+norm(title)]=Date.now();save(TOMB_KEY,t)},true);
function pruneWishRows(){const t=load(TOMB_KEY,{});if(!Object.keys(t).length)return;
 document.querySelectorAll('.group-wish-row').forEach(r=>{const n=r.querySelector('.ev-name');
  if(n&&t['idea|'+norm(n.textContent.replace(/^[⭐💡]\s*/,''))])r.remove()})}
/* --- share-link guard: reject oversized / zip-bomb payloads before merge --- */
async function guardShareHash(){const m=/(?:^#|&)trip=([^&]+)/.exec(location.hash||'');if(!m)return true;
 let bad=m[1].length>30000;
 if(!bad&&m[1][0]==='g'&&typeof DecompressionStream!=='undefined'){try{
   const b64=m[1].slice(1).replace(/-/g,'+').replace(/_/g,'/');
   const bin=atob(b64+'='.repeat((4-b64.length%4)%4));
   const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
   let total=0;for(;;){const{done,value}=await reader.read();if(done)break;total+=value.length;
     if(total>262144){bad=true;reader.cancel();break}}}catch(e){/* group.js shows its own error */}}
 if(bad){history.replaceState(null,'',location.pathname);
  const b=$('#shared-banner');if(b){b.style.display='';b.textContent='⚠️ That shared-trip link is too large to open safely — ask your friend to copy it again.'}
  recordError('Oversized share link rejected','share-guard');return false}return true}
/* --- community: show highlights for the chosen destination first --- */
let showAllCommunity=false,filtering=false,lastFilterSig='';
const cityMatch=(city,dest)=>{city=norm(city);dest=norm(dest);if(!dest)return true;
 const head=dest.split(',')[0].trim();return !!city&&(city.includes(head)||head.includes(city.split(',')[0].trim()))};
function filterCommunity(){const el=$('#vp-community');if(!el||filtering)return;
 const sig=(($('#destination-search')||{}).value||'')+'|'+showAllCommunity+'|'+el.querySelectorAll('.vp-highlight').length;
 if(sig===lastFilterSig)return;lastFilterSig=sig;filtering=true;
 try{const dest=($('#destination-search')||{}).value||'';let hidden=0,shown=0;
  el.querySelectorAll('.vp-highlight').forEach(h=>{const small=h.querySelector('small');
   const city=small?small.textContent.split('·')[0]:'';
   const ok=showAllCommunity||cityMatch(city,dest);h.style.display=ok?'':'none';ok?shown++:hidden++});
  let bar=el.querySelector('#vf-community-filter');
  if(dest.trim()&&(hidden||showAllCommunity)){if(!bar){bar=document.createElement('p');
    bar.id='vf-community-filter';bar.className='style-hint';
    const h=el.querySelector('.vp-highlight');el.insertBefore(bar,h||el.children[2]||null)}
   bar.textContent=showAllCommunity?'Showing highlights for all cities. '
     :'Showing '+shown+' highlight'+(shown===1?'':'s')+' for '+dest.trim()+(hidden?' ('+hidden+' for other cities hidden). ':' ');
   const btn=document.createElement('button');btn.type='button';btn.className='vp-mini';
   btn.textContent=showAllCommunity?'Only my destination':'Show all cities';
   btn.onclick=()=>{showAllCommunity=!showAllCommunity;filterCommunity()};bar.appendChild(btn)}
  else if(bar)bar.remove()}finally{filtering=false}}
/* --- .ics calendar export (floating local time, RFC 5545 escaping/folding) --- */
const icsEsc=s=>String(s||'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
function fold(line){const out=[];let s=line;while(s.length>73){out.push(s.slice(0,73));s=' '+s.slice(73)}out.push(s);return out.join('\r\n')}
const pad=n=>String(n).padStart(2,'0');
function icsDate(iso,dayOff,min){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+dayOff);
 return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'T'+pad(Math.floor(min/60)%24)+pad(min%60)+'00'}
function buildICS(plan,startISO,destName){const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Voyage//Trip Planner//EN','CALSCALE:GREGORIAN'];
 let n=0;const days=(plan&&plan.days)||[];
 days.forEach(day=>{(day.items||[]).forEach(it=>{if(!it||!it.name||it.kind==='start'||it.kind==='end')return;
  const begin=Number.isFinite(it.begin)?it.begin:540,dwell=Math.max(15,Number(it.dwell)||60);
  lines.push('BEGIN:VEVENT','UID:voyage-'+startISO+'-'+(day.index||0)+'-'+(++n)+'@voyage-trip-planner',
   'DTSTAMP:'+stamp,'DTSTART:'+icsDate(startISO,day.index||0,begin),
   'DTEND:'+icsDate(startISO,day.index||0,begin+dwell),
   'SUMMARY:'+icsEsc(it.name),'LOCATION:'+icsEsc(it.venue||it.addr||destName||''),
   'DESCRIPTION:'+icsEsc((it.label||'Voyage stop')+' — times estimated, verify opening hours.'),
   'BEGIN:VALARM','TRIGGER:-PT30M','ACTION:DISPLAY','DESCRIPTION:'+icsEsc(it.name),'END:VALARM','END:VEVENT')})});
 if(!n){lines.push('BEGIN:VEVENT','UID:voyage-'+startISO+'-trip@voyage-trip-planner','DTSTAMP:'+stamp,
  'DTSTART;VALUE=DATE:'+startISO.replace(/-/g,''),'SUMMARY:'+icsEsc('Voyage trip'+(destName?' to '+destName:'')),
  'DESCRIPTION:Generate an itinerary in Voyage for timed stops.','END:VEVENT')}
 lines.push('END:VCALENDAR');return lines.map(fold).join('\r\n')+'\r\n'}
function downloadICS(){const start=(window.VoyagePlanner&&VoyagePlanner.getTripStart&&VoyagePlanner.getTripStart())
  ||($('#events-start')||{}).value||new Date().toISOString().slice(0,10);
 const plan=window.VoyagePlanner&&VoyagePlanner.getPlan?VoyagePlanner.getPlan():load('voyage.plan.cache.v1',null);
 const dest=($('#destination-search')||{}).value||'';
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([buildICS(plan,start,dest)],{type:'text/calendar'}));
 a.download='voyage-itinerary.ics';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 const s=$('#voyage-confirm-status');if(s)s.textContent='Calendar file downloaded — import it into Google/Apple Calendar.'}
(document.readyState==='loading'?fn=>document.addEventListener('DOMContentLoaded',fn):fn=>fn())(()=>{guardShareHash();pruneWishRows();
 const row=$('#voyage-confirm-card .vf-row');
 if(row&&!$('#voyage-ics')){const b=document.createElement('button');b.type='button';b.id='voyage-ics';
  b.textContent='📅 Calendar .ics';b.onclick=downloadICS;row.appendChild(b);
  const d=document.createElement('button');d.type='button';d.id='voyage-diagnostics';d.textContent='🩺 Copy diagnostics';
  d.onclick=async()=>{const txt=JSON.stringify({ua:navigator.userAgent,errors:load(ERR_KEY,[])},null,1);
   try{await navigator.clipboard.writeText(txt);$('#voyage-confirm-status').textContent='Diagnostics copied (stored only on this device, no analytics).'}
   catch(e){$('#voyage-confirm-status').textContent='Copy blocked by browser.'}};row.appendChild(d)}
 const comm=$('#vp-community');
 if(comm)new MutationObserver(()=>filterCommunity()).observe(comm,{childList:true});
 const wish=$('#group-wishlist');
 if(wish)new MutationObserver(()=>pruneWishRows()).observe(wish,{childList:true});
 filterCommunity()});
window.VoyageFinal={buildICS,cityMatch,applyTombstones,recordError,
 errors:()=>load(ERR_KEY,[]),clearErrors:()=>save(ERR_KEY,[])};
})();
