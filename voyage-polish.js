/* Voyage polish pass (23 Dec 2026): first-run onboarding, trip-readiness,
   empty states, toast instead of alert(), offline banner, mobile quick bar,
   accessibility touches. Additive only, no payments, no network calls. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var KEY = 'voyage.polish.onboarded.v1';
  /* Safety: opening someone else's shared link must never autosave over
     this device's own cloud trip. Detach (do not delete) the cloud id. */
  if (/(?:^#|&)trip=/.test(location.hash || '')) {
    try { localStorage.removeItem('voyage.cloudTripId'); } catch (e) {}
  }
  function store(k, v) { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var css = [
    '.vp2-card{border:1px solid rgba(242,193,78,.45);background:linear-gradient(160deg,rgba(70,60,94,.14),rgba(242,193,78,.10))}',
    '.vp2-steps{display:grid;gap:8px;margin:10px 0;padding:0;list-style:none}',
    '.vp2-steps li{display:flex;gap:10px;align-items:flex-start;font-size:.92rem;line-height:1.4}',
    '.vp2-num{flex:0 0 24px;height:24px;border-radius:50%;background:#463c5e;color:#fff;display:grid;place-items:center;font-size:.8rem;font-weight:700}',
    '.vp2-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.vp2-btn{min-height:44px;padding:10px 14px;border-radius:12px;border:1px solid rgba(70,60,94,.35);background:#463c5e;color:#fff;font-weight:600;cursor:pointer}',
    '.vp2-btn.ghost{background:transparent;color:inherit}',
    '.vp2-ready{display:grid;gap:6px;margin:8px 0;padding:0;list-style:none;font-size:.9rem}',
    '.vp2-ready li{display:flex;justify-content:space-between;gap:10px}',
    '.vp2-bar{height:8px;border-radius:99px;background:rgba(70,60,94,.18);overflow:hidden}',
    '.vp2-bar i{display:block;height:100%;background:linear-gradient(90deg,#463c5e,#f2c14e);transition:width .35s ease}',
    '.vp2-empty{padding:14px;border:1px dashed rgba(70,60,94,.4);border-radius:14px;font-size:.92rem;line-height:1.45}',
    '#vp2-toast{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:3000;background:#1b1533;color:#fff;border-radius:14px;padding:13px 16px;font:500 15px/1.45 system-ui,sans-serif;box-shadow:0 10px 34px rgba(0,0,0,.35);display:none}',
    '#vp2-toast.show{display:block}',
    '#vp2-offline{position:fixed;top:0;left:0;right:0;z-index:3001;background:#8a5a00;color:#fff;text-align:center;padding:8px 12px;font:600 14px system-ui,sans-serif;display:none}',
    '#vp2-offline.show{display:block}',
    '.vp2-skip{position:absolute;left:-9999px;top:0;background:#1b1533;color:#fff;padding:10px 14px;z-index:3002;border-radius:0 0 12px 0}',
    '.vp2-skip:focus{left:0}',
    '#vp2-quick{display:none}',
    '@media(max-width:768px){#vp2-quick{display:flex;position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:2500;gap:8px;background:rgba(27,21,51,.94);border-radius:16px;padding:8px;box-shadow:0 10px 30px rgba(0,0,0,.3)}',
    '#vp2-quick button{flex:1;min-height:48px;border:0;border-radius:12px;background:rgba(255,255,255,.12);color:#fff;font-weight:700;font-size:.92rem}',
    'body{padding-bottom:76px}.duration-btn,.widget-close,.craving-chip{min-width:44px;min-height:44px}}',
    '@media(prefers-reduced-motion:reduce){.vp2-bar i{transition:none}}',
    '@media(max-width:768px){.glass-card,.sidebar{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}',
    '.vp-mini,.vp-btn,.vp-link,.group-wish-row .ev-actions button,.mobile-menu-toggle{min-height:44px!important;min-width:44px}',
    '#sidebar-toggle{display:none!important}.sidebar-content{overscroll-behavior:contain}}',
    '@media print{#vp2-quick,#vp2-toast,#vp2-offline,.vp2-onboard{display:none!important}}'
  ].join('');
  var style = document.createElement('style'); style.id = 'voyage-polish-css'; style.textContent = css;
  document.head.appendChild(style);

  /* Toast instead of blocking alert() for planner messages (stack trace stripped) */
  var toastEl = document.createElement('div');
  toastEl.id = 'vp2-toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
  document.body.appendChild(toastEl);
  var toastTimer = 0;
  function toast(msg) {
    var clean = String(msg || '').split('\n')[0].replace(/^Error:\s*/i, '').slice(0, 220);
    toastEl.textContent = clean; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 5200);
  }
  window.alert = toast;

  /* Offline banner: trip stays saved on device */
  var off = document.createElement('div'); off.id = 'vp2-offline'; off.setAttribute('role', 'status');
  off.textContent = 'You are offline — your trip is saved on this device and will sync when you reconnect.';
  document.body.appendChild(off);
  function net() { off.classList.toggle('show', !navigator.onLine); }
  window.addEventListener('online', net); window.addEventListener('offline', net); net();

  function dest() { var e = $('#destination-search'); return e ? e.value.trim() : ''; }
  function hasItinerary() {
    var p = $('#itinerary-panel');
    return !!(p && p.style.display !== 'none' && p.textContent.replace(/\s+/g, ' ').trim().length > 120);
  }
  function hasDates() {
    return $$('input[type=date]').some(function (e) { return e.value && e.value >= new Date().toISOString().slice(0, 10); });
  }
  function wishlistCount() { try { return (JSON.parse(read('voyage.group.wishlist.v1') || '[]') || []).length; } catch (e) { return 0; } }
  function expensesSet() {
    try { var s = JSON.parse(read('voyage.expenses.v1') || '{}'); return !!(s && (s.farePP || s.vehicleTotal || (s.entries || []).length)); } catch (e) { return false; }
  }

  function readiness() {
    return [
      ['Destination', !!dest(), 'Pick where you are going'],
      ['Dates', hasDates(), 'Add trip start date'],
      ['Itinerary', hasItinerary(), 'Tap Explore Places'],
      ['Budget / expenses', expensesSet(), 'Check per-person cost in More'],
      ['Friends invited', wishlistCount() > 0, 'Share link from Friends']
    ];
  }

  function renderReady(card) {
    var rows = readiness();
    var done = rows.filter(function (r) { return r[1]; }).length;
    var pct = Math.round(done / rows.length * 100);
    var html = '<div class="glass-card-header"><div class="icon" aria-hidden="true">🧭</div><h3>Trip readiness · ' + pct + '%</h3></div>' +
      '<div class="vp2-bar" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100" aria-label="Trip readiness"><i style="width:' + pct + '%"></i></div>' +
      '<ul class="vp2-ready">' + rows.map(function (r) {
        return '<li><span>' + (r[1] ? '✅' : '⬜') + ' ' + esc(r[0]) + '</span>' + (r[1] ? '' : '<span class="style-hint">' + esc(r[2]) + '</span>') + '</li>';
      }).join('') + '</ul>' +
      (pct === 100 ? '<p class="vf-note">Ready to confirm — export from the Itinerary tab.</p>' : '<p class="vf-note">One step at a time. Nothing here needs an account.</p>');
    if (card._html !== html) { card._html = html; card.innerHTML = html; }
  }

  function emptyStates() {
    var wish = $('#group-wishlist');
    if (wish && !wish.children.length && !wish.querySelector('.vp2-empty')) {
      wish.innerHTML = '<div class="vp2-empty">No must-dos yet. Add one place or idea above, then copy the share link — friends heart what they love, you keep what wins.</div>';
    }
    var comm = $('#vp-community');
    if (comm && !comm.querySelector('.vp-highlight') && !comm.querySelector('.vp2-empty')) {
      var d = document.createElement('div'); d.className = 'vp2-empty';
      d.textContent = 'No community highlights for this destination yet. Been there? Add the first honest tip below — one line is enough.';
      comm.appendChild(d);
    }
    var itin = $('#itinerary-panel');
    var empty = $('#vp2-itin-empty');
    if (itin && !hasItinerary() && !empty) {
      empty = document.createElement('section');
      empty.id = 'vp2-itin-empty'; empty.className = 'glass-card'; empty.dataset.vfTab = 'itinerary';
      empty.innerHTML = '<div class="glass-card-header"><div class="icon" aria-hidden="true">📋</div><h3>No itinerary yet</h3></div>' +
        '<p class="vp2-empty">Pick a destination and dates in Plan, then tap <strong>Explore Places</strong>. Voyage builds a timed day plan and flags closed or too-late stops instead of guessing.</p>' +
        '<div class="vp2-row"><button type="button" class="vp2-btn" id="vp2-go-explore">Explore places</button></div>';
      itin.parentNode.insertBefore(empty, itin);
      empty.querySelector('#vp2-go-explore').addEventListener('click', function () {
        var b = $('#explore-btn'); if (b) b.click();
      });
    }
    if (empty) empty.style.display = hasItinerary() ? 'none' : '';
  }

  function init() {
    var content = $('.sidebar-content'); if (!content) return;

    /* Skip link + labelled steppers */
    var skip = document.createElement('a');
    skip.className = 'vp2-skip'; skip.href = '#destination-search'; skip.textContent = 'Skip to destination search';
    document.body.insertBefore(skip, document.body.firstChild);
    var dec = $('#days-decrease'), inc = $('#days-increase');
    if (dec) dec.setAttribute('aria-label', 'One day fewer');
    if (inc) inc.setAttribute('aria-label', 'One day more');
    $$('.vf-tabs button').forEach(function (b) {
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', b.classList.contains('active') ? 'true' : 'false');
    });
    content.addEventListener('click', function () {
      setTimeout(function () {
        $$('.vf-tabs button').forEach(function (b) { b.setAttribute('aria-selected', b.classList.contains('active') ? 'true' : 'false'); });
      }, 0);
    });

    /* First-run onboarding: only for a genuinely fresh, non-shared trip */
    var shared = /(?:^#|&)trip=/.test(location.hash || '');
    if (!read(KEY) && !shared && !dest()) {
      var card = document.createElement('section');
      card.className = 'glass-card vp2-card vp2-onboard'; card.dataset.vfTab = 'plan';
      card.setAttribute('aria-labelledby', 'vp2-onboard-title');
      card.innerHTML = '<div class="glass-card-header"><div class="icon" aria-hidden="true">👋</div><h3 id="vp2-onboard-title">Plan the whole trip, together</h3></div>' +
        '<ol class="vp2-steps">' +
        '<li><span class="vp2-num">1</span><span><strong>Where + when.</strong> Destination, days, budget — no account needed.</span></li>' +
        '<li><span class="vp2-num">2</span><span><strong>Explore.</strong> Real places, cravings and events on your dates, timed into days.</span></li>' +
        '<li><span class="vp2-num">3</span><span><strong>Share one link.</strong> Friends add must-dos, budgets split per person, then confirm + export.</span></li></ol>' +
        '<div class="vp2-row"><button type="button" class="vp2-btn" id="vp2-start">Start planning</button>' +
        '<button type="button" class="vp2-btn ghost" id="vp2-example">Try an example</button>' +
        '<button type="button" class="vp2-btn ghost" id="vp2-dismiss" aria-label="Dismiss welcome">Dismiss</button></div>';
      var bar = content.querySelector('.voyage-fixes-bar');
      if (bar && bar.nextSibling) content.insertBefore(card, bar.nextSibling); else content.prepend(card);
      function done() { store(KEY, '1'); card.remove(); }
      card.querySelector('#vp2-dismiss').addEventListener('click', done);
      card.querySelector('#vp2-start').addEventListener('click', function () {
        done(); var e = $('#destination-search'); if (e) { e.focus(); e.scrollIntoView({ block: 'center' }); }
      });
      card.querySelector('#vp2-example').addEventListener('click', function () {
        done(); var b = $('#vf-example'); if (b) b.click();
      });
    }

    /* Readiness card at top of Plan */
    var ready = document.createElement('section');
    ready.className = 'glass-card vp2-card'; ready.id = 'vp2-readiness'; ready.dataset.vfTab = 'plan';
    ready.setAttribute('aria-live', 'polite');
    var onboard = content.querySelector('.vp2-onboard');
    var anchor = onboard || content.querySelector('.voyage-fixes-bar');
    if (anchor && anchor.nextSibling) content.insertBefore(ready, anchor.nextSibling); else content.prepend(ready);
    renderReady(ready); emptyStates();

    var queued = false;
    function refresh() {
      if (queued) return; queued = true;
      requestAnimationFrame(function () { queued = false; renderReady(ready); emptyStates(); });
    }
    document.addEventListener('input', refresh);
    document.addEventListener('change', refresh);
    new MutationObserver(function (muts) {
      if (muts.every(function (m) { return ready.contains(m.target); })) return;
      refresh();
    }).observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

    /* Mobile quick bar: the three actions people actually repeat */
    var quick = document.createElement('nav');
    quick.id = 'vp2-quick'; quick.setAttribute('aria-label', 'Quick actions');
    quick.innerHTML = '<button type="button" data-q="explore">✨ Explore</button>' +
      '<button type="button" data-q="itinerary">📋 Itinerary</button>' +
      '<button type="button" data-q="share">🔗 Share</button>';
    document.body.appendChild(quick);
    quick.addEventListener('click', function (e) {
      var b = e.target.closest('[data-q]'); if (!b) return;
      if (b.dataset.q === 'explore') { var x = $('#explore-btn'); if (x) x.click(); }
      if (b.dataset.q === 'itinerary') { var t = $('.vf-tabs [data-tab="itinerary"]'); if (t) t.click(); }
      if (b.dataset.q === 'share') {
        var f = $('.vf-tabs [data-tab="friends"]'); if (f) f.click();
        setTimeout(function () { var c = $('#group-copy'); if (c) c.scrollIntoView({ block: 'center' }); }, 60);
      }
    });

    /* First-load trust: never greet a new user with a past start date
       (stale example) — roll it two weeks ahead and say so. */
    $$('input[type=date]').forEach(function (e) {
      var today = new Date().toISOString().slice(0, 10);
      if (e.value && e.value < today) {
        var d = new Date(); d.setDate(d.getDate() + 14);
        e.value = d.toISOString().slice(0, 10);
        e.dispatchEvent(new Event('change', { bubbles: true }));
        toast('Trip date was in the past — moved it two weeks ahead. Change it anytime in Plan.');
      }
    });
    /* Blank/zoomed-out map on first paint: nudge Leaflet to re-measure. */
    setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 700);

    /* Canonical trip-start date in Plan, synced to Events/Expenses/export */
    var routeCard = $('.route-card');
    if (routeCard && !$('#vp2-start')) {
      var dateRow = document.createElement('div');
      dateRow.className = 'form-group';
      dateRow.innerHTML = '<label class="form-label" for="vp2-start">Trip starts</label>' +
        '<input type="date" id="vp2-start" class="form-input" aria-label="Trip start date">';
      routeCard.appendChild(dateRow);
      var startInput = dateRow.querySelector('#vp2-start');
      var evStart = $('#events-start');
      startInput.min = new Date().toISOString().slice(0, 10);
      if (evStart && evStart.value) startInput.value = evStart.value;
      startInput.addEventListener('change', function () {
        if (evStart) { evStart.value = startInput.value; evStart.dispatchEvent(new Event('change', { bubbles: true })); }
        var meetStart = $('#meet-start');
        if (meetStart && !meetStart.value) { meetStart.value = startInput.value; meetStart.dispatchEvent(new Event('change', { bubbles: true })); }
        refresh();
      });
      if (evStart) evStart.addEventListener('change', function () { startInput.value = evStart.value; });
    }

    /* Budget honesty: it is a planning budget, not a per-place price filter */
    var budgetCard = $('#budget-input') && $('#budget-input').closest('.glass-card');
    if (budgetCard && !budgetCard.querySelector('.vp2-budget-note')) {
      var bn = document.createElement('p');
      bn.className = 'style-hint vp2-budget-note';
      bn.textContent = 'Planning budget per person — places are not hidden by price, because map data has no reliable prices. Per-person vs total is set in Expenses (More tab).';
      budgetCard.appendChild(bn);
    }
    new MutationObserver(function () {
      $$('.itinerary-empty').forEach(function (el) {
        if (/matching your budget/i.test(el.textContent)) {
          el.textContent = 'No places came back from map data here. Try a nearby city, more categories, or add a place by name in Explore.';
        }
      });
      var cost = $('#cost-panel');
      if (cost && cost.style.display !== 'none' && !cost.querySelector('.vp2-cost-note')) {
        var cn = document.createElement('p');
        cn.className = 'style-hint vp2-cost-note';
        cn.textContent = 'One-way rough ranges · train/bus/flight per person · car per vehicle · not live fares. Put the real fare you find in Compare into Expenses for a true total.';
        cost.appendChild(cn);
      }
    }).observe(content, { childList: true, subtree: true });

    /* Clear trip safety: never let autosave overwrite the cloud copy, and
       ask before expenses leak into the next trip. */
    var clearBtn = $('#clear-trip-btn');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      var alsoMoney = window.confirm('Also clear expenses and saved Compare choices for a fresh trip? Cancel keeps them.');
      setTimeout(function () {
        store('voyage.cloudTripId', undefined);
        if (alsoMoney) { store('voyage.expenses.v1', undefined); store('voyage-choices-v1', undefined); }
        toast('Trip cleared on this device. Cloud copy kept safe and detached.');
      }, 350);
    }, true);

    /* Returning user: say what was restored instead of silently resuming */
    if (dest() && !shared && !$('#vp2-restore')) {
      var rb = document.createElement('section');
      rb.id = 'vp2-restore'; rb.className = 'glass-card vp2-card'; rb.dataset.vfTab = 'plan';
      rb.innerHTML = '<p class="vf-note">Welcome back — continuing <strong>' + esc(dest()) + '</strong> from this device.</p>' +
        '<div class="vp2-row"><button type="button" class="vp2-btn" id="vp2-continue">Continue</button>' +
        '<button type="button" class="vp2-btn ghost" id="vp2-new">Start new</button></div>';
      var anchor2 = $('#vp2-readiness') || content.querySelector('.voyage-fixes-bar');
      if (anchor2 && anchor2.nextSibling) content.insertBefore(rb, anchor2.nextSibling);
      rb.querySelector('#vp2-continue').addEventListener('click', function () { rb.remove(); });
      rb.querySelector('#vp2-new').addEventListener('click', function () { var b = $('#vf-clean'); if (b) b.click(); });
    }

    /* Shared-link recipient: one clear next action */
    if (shared && !$('#vp2-shared')) {
      var sb = document.createElement('section');
      sb.id = 'vp2-shared'; sb.className = 'glass-card vp2-card'; sb.dataset.vfTab = 'plan';
      sb.innerHTML = '<div class="glass-card-header"><div class="icon" aria-hidden="true">💌</div><h3>You were invited to this trip</h3></div>' +
        '<p class="vf-note">Add your name and must-dos, heart what you love, then send the updated link back to your friend.</p>' +
        '<div class="vp2-row"><button type="button" class="vp2-btn" id="vp2-shared-go">Add my must-dos</button></div>';
      var anchor3 = content.querySelector('.voyage-fixes-bar');
      if (anchor3 && anchor3.nextSibling) content.insertBefore(sb, anchor3.nextSibling); else content.prepend(sb);
      sb.querySelector('#vp2-shared-go').addEventListener('click', function () {
        var t = $('.vf-tabs [data-tab="friends"]'); if (t) t.click();
        setTimeout(function () { var n = $('#group-name'); if (n) { n.focus(); n.scrollIntoView({ block: 'center' }); } }, 80);
      });
    }

    /* Voyage Plus tab semantics + shared/mobile first view */
    $$('.vp-tab').forEach(function (b) {
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', b.classList.contains('active') ? 'true' : 'false');
      b.addEventListener('click', function () {
        $$('.vp-tab').forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
      });
    });
    $$('.vp-pane').forEach(function (p) { p.setAttribute('role', 'tabpanel'); });
    if ((shared || !read(KEY)) && window.innerWidth <= 768) {
      var menu = $('#mobile-menu-toggle');
      var contentEl = $('.sidebar-content');
      if (menu && contentEl && getComputedStyle(contentEl).display === 'none') menu.click();
      if (shared) {
        var friendsTab = $('.vf-tabs [data-tab="friends"]');
        if (friendsTab) friendsTab.click();
      }
    }

    /* Lazy images anywhere they appear later */
    $$('img:not([loading])').forEach(function (img) { img.loading = 'lazy'; img.decoding = 'async'; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.VoyagePolish = { toast: toast, readiness: readiness };
})();
