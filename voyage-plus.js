/* Voyage Plus — compare (honest links), personalisation, community highlights, MapLibre preview. No transactions, no invented fares. */
(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dest=()=>($('#destination-search')?.value||'').trim();
const origin=()=>($('#origin-search')?.value||'').trim();
const days=()=>parseInt($('#days-value')?.textContent||'3',10)||3;
const budget=()=>{const v=($('#budget-value')?.textContent||'').replace(/[^0-9]/g,'');return v?parseInt(v,10):null};
const styles=()=>$$('input[name="travel-style"]:checked').map(i=>i.value);
function compare(){
 const d=dest(),o=origin(),el=$('#vp-compare'); if(!el)return;
 if(!d){el.innerHTML='<p class="style-hint">Pick a destination above — compare links for stays, flights, trains and buses appear here.</p>';return}
 const q=encodeURIComponent(d), oq=encodeURIComponent(o||'India'), b=budget(); const dt=$('#events-start')?.value||''; const co=dt?new Date(new Date(dt+'T12:00').getTime()+days()*864e5).toISOString().slice(0,10):''; const sky=dt?dt.slice(2).replace(/-/g,''):'';
 const perDay=b?Math.round(b/days()):null;
 const links=[
  ['🏨 Stays — Booking.com',`https://www.booking.com/searchresults.html?ss=${q}${dt?`&checkin=${dt}&checkout=${co}`:''}`],
  ['🏨 Stays — MakeMyTrip',`https://www.makemytrip.com/hotels/hotel-listing/?searchText=${q}`],
  ['🏨 Stays — Goibibo',`https://www.goibibo.com/hotels/hotels-in-${q.toLowerCase()}-ct/`],
  ['✈️ Flights — Skyscanner',`https://www.skyscanner.co.in/transport/flights/${oq}/${q}/${sky}`],
  ['✈️ Flights — Google Flights',`https://www.google.com/travel/flights?q=${encodeURIComponent('Flights from '+(o||'India')+' to '+d+(dt?' on '+dt:''))}`],
  ['🚆 Trains — IRCTC / RailYatri search',`https://www.google.com/search?q=${encodeURIComponent('trains from '+(o||'India')+' to '+d+' IRCTC')}`],
  ['🚌 Buses — redBus search',`https://www.google.com/search?q=${encodeURIComponent('redbus '+(o||'India')+' to '+d)}`]];
 el.innerHTML=`<p><strong>${esc(o||'Your city')} → ${esc(d)}</strong> · ${days()} days${perDay?` · ~₹${perDay.toLocaleString('en-IN')}/day budget guide`:''}</p>
 <p class="style-hint">Live fares/ratings live with providers — Voyage does not invent them or take payment. Compare there, add chosen stay/leg to your itinerary here.</p>
 <div class="vp-links">${links.map(([n,u])=>`<a class="vp-link" href="${u}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}</div>
 <div class="vp-row"><input id="vp-chosen" class="form-input" placeholder="Chosen stay / flight / train (name + time)"><button id="vp-chosen-add" class="vp-btn">Save choice</button></div><div id="vp-chosen-list"></div>`;
 const key='voyage-choices-v1'; const render=()=>{const a=JSON.parse(localStorage.getItem(key)||'[]');$('#vp-chosen-list').innerHTML=a.map((x,i)=>`<p>✓ ${esc(x)} <button data-del="${i}" class="vp-mini">remove</button></p>`).join('')};
 render();
 $('#vp-chosen-add').onclick=()=>{const v=$('#vp-chosen').value.trim();if(!v)return;const a=JSON.parse(localStorage.getItem(key)||'[]');a.push(v);localStorage.setItem(key,JSON.stringify(a));render()};
 el.onclick=e=>{const i=e.target.dataset?.del;if(i!==undefined){const a=JSON.parse(localStorage.getItem(key)||'[]');a.splice(+i,1);localStorage.setItem(key,JSON.stringify(a));render()}};
}
function forYou(){
 const el=$('#vp-foryou'); if(!el)return; const s=styles(),d=dest()||'your destination',b=budget();
 const tips={foodie:'Start days near a breakfast spot, keep one craving slot unplanned.',cultural:'Anchor each day with one museum/heritage sight, then wander nearby.',adventure:'Put the highest-energy activity first, buffer after.',relaxed:'Max 3 stops/day, long lunch, sunset slot protected.',nature:'Sunrise/sunset outdoors, midday shade/indoor.',nightlife:'Nap window before evening, stay near the night area.'};
 el.innerHTML=`<p><strong>For you in ${esc(d)}</strong></p>${s.length?s.map(x=>`<p>• <b>${esc(x)}</b>: ${tips[x]||'Mix must-dos with free gaps.'}</p>`).join(''):'<p class="style-hint">Pick travel styles above for personal tips.</p>'}
 ${(()=>{const known={jaipur:['Amber Fort (early)','Hawa Mahal + City Palace','Johari Bazaar'],delhi:['Humayun’s Tomb','Old Delhi food walk','Lodhi Gardens'],mumbai:['Gateway + Colaba','Bandra Bandstand','Juhu beach sunset'],goa:['Fontainhas walk','Palolem beach','Spice farm lunch']};const k=Object.keys(known).find(x=>d.toLowerCase().includes(x));const picks=k?known[k]:[...document.querySelectorAll('.plan-title')].slice(0,3).map(e=>e.textContent.trim()).filter(Boolean);return picks.length?'<p><b>Actual picks:</b></p>'+picks.map(x=>`<p>• <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(x+' '+d)}">${esc(x)} ↗</a></p>`).join(''):'<p class="style-hint">Generate Explore itinerary — picks from it appear here.</p>'})()}
 <p>💸 Cost-cutting: travel legs off-peak, stay near first stop of day, free sights first, one paid highlight/day${b?`, keep ~${Math.round(b*0.35).toLocaleString('en-IN')} (35%) aside for stay+transport`:''}.</p>
 <p class="style-hint">Personalisation today is on-device from your styles/budget. Live recommendations need backend approval.</p>`;
}
function community(){
 const el=$('#vp-community'); if(!el)return; const key='voyage-community-v1';
 const load=()=>JSON.parse(localStorage.getItem(key)||'[]');
 const render=()=>{const a=load();el.innerHTML=`<p><strong>Community highlights</strong></p><p class="style-hint">Tried it? Recommend it for the next traveller. Saved on this device until live backend is approved.</p>
 ${a.length?a.map((x,i)=>`<div class="vp-highlight"><b>${esc(x.place)}</b> ${'★'.repeat(x.rating)}<br>${esc(x.note)}<br><small>${esc(x.city||'')} · by ${esc(x.by||'traveller')}</small> <button class="vp-mini" data-cdel="${i}">remove</button></div>`).join(''):'<p class="style-hint">No highlights yet — add the first.</p>'}
 <input id="vp-c-place" class="form-input" placeholder="Place you recommend"><input id="vp-c-note" class="form-input" placeholder="Why — one honest line">
 <div class="vp-row"><label>Rating <select id="vp-c-rating" class="form-input" aria-label="Rating out of 5"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label><button id="vp-c-add" class="vp-btn">Add highlight</button></div>`;
  $('#vp-c-add').onclick=()=>{const place=$('#vp-c-place').value.trim(),note=$('#vp-c-note').value.trim();if(!place||!note){el.insertAdjacentHTML('beforeend','<p class="style-hint">Add place + one honest line first.</p>');return}const a=load();a.unshift({place,note,rating:+$('#vp-c-rating').value,city:dest(),by:'traveller'});localStorage.setItem(key,JSON.stringify(a));render()};
 };
 render(); el.onclick=e=>{const i=e.target.dataset?.cdel;if(i!==undefined){const a=load();a.splice(+i,1);localStorage.setItem(key,JSON.stringify(a));render()}};
}
let mapLibre=null,mapLibreLoading=null;
function loadMapLibre(){
 if(window.maplibregl)return Promise.resolve();
 if(mapLibreLoading)return mapLibreLoading;
 const css=document.createElement('link');css.rel='stylesheet';
 css.href='https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';document.head.appendChild(css);
 mapLibreLoading=new Promise((res,rej)=>{const s=document.createElement('script');
  s.src='https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
  s.onload=res;s.onerror=rej;document.head.appendChild(s)});
 return mapLibreLoading;
}
async function vectorMap(){
 const el=$('#vp-map'); if(!el||mapLibre)return;
 if(!window.maplibregl){el.innerHTML='<p class="style-hint">Loading vector map…</p>';
  try{await loadMapLibre()}catch(e){el.innerHTML='<p class="style-hint">Vector map could not load — main map still works.</p>';return}
  el.innerHTML=''}
 try{mapLibre=new maplibregl.Map({container:'vp-map',style:'https://demotiles.maplibre.org/style.json',center:[78.9,21.1],zoom:4});
 mapLibre.addControl(new maplibregl.NavigationControl(),'top-right');
 const centre=async()=>{try{const s=JSON.parse(localStorage.getItem('voyage.trip.v1')||'{}');const stops=s.stops||s.route?.stops||[];const last=stops[stops.length-1];if(last&&last.lat){mapLibre.flyTo({center:[last.lon,last.lat],zoom:11});return}const d=dest();if(d){const r=await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(d));const j=await r.json();if(j[0])mapLibre.flyTo({center:[+j[0].lon,+j[0].lat],zoom:11})}}catch(e){}};
 mapLibre.on('load',centre); setTimeout(centre,600);}catch(e){el.innerHTML='<p class="style-hint">Vector map could not load — main map still works.</p>'}
}
function refresh(){compare();forYou();community()}
(document.readyState==='loading'?fn=>document.addEventListener('DOMContentLoaded',fn):fn=>fn())(()=>{
 $$('.vp-tab').forEach(b=>b.onclick=()=>{$$('.vp-tab').forEach(x=>x.classList.toggle('active',x===b));$$('.vp-pane').forEach(p=>p.hidden=p.id!=='vp-'+b.dataset.vp);if(b.dataset.vp==='maplibre')setTimeout(vectorMap,50);refresh()});
 ['destination-search','origin-search'].forEach(id=>document.getElementById(id)?.addEventListener('change',refresh));
 document.addEventListener('change',e=>{if(e.target.name==='travel-style')refresh()});
 refresh(); /* no polling: tab clicks + change events above refresh this card */
});
})();
