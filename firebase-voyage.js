/* Voyage × Firebase: Google sign-in, cloud trips, collaborators.
   Falls back to local-only when offline / signed out / SDK fails. */
(function(){
'use strict';
const config={apiKey:'AIzaSyCQDRSOYByZ_odpELCd2hH4lERCzCOffNE',authDomain:'voyage-trip-planner-heer.firebaseapp.com',projectId:'voyage-trip-planner-heer',storageBucket:'voyage-trip-planner-heer.firebasestorage.app',messagingSenderId:'491255570295',appId:'1:491255570295:web:b2aa60974f4830a5004b72'};
let auth=null,db=null,user=null,currentTripId=localStorage.getItem('voyage.cloudTripId')||'',lastHash='';
const $=s=>document.querySelector(s);
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function status(m){const e=$('#fb-status');if(e)e.textContent=m}
const ALLOW=['voyage.trip.v1','voyage.extras.v1','voyage.meet.v1','voyage.group.wishlist.v1','voyage.group.name.v1','voyage.group.tombstones.v1','voyage.plan.prefs.v1','voyage.expenses.v1','voyage.mode','voyage-community-v1','voyage-choices-v1'];function bundle(){const o={};ALLOW.forEach(k=>{const v=localStorage.getItem(k);if(v!=null)o[k]=v});return o}
function titleFrom(b){try{const t=JSON.parse(b['voyage.trip.v1']||'{}');const d=t.destination&&t.destination.name,o=t.origin&&t.origin.name;if(o&&d)return o+' → '+d;if(d)return 'Trip to '+d}catch(e){}return 'My Voyage trip'}
function render(){
 const e=$('#fb-body');if(!e)return;
 if(!user){e.innerHTML='<p class="style-hint">Sign in to save trips to the cloud and plan with collaborators. Signed out, everything still works on this device.</p><button type="button" class="craving-go" id="fb-signin">Sign in with Google</button>';
  $('#fb-signin').onclick=()=>{status('Loading cloud sign-in…');ensureSdk().then(signIn).catch(()=>status('Cloud unavailable — local planning works.'))};return}
 e.innerHTML='<p class="style-hint">Signed in as <b>'+esc(user.displayName||user.email)+'</b></p>'+
 '<div class="group-share-row"><button type="button" class="craving-go" id="fb-save">☁️ Save trip to cloud</button><button type="button" class="craving-go" id="fb-signout">Sign out</button></div>'+
 '<div id="fb-trips" aria-live="polite">Loading your trips…</div>'+
 '<div class="craving-search"><input type="email" id="fb-invite-email" placeholder="Collaborator Google email" aria-label="Collaborator email"><button type="button" class="craving-go" id="fb-invite">Invite</button></div>'+
 '<p class="style-hint">Collaborator signs in once first, then invite by their Google email. They can then open and edit this trip.</p>';
 $('#fb-signout').onclick=()=>auth.signOut();
 $('#fb-save').onclick=()=>save(true);
 $('#fb-invite').onclick=invite;
 listTrips();
}
async function signIn(){try{status('Opening Google sign-in…');await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider())}catch(e){status('Sign-in failed: '+e.message+' — local planning still works.')}}
async function save(manual){
 if(!user||!db)return;
 const b=bundle(),h=JSON.stringify(b);
 if(!manual&&h===lastHash)return;
 try{
  if(h.length>900000){status('Trip too large to sync — saved on this device.');return}const data={title:titleFrom(b),bundle:b,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:user.email};
  if(currentTripId){await db.collection('trips').doc(currentTripId).set(data,{merge:true})}
  else{data.ownerId=user.uid;data.memberIds=[user.uid];data.createdAt=firebase.firestore.FieldValue.serverTimestamp();const ref=await db.collection('trips').add(data);currentTripId=ref.id;localStorage.setItem('voyage.cloudTripId',currentTripId)}
  lastHash=h;status('Saved to cloud ✓ '+new Date().toLocaleTimeString());if(manual)listTrips();
 }catch(e){status('Cloud save failed ('+e.message+') — saved on this device.')}
}
async function listTrips(){
 const box=$('#fb-trips');if(!box||!user)return;
 try{
  const snap=await db.collection('trips').where('memberIds','array-contains',user.uid).get();
  if(snap.empty){box.innerHTML='<p class="style-hint">No cloud trips yet — save this one.</p>';return}
  box.innerHTML=snap.docs.map(d=>{const t=d.data();return '<div class="events-result"><b>'+esc(t.title||'Trip')+'</b> '+(d.id===currentTripId?'· current':'')+'<br><button type="button" class="craving-go" data-fb-load="'+d.id+'">Open</button></div>'}).join('');
  box.querySelectorAll('[data-fb-load]').forEach(btn=>btn.onclick=()=>load(btn.dataset.fbLoad));
 }catch(e){box.textContent='Could not load cloud trips: '+e.message}
}
async function load(id){
 try{const doc=await db.collection('trips').doc(id).get();if(!doc.exists)return status('Trip not found.');
  if(!confirm('Open this cloud trip? It replaces the trip on this device.'))return;const b=doc.data().bundle||{};ALLOW.forEach(k=>localStorage.removeItem(k));Object.keys(b).filter(k=>ALLOW.includes(k)).forEach(k=>localStorage.setItem(k,b[k]));
  localStorage.setItem('voyage.cloudTripId',id);status('Opening cloud trip…');location.reload();
 }catch(e){status('Open failed: '+e.message)}
}
async function invite(){
 const email=($('#fb-invite-email').value||'').trim().toLowerCase();
 if(!email)return status('Enter collaborator email.');
 if(!currentTripId){await save(true);if(!currentTripId)return}
 try{
  const q=await db.collection('users').where('email','==',email).limit(1).get();
  if(q.empty)return status('They need to sign in to Voyage once first, then invite again.');
  await db.collection('trips').doc(currentTripId).update({memberIds:firebase.firestore.FieldValue.arrayUnion(q.docs[0].id)});
  status('Collaborator added ✓ They will see this trip when signed in.');
 }catch(e){status('Invite failed: '+e.message)}
}
function inject(){
 const host=document.querySelector('.sidebar-content');if(!host||$('#fb-card'))return;
 const card=document.createElement('div');card.className='glass-card';card.id='fb-card';card.dataset.vfTab='friends';
 card.innerHTML='<div class="glass-card-header"><div class="icon">☁️</div><h3>Cloud & collaborators</h3></div><div id="fb-body"></div><div class="events-status" id="fb-status" aria-live="polite"></div>';
 host.insertBefore(card,host.firstChild);
}
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s)})}
let sdkPromise=null;
function ensureSdk(){
 if(auth&&db)return Promise.resolve();
 if(sdkPromise)return sdkPromise;
 sdkPromise=(async()=>{
  await loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
  await Promise.all([
   loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js'),
   loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js')]);
  firebase.initializeApp(config);auth=firebase.auth();db=firebase.firestore();
  try{await db.enablePersistence({synchronizeTabs:true})}catch(e){}
  auth.onAuthStateChanged(async u=>{user=u;render();
   if(u){try{await db.collection('users').doc(u.uid).set({email:(u.email||'').toLowerCase(),name:u.displayName||'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true})}catch(e){}
    status('Cloud ready ✓');}
  });
  setInterval(()=>{if(user&&currentTripId&&!document.hidden)save(false)},30000);
 })();
 sdkPromise.catch(()=>{sdkPromise=null});
 return sdkPromise;
}
function init(){
 inject();render();
 /* Signed-out visitors never download the Firebase SDKs: load them only
    for a returning signed-in user, or when Sign in is tapped. */
 let returning=false;
 try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);
  if(k&&k.startsWith('firebase:authUser:')){returning=true;break}}}catch(e){}
 if(returning)ensureSdk().catch(()=>{status('Cloud unavailable offline — local planning works.')});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.VoyageFirebase={save:()=>save(true),get user(){return user},get tripId(){return currentTripId}};
})();
