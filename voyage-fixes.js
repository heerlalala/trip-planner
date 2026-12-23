/* Voyage top fixes: clean start, Route/Meet-up modes, tabs, pin cap. */
(function(){'use strict';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
function future(days){const d=new Date();d.setDate(d.getDate()+days);return iso(d)}
(document.readyState==='loading'?fn=>document.addEventListener('DOMContentLoaded',fn):fn=>fn())(()=>{
 const content=$('.sidebar-content'); if(!content)return;
 // Clean start + example + mode + tabs UI
 const bar=document.createElement('div');bar.className='voyage-fixes-bar';
 bar.innerHTML=`<div class="vf-row" role="group" aria-label="Trip type">
  <button type="button" data-mode="route" class="vf-mode">🛣️ Route trip</button>
  <button type="button" data-mode="meet" class="vf-mode">🤝 Meet-up trip</button></div>
  <div class="vf-row"><button type="button" id="vf-clean">✨ Start clean</button>
  <button type="button" id="vf-example">Try Delhi meet-up example</button></div>
  <nav class="vf-tabs" aria-label="Voyage sections">${['Plan','Itinerary','Explore','Friends','More'].map((t,i)=>`<button type="button" data-tab="${t.toLowerCase()}" class="${i?'':'active'}">${t}</button>`).join('')}</nav>
  <p class="vf-note" id="vf-note"></p>`;
 content.prepend(bar);
 // assign tabs by card id / heading
 const map={'group-card':'friends','meet-card':'friends','voyage-plus-card':'more','craving-card':'explore','events-card':'explore','itinerary-panel':'itinerary','cost-panel':'itinerary','ai-recommendation-card':'itinerary'};
 $$('.sidebar-content > .glass-card').forEach(c=>{
   let tab=map[c.id]||'plan';
   const h=(c.querySelector('h3')?.textContent||'').toLowerCase();
   if(h.includes('explore'))tab='explore';
   c.dataset.vfTab=tab;
 });
 let mode=localStorage.getItem('voyage.mode')||'route', tab='plan';
 function apply(){
   document.body.dataset.voyageMode=mode;
   $$('.vf-mode').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
   $$('.vf-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
   $$('.sidebar-content > .glass-card').forEach(c=>{
     let show=(c.dataset.vfTab||'plan')===tab;
     if(c.id==='meet-card'&&mode!=='meet')show=false;
     if(mode==='meet'&&['route-card'].some(x=>c.classList.contains(x)))show=false;
     if(mode==='meet'&&tab==='plan'&&c.id!=='meet-card'&&c.dataset.vfTab==='plan')show=false;
     if(mode==='meet'&&tab==='plan'&&c.id==='meet-card')show=true;
     c.style.display=show?'':'none';
     if(show&&(c.id==='itinerary-panel'||c.id==='cost-panel'||c.id==='ai-recommendation-card')&&!c.textContent.trim())c.style.display='none';
   });
   $('#vf-note').textContent=mode==='route'?'Route trip: one route, your itinerary. Meet-up tools are hidden.':'Meet-up trip: friends arrive from different cities to one meeting place.';
   localStorage.setItem('voyage.mode',mode);
 }
 bar.addEventListener('click',e=>{
   const m=e.target.closest('[data-mode]'),t=e.target.closest('[data-tab]');
   if(m){mode=m.dataset.mode;if(mode==='route'){const cb=$('#meet-enabled');if(cb&&cb.checked){cb.checked=false;cb.dispatchEvent(new Event('change',{bubbles:true}))}}tab=mode==='meet'?'friends':'plan';apply()}
   if(t){tab=t.dataset.tab;apply();content.scrollTop=0}
   if(e.target.id==='vf-clean'){if(!confirm('Start clean? This deletes the trip, expenses and wishlist on this device. Cloud trips stay saved.'))return;Object.keys(localStorage).filter(k=>k.startsWith('voyage')).forEach(k=>localStorage.removeItem(k));location.hash='';location.reload()}
   if(e.target.id==='vf-example'){mode='meet';tab='friends';apply();$('#meet-example')?.click();const cb=$('#meet-enabled');if(cb&&!cb.checked){cb.checked=true;cb.dispatchEvent(new Event('change',{bubbles:true}))}apply()}
 });
 // Future dates, never past; clear stale example identity on clean route start
 ['meet-start','events-start'].forEach(id=>{const el=document.getElementById(id);if(!el)return;el.min=iso(new Date())});
 const gn=$('#group-name'); 
 // When itinerary appears, jump to Itinerary tab once
 let jumped=false;
 new MutationObserver(()=>{const p=$('#itinerary-panel');if(p&&p.style.display!=='none'&&p.textContent.includes('Your')&&!jumped){jumped=true;tab='itinerary';apply()}}).observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});
 // Pin soup cap: show first 40 markers, badge for rest (clustering-lite)
 const badge=document.createElement('div');badge.className='vf-pin-badge';badge.hidden=true;document.body.appendChild(badge);
 let pinQueued=false,pinCount=-1;
 const capPins=()=>{pinQueued=false;const pins=$$('.leaflet-marker-icon');
   if(pins.length===pinCount)return;pinCount=pins.length;
   pins.forEach((p,i)=>p.style.display=i<40?'':'none');
   badge.hidden=pins.length<=40;badge.textContent=pins.length>40?`📍 Showing 40 of ${pins.length} pins — zoom or filter to see more`:''};
 const queueCap=()=>{if(!pinQueued&&!document.hidden){pinQueued=true;requestAnimationFrame(capPins)}};
 const mapEl=document.getElementById('map');
 if(mapEl)new MutationObserver(queueCap).observe(mapEl,{childList:true,subtree:true});
 queueCap();
 apply();
});
})();
