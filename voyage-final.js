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
document.addEventListener('DOMContentLoaded',()=>{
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
 function render(){const ul=$('#voyage-checklist');ul.innerHTML=checks().map(([n,ok])=>`<li>${ok?'✅':'⬜'} ${n}</li>`).join('');
  const all=checks().every(c=>c[1]);$('#voyage-confirm-status').textContent=all?'Ready to confirm — copy or download your plan.':'Finish the unticked checks, then export.';}
 $('#voyage-warn-ok').addEventListener('change',e=>{e.target.checked?localStorage.setItem('voyage.warningsReviewed','1'):localStorage.removeItem('voyage.warningsReviewed');render()});
 $('#voyage-copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(summary());$('#voyage-confirm-status').textContent='Plan copied.'}catch(e){$('#voyage-confirm-status').textContent='Copy blocked by browser — use Download.'}});
 $('#voyage-download').addEventListener('click',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([summary()],{type:'text/plain'}));a.download='voyage-itinerary.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)});
 $('#voyage-print').addEventListener('click',()=>window.print());
 new MutationObserver(render).observe(content,{childList:true,subtree:true,characterData:true});
 document.addEventListener('change',render); render();
 // Keyboard: "/" focuses destination, Esc closes open modals/dropdowns
 document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){e.preventDefault();$('#destination-search')?.focus()}
  if(e.key==='Escape')document.querySelectorAll('.search-results').forEach(el=>el.style.display='none')});
});
})();
