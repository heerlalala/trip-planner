/* ==========================================================================
   Voyage — Meet-up / convergence trips (group v2, no backend/accounts)
   Everyone travels from their own city to one meeting city, each with their
   own leg + budget, then together (food/shopping/events), optionally onward
   together (e.g. Delhi -> mountains). State travels in the share link via
   group.js (payload v2, v1 links still open). All money/time figures are
   labelled estimates — never live fares or schedules.
   ========================================================================== */
(function () {
    'use strict';

    const MEET_KEY = 'voyage.meet.v1';
    const MAX_TRAVELLERS = 12;
    const TRANSPORTS = ['any', 'flight', 'train', 'bus', 'cab'];

    const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const round5 = (n) => Math.round(Number(n) * 1e5) / 1e5;
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const clampNum = (v, lo, hi, dflt) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
    };
    const isoOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;

    // ------------------------------------------------------------------
    // Pure helpers (unit-tested in tests/voyage.test.js)
    // ------------------------------------------------------------------
    function slimPlace(p) {
        if (!p || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lon))) return null;
        return { lat: round5(p.lat), lon: round5(p.lon), name: String(p.name || 'Place').trim().slice(0, 80) || 'Place' };
    }

    function sanitizeTraveller(raw) {
        raw = raw || {};
        return {
            id: String(raw.id || uid()).slice(0, 40),
            name: String(raw.name || '').trim().slice(0, 30),
            origin: slimPlace(raw.origin),
            arrivalDate: isoOk(raw.arrivalDate),
            arrivalTime: /^\d{2}:\d{2}$/.test(raw.arrivalTime || '') ? raw.arrivalTime : '',
            transport: TRANSPORTS.includes(raw.transport) ? raw.transport : 'any',
            budget: raw.budget == null || raw.budget === '' ? null : clampNum(raw.budget, 0, 10000000, null),
            notes: String(raw.notes || '').trim().slice(0, 160),
            updatedAt: Number(raw.updatedAt) || 0
        };
    }

    function sanitizeMeet(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const meeting = slimPlace(raw.meeting);
        const travellers = (Array.isArray(raw.travellers) ? raw.travellers : [])
            .map(sanitizeTraveller).filter((t) => t.name || t.origin).slice(0, MAX_TRAVELLERS);
        if (!meeting && !travellers.length && !raw.enabled) return null;
        return {
            enabled: !!raw.enabled,
            meeting,
            startISO: isoOk(raw.startISO),
            days: Math.round(clampNum(raw.days, 1, 30, 3)),
            sharedBudget: raw.sharedBudget == null || raw.sharedBudget === ''
                ? null : clampNum(raw.sharedBudget, 0, 10000000, null),
            onward: slimPlace(raw.onward),
            onwardDays: Math.round(clampNum(raw.onwardDays, 0, 30, 0)),
            travellers,
            updatedAt: Number(raw.updatedAt) || 0
        };
    }

    function haversineKm(a, b) {
        if (!a || !b) return null;
        const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLon = (b.lon - a.lon) * Math.PI / 180;
        const h = Math.sin(dLat / 2) ** 2
            + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }

    // Rough one-way estimate by mode, mirroring the app cost estimator's
    // formulas. Always labelled an estimate in the UI; not a fare/schedule.
    function estimateLeg(origin, dest, transport) {
        const straight = haversineKm(origin, dest);
        if (straight == null) return null;
        const roadKm = Math.round(straight * 1.25);
        const modes = {
            cab: { label: 'Cab / drive', cost: Math.round(roadKm * 12.5 + 350), hours: roadKm / 55 },
            train: { label: 'Train (3AC-ish)', cost: Math.round(350 + roadKm * 1.45), hours: roadKm / 55 + 1 },
            bus: { label: 'Bus (AC sleeper-ish)', cost: Math.round(300 + roadKm * 3.5), hours: roadKm / 45 + 0.5 },
            flight: straight >= 250
                ? { label: 'Flight (advance economy)', cost: Math.round(3200 + (straight - 250) * 4.5), hours: 1.2 + straight / 650 }
                : null
        };
        let mode = transport && transport !== 'any' ? transport : (straight >= 700 ? 'flight' : straight >= 250 ? 'train' : 'cab');
        if (mode === 'flight' && !modes.flight) mode = 'train';
        const chosen = modes[mode];
        return {
            mode, label: chosen.label, cost: chosen.cost, hours: chosen.hours,
            straightKm: Math.round(straight), roadKm,
            alternatives: Object.keys(modes).filter((k) => modes[k]).map((k) => ({
                mode: k, label: modes[k].label, cost: modes[k].cost, hours: modes[k].hours
            }))
        };
    }

    // Per-person totals: own travel estimate + equal share of shared budget,
    // compared with their stated personal budget (null = not stated).
    function budgetSummary(meet) {
        const m = sanitizeMeet(meet);
        if (!m) return [];
        const n = Math.max(1, m.travellers.length);
        const share = m.sharedBudget != null ? Math.round(m.sharedBudget / n) : null;
        return m.travellers.map((t) => {
            const leg = t.origin && m.meeting ? estimateLeg(t.origin, m.meeting, t.transport) : null;
            const travel = leg ? leg.cost : null;
            const total = travel == null && share == null ? null : (travel || 0) + (share || 0);
            return {
                id: t.id, name: t.name, travel, share, total,
                budget: t.budget,
                diff: total != null && t.budget != null ? t.budget - total : null,
                leg
            };
        });
    }

    // Merge an incoming meet state into local. Travellers match by stable id,
    // else by normalised name; the newer updatedAt leg wins. Returns the
    // merged state plus human-readable change bits for the banner.
    function mergeMeet(localRaw, incomingRaw) {
        const local = sanitizeMeet(localRaw);
        const incoming = sanitizeMeet(incomingRaw);
        if (!incoming) return { meet: local, changes: [] };
        if (!local) {
            return { meet: incoming, changes: incoming.travellers.map((t) => `${t.name || 'A traveller'} joined`) };
        }
        const changes = [];
        const byId = new Map(local.travellers.map((t) => [t.id, t]));
        const byName = new Map(local.travellers.filter((t) => t.name).map((t) => [norm(t.name), t]));
        const travellers = local.travellers.map((t) => ({ ...t }));
        for (const inc of incoming.travellers) {
            const found = byId.get(inc.id) || (inc.name ? byName.get(norm(inc.name)) : null);
            if (!found) {
                if (travellers.length < MAX_TRAVELLERS) {
                    travellers.push({ ...inc });
                    changes.push(`${inc.name || 'A traveller'} joined${inc.origin ? ' from ' + inc.origin.name : ''}`);
                }
            } else if ((inc.updatedAt || 0) > (found.updatedAt || 0)) {
                const idx = travellers.findIndex((t) => t.id === found.id);
                travellers[idx] = { ...inc, id: found.id };
                changes.push(`${inc.name || found.name} updated their leg/budget`);
            }
        }
        const newer = (incoming.updatedAt || 0) > (local.updatedAt || 0);
        const meet = {
            enabled: local.enabled || incoming.enabled,
            meeting: newer && incoming.meeting ? incoming.meeting : (local.meeting || incoming.meeting),
            startISO: newer && incoming.startISO ? incoming.startISO : (local.startISO || incoming.startISO),
            days: newer ? incoming.days : local.days,
            sharedBudget: newer && incoming.sharedBudget != null ? incoming.sharedBudget
                : (local.sharedBudget != null ? local.sharedBudget : incoming.sharedBudget),
            onward: newer && incoming.onward ? incoming.onward : (local.onward || incoming.onward),
            onwardDays: newer ? incoming.onwardDays : local.onwardDays,
            travellers,
            updatedAt: Math.max(local.updatedAt || 0, incoming.updatedAt || 0)
        };
        if (newer && incoming.meeting && local.meeting
            && norm(incoming.meeting.name) !== norm(local.meeting.name)) {
            changes.push(`meeting city is now ${incoming.meeting.name}`);
        }
        return { meet: sanitizeMeet(meet), changes };
    }

    function sameMeeting(a, b) {
        const ma = a && sanitizeMeet(a) && sanitizeMeet(a).meeting;
        const mb = b && sanitizeMeet(b) && sanitizeMeet(b).meeting;
        return !!(ma && mb && Math.abs(ma.lat - mb.lat) < 0.05 && Math.abs(ma.lon - mb.lon) < 0.05);
    }

    const pure = {
        sanitizeMeet, sanitizeTraveller, slimPlace, haversineKm, estimateLeg,
        budgetSummary, mergeMeet, sameMeeting, MAX_TRAVELLERS
    };
    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined' && module.exports) module.exports = pure;
        return;
    }

    // ------------------------------------------------------------------
    // Browser UI
    // ------------------------------------------------------------------
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const inr = (v) => v == null ? '—' : '₹' + Math.round(v).toLocaleString('en-IN');
    const fmtHours = (h) => {
        if (h == null) return '';
        const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
        return hh ? `${hh}h${mm ? ' ' + mm + 'm' : ''}` : `${mm}m`;
    };

    let meet = null;
    try { meet = sanitizeMeet(JSON.parse(localStorage.getItem(MEET_KEY))); } catch (e) { meet = null; }
    const legRoutes = new Map(); // travellerId|onward -> {km, hours, real}
    let spotResults = [];
    let spotKind = '';

    function ensureMeet() {
        if (!meet) {
            meet = sanitizeMeet({ enabled: true, days: 3, travellers: [], updatedAt: Date.now() });
        }
        return meet;
    }
    function persist(touch) {
        if (touch && meet) meet.updatedAt = Date.now();
        try {
            if (meet) localStorage.setItem(MEET_KEY, JSON.stringify(meet));
            else localStorage.removeItem(MEET_KEY);
        } catch (e) { /* ignore */ }
    }
    function status(msg) { const el = $('meet-status'); if (el) el.textContent = msg || ''; }

    async function geocodeCity(term) {
        const q = String(term || '').trim();
        if (q.length < 2) return [];
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}`
            + '&limit=8&addressdetails=1';
        const res = await fetch(url);
        const data = await res.json();
        if (!Array.isArray(data)) return [];
        const rank = { city: 0, town: 1, village: 2, suburb: 3, county: 4, state_district: 5, state: 6, administrative: 7 };
        const seen = new Set();
        return data.map((r) => ({
            lat: Number(r.lat), lon: Number(r.lon),
            name: String(r.display_name || '').split(',')[0].trim(),
            addr: String(r.display_name || ''),
            type: r.addresstype || r.type || '',
            importance: Number(r.importance) || 0
        })).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon))
            .sort((a, b) => ((rank[a.type] ?? 8) - (rank[b.type] ?? 8)) || (b.importance - a.importance))
            .filter((p) => {
                const key = `${norm(p.name)}|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}`;
                if (seen.has(key)) return false;
                seen.add(key); return true;
            }).slice(0, 5);
    }

    async function osrmLeg(from, to) {
        const key = `${from.lat.toFixed(3)},${from.lon.toFixed(3)}>${to.lat.toFixed(3)},${to.lon.toFixed(3)}`;
        if (legRoutes.has(key)) return legRoutes.get(key);
        let out = null;
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 6000);
            const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`, { signal: ctrl.signal });
            clearTimeout(timer);
            const data = await res.json();
            const route = data && data.routes && data.routes[0];
            if (route) out = { km: Math.round(route.distance / 1000), hours: route.duration / 3600, real: true };
        } catch (e) { /* estimate fallback below */ }
        if (!out) {
            const straight = haversineKm(from, to);
            out = { km: Math.round(straight * 1.25), hours: straight * 1.25 / 55, real: false };
        }
        legRoutes.set(key, out);
        return out;
    }

    function travellerCard(t, summary) {
        const leg = summary && summary.leg;
        const budgetLine = summary && summary.total != null
            ? `<div class="ev-sub">Travel est. ${inr(summary.travel)} + shared share ${inr(summary.share)} = <strong>${inr(summary.total)}</strong>`
                + (summary.budget != null
                    ? (summary.diff >= 0
                        ? ` · ✅ ${inr(summary.diff)} under their ${inr(summary.budget)} budget`
                        : ` · ⚠️ ${inr(-summary.diff)} over their ${inr(summary.budget)} budget`)
                    : ' · no personal budget set')
                + ' <em>(estimates, not fares)</em></div>'
            : '<div class="ev-sub">Add an origin + meeting city for a travel estimate.</div>';
        return `<div class="meet-traveller" data-traveller="${esc(t.id)}">
          <div class="meet-row">
            <input type="text" data-meet-field="name" value="${esc(t.name)}" maxlength="30" placeholder="Name" aria-label="Traveller name">
            <button type="button" class="craving-link" data-meet-remove="${esc(t.id)}" aria-label="Remove traveller">✕</button>
          </div>
          <div class="meet-row">
            <input type="text" data-meet-origin-input value="${esc(t.origin ? t.origin.name : '')}" maxlength="60"
              placeholder="Coming from: Mumbai" aria-label="Origin city">
            <button type="button" class="craving-go" data-meet-origin-search="${esc(t.id)}">Search</button>
          </div>
          <div class="events-results" data-meet-origin-results="${esc(t.id)}"></div>
          <div class="meet-grid">
            <label>Arrives <input type="date" data-meet-field="arrivalDate" value="${esc(t.arrivalDate || '')}"></label>
            <label>Time <input type="time" data-meet-field="arrivalTime" value="${esc(t.arrivalTime || '')}"></label>
            <label>Transport <select data-meet-field="transport">
              ${TRANSPORTS.map((m) => `<option value="${m}"${t.transport === m ? ' selected' : ''}>${m === 'any' ? 'Any / cheapest sensible' : m[0].toUpperCase() + m.slice(1)}</option>`).join('')}
            </select></label>
            <label>My budget ₹ <input type="number" data-meet-field="budget" min="0" step="500"
              value="${t.budget == null ? '' : esc(t.budget)}" placeholder="e.g. 20000"></label>
          </div>
          <input type="text" data-meet-field="notes" value="${esc(t.notes)}" maxlength="160"
            placeholder="Notes (optional): lands late, vegetarian, wants shopping…" aria-label="Traveller notes">
          ${leg ? `<div class="ev-sub">🧭 ${esc(t.origin.name)} → ${esc(meet.meeting.name)} · about ${leg.roadKm.toLocaleString('en-IN')} km by road (est.) · ${esc(leg.label)} about ${fmtHours(leg.hours)} · ${inr(leg.cost)} est.</div>` : ''}
          ${budgetLine}
        </div>`;
    }

    function render() {
        const card = $('meet-card');
        if (!card) return;
        const body = $('meet-body');
        const toggle = $('meet-enabled');
        const on = !!(meet && meet.enabled);
        if (toggle) toggle.checked = on;
        if (body) body.style.display = on ? '' : 'none';
        if (!on) return;
        ensureMeet();
        const setVal = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v == null ? '' : v; };
        setVal('meet-city-input', meet.meeting ? meet.meeting.name : '');
        setVal('meet-start', meet.startISO || '');
        setVal('meet-days', meet.days);
        setVal('meet-shared-budget', meet.sharedBudget);
        setVal('meet-onward-input', meet.onward ? meet.onward.name : '');
        setVal('meet-onward-days', meet.onwardDays || '');

        const summaries = budgetSummary(meet);
        const list = $('meet-travellers');
        if (list) {
            list.innerHTML = meet.travellers.length
                ? meet.travellers.map((t, i) => travellerCard(t, summaries[i])).join('')
                : '<div class="craving-msg">No travellers yet. Add yourself, then share the link — friends add their own city and budget.</div>';
        }
        renderPhases(summaries);
    }

    function renderPhases(summaries) {
        const box = $('meet-phases');
        if (!box || !meet) return;
        const m = meet;
        const city = m.meeting ? m.meeting.name : 'the meeting city';
        const arrive = m.travellers.length ? m.travellers.map((t, i) => {
            const s = summaries[i];
            const route = t.origin && m.meeting ? legRoutes.get(
                `${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${m.meeting.lat.toFixed(3)},${m.meeting.lon.toFixed(3)}`) : null;
            return `<div class="ev-row"><div class="ev-main">
              <div class="ev-name">🧍 ${esc(t.name || 'Traveller')}${t.origin ? ` · ${esc(t.origin.name)} → ${esc(city)}` : ' · origin not set'}</div>
              <div class="ev-sub">${t.arrivalDate ? `Arrives ${esc(t.arrivalDate)}${t.arrivalTime ? ' ' + esc(t.arrivalTime) : ''} · ` : ''}`
                + `${route ? `${route.km.toLocaleString('en-IN')} km · about ${fmtHours(route.hours)} driving${route.real ? '' : ' (estimate)'}` : (s && s.leg ? `about ${s.leg.roadKm.toLocaleString('en-IN')} km by road (estimate)` : '')}`
                + `${s && s.travel != null ? ` · travel ${inr(s.travel)} est.` : ''}</div></div></div>`;
        }).join('') : '<div class="craving-msg">Add travellers above — each leg shows here.</div>';

        const share = m.sharedBudget != null && m.travellers.length
            ? `${inr(m.sharedBudget)} shared budget · ${inr(Math.round(m.sharedBudget / m.travellers.length))} per person`
            : 'No shared budget set yet — add one above so everyone sees their share.';
        const onward = m.onward
            ? `<div class="ev-sub">Then together: ${esc(city)} → ${esc(m.onward.name)}${m.onwardDays ? ` · ${m.onwardDays} day${m.onwardDays > 1 ? 's' : ''} there` : ''} after ${m.days} day${m.days > 1 ? 's' : ''} in ${esc(city)}. <span data-meet-onward-route>Route estimate loading…</span></div>`
            : '<div class="ev-sub">Optional: add an onward place above (e.g. Manali for the mountains) to extend the trip together.</div>';

        box.innerHTML = `
          <div class="events-block"><div class="events-block-title">1 · Arrive separately</div>${arrive}</div>
          <div class="events-block"><div class="events-block-title">2 · Together in ${esc(city)}${m.startISO ? ` · from ${esc(m.startISO)}` : ''} · ${m.days} day${m.days > 1 ? 's' : ''}</div>
            <div class="ev-sub">${esc(share)} Estimates only — check real fares/tickets before booking.</div>
            <div class="meet-row">
              <button type="button" class="craving-go" data-meet-spots="food">🍽️ Top food spots</button>
              <button type="button" class="craving-go" data-meet-spots="shopping">🛍️ Top shopping spots</button>
            </div>
            <div class="ev-sub">Real places from map data near the centre, nearest first — no ratings are shown, so check reviews before you go.</div>
            <div class="events-results" id="meet-spots"></div>
            <div class="ev-sub">🎫 Events for these dates are in “Happening on your dates” below — it follows the meeting city + shared dates in meet-up mode.</div>
          </div>
          <div class="events-block"><div class="events-block-title">3 · Onward together</div>${onward}</div>`;

        // Fill real road routes in the background, then re-render once.
        let pending = false;
        const jobs = [];
        if (m.meeting) {
            for (const t of m.travellers) {
                if (!t.origin) continue;
                const key = `${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${m.meeting.lat.toFixed(3)},${m.meeting.lon.toFixed(3)}`;
                if (!legRoutes.has(key)) { pending = true; jobs.push(osrmLeg(t.origin, m.meeting)); }
            }
            if (m.onward) {
                jobs.push(osrmLeg(m.meeting, m.onward).then((r) => {
                    const el = box.querySelector('[data-meet-onward-route]');
                    if (el) el.textContent = `${r.km.toLocaleString('en-IN')} km · about ${fmtHours(r.hours)} driving${r.real ? '' : ' (estimate)'}.`;
                }));
            }
        }
        if (pending) Promise.all(jobs).then(() => renderPhases(budgetSummary(meet))).catch(() => {});
    }

    async function searchSpots(kind) {
        const box = $('meet-spots');
        if (!meet || !meet.meeting) { status('Pick the meeting city first.'); return; }
        spotKind = kind;
        const terms = kind === 'food' ? ['restaurant', 'cafe'] : ['shopping mall', 'market'];
        if (box) box.innerHTML = `<div class="craving-msg"><span class="spinner"></span> Finding real ${kind} spots near ${esc(meet.meeting.name)}…</div>`;
        const c = meet.meeting, d = 0.18;
        const viewbox = `${c.lon - d},${c.lat + d},${c.lon + d},${c.lat - d}`;
        const found = [];
        for (const term of terms) {
            try {
                const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(term)}`
                    + `&limit=15&viewbox=${viewbox}&bounded=1`);
                const data = await res.json();
                if (Array.isArray(data)) {
                    for (const it of data) {
                        const name = it.name || String(it.display_name || '').split(',')[0].trim();
                        const lat = Number(it.lat), lon = Number(it.lon);
                        if (name && Number.isFinite(lat) && Number.isFinite(lon)) {
                            found.push({ name, lat, lon, addr: String(it.display_name || ''), dist: haversineKm(c, { lat, lon }) });
                        }
                    }
                }
            } catch (e) { /* try next term */ }
        }
        const seen = new Set();
        spotResults = found.sort((a, b) => a.dist - b.dist).filter((p) => {
            const key = `${norm(p.name)}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
            if (seen.has(key)) return false;
            seen.add(key); return true;
        }).slice(0, 8);
        if (!box) return;
        box.innerHTML = spotResults.length ? spotResults.map((p, i) =>
            `<div class="ev-row"><div class="ev-main"><div class="ev-name">${kind === 'food' ? '🍽️' : '🛍️'} ${esc(p.name)}</div>
             <div class="ev-sub">${p.dist < 1 ? Math.round(p.dist * 1000) + ' m' : p.dist.toFixed(1) + ' km'} from centre</div></div>
             <div class="ev-actions"><button type="button" data-meet-spot-wish="${i}">➕ Wishlist</button>
             <button type="button" data-meet-spot-add="${i}">➕ Itinerary</button></div></div>`).join('')
            : '<div class="craving-msg">No spots found in the map data nearby right now. Try the group wishlist search instead.</div>';
    }

    function citySearchUI(inputId, resultsId, onPick) {
        const input = $(inputId), box = $(resultsId);
        if (!input || !box) return;
        box.innerHTML = '<div class="craving-msg"><span class="spinner"></span> Searching…</div>';
        geocodeCity(input.value).then((results) => {
            box.innerHTML = results.length ? results.map((p, i) =>
                `<div class="ev-row"><div class="ev-main"><div class="ev-name">${esc(p.name)}</div>
                 <div class="ev-sub">${esc(p.addr.split(',').slice(1, 4).join(',').trim())}</div></div>
                 <div class="ev-actions"><button type="button" data-meet-pick="${i}">Use</button></div></div>`).join('')
                : '<div class="craving-msg">No city found. Try the full name.</div>';
            box.querySelectorAll('[data-meet-pick]').forEach((btn) => {
                btn.addEventListener('click', () => { onPick(results[Number(btn.dataset.meetPick)]); box.innerHTML = ''; });
            });
        }).catch(() => { box.innerHTML = '<div class="craving-msg">Search is busy right now. Try again.</div>'; });
    }

    function syncEventsContext() {
        if (window.VoyagePlanner && window.VoyagePlanner.refreshEventsCard) {
            window.VoyagePlanner.refreshEventsCard();
        }
    }

    function init() {
        const card = $('meet-card');
        if (!card) return;
        $('meet-enabled').addEventListener('change', (e) => {
            ensureMeet();
            meet.enabled = e.target.checked;
            persist(true); render(); syncEventsContext();
            status(meet.enabled
                ? 'Meet-up mode on. Pick the meeting city, add travellers, then copy the share link in “Plan with friends”.'
                : 'Meet-up mode off. Your meet-up details are kept for later.');
        });
        $('meet-city-search').addEventListener('click', () =>
            citySearchUI('meet-city-input', 'meet-city-results', (p) => {
                ensureMeet(); meet.meeting = slimPlace(p); persist(true); render(); syncEventsContext();
                status(`Meeting city: ${p.name}. Events below now follow ${p.name} + your shared dates.`);
            }));
        $('meet-onward-search').addEventListener('click', () =>
            citySearchUI('meet-onward-input', 'meet-onward-results', (p) => {
                ensureMeet(); meet.onward = slimPlace(p);
                if (!meet.onwardDays) meet.onwardDays = 2;
                persist(true); render();
            }));
        const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => { ensureMeet(); fn(el); persist(true); render(); syncEventsContext(); }); };
        bind('meet-start', (el) => { meet.startISO = isoOk(el.value); });
        bind('meet-days', (el) => { meet.days = Math.round(clampNum(el.value, 1, 30, 3)); });
        bind('meet-shared-budget', (el) => { meet.sharedBudget = el.value === '' ? null : clampNum(el.value, 0, 10000000, null); });
        bind('meet-onward-days', (el) => { meet.onwardDays = Math.round(clampNum(el.value, 0, 30, 0)); });

        $('meet-add-me').addEventListener('click', () => {
            ensureMeet();
            const groupName = ($('group-name') || {}).value || '';
            const name = groupName.trim().slice(0, 30);
            if (!name) { status('Add your name in “Plan with friends” first, then tap Add me.'); return; }
            if (meet.travellers.some((t) => norm(t.name) === norm(name))) {
                status(`${name} is already in the traveller list — edit your leg there.`);
                return;
            }
            meet.travellers.push(sanitizeTraveller({ name, updatedAt: Date.now() }));
            persist(true); render();
            status(`Added ${name}. Now search your origin city and set your budget.`);
        });
        $('meet-add-traveller').addEventListener('click', () => {
            ensureMeet();
            if (meet.travellers.length >= MAX_TRAVELLERS) { status(`Up to ${MAX_TRAVELLERS} travellers in one link.`); return; }
            meet.travellers.push(sanitizeTraveller({ updatedAt: Date.now() }));
            persist(true); render();
        });
        $('meet-example').addEventListener('click', () => {
            // Heer's example, prefilled with real city coordinates (Delhi meeting).
            meet = sanitizeMeet({
                enabled: true,
                meeting: { name: 'Delhi', lat: 28.6139, lon: 77.2090 },
                startISO: meet && meet.startISO, days: 3, sharedBudget: 30000,
                onward: { name: 'Manali', lat: 32.2396, lon: 77.1887 }, onwardDays: 3,
                travellers: [
                    { name: 'Heer', origin: { name: 'Mumbai', lat: 19.0760, lon: 72.8777 }, transport: 'flight', budget: 25000, updatedAt: Date.now() },
                    { name: 'Friend (Bengaluru)', origin: { name: 'Bengaluru', lat: 12.9716, lon: 77.5946 }, transport: 'flight', budget: 20000, updatedAt: Date.now() },
                    { name: 'Friend (Hyderabad)', origin: { name: 'Hyderabad', lat: 17.3850, lon: 78.4867 }, transport: 'any', budget: 18000, updatedAt: Date.now() }
                ],
                updatedAt: Date.now()
            });
            persist(true); render(); syncEventsContext();
            status('Example loaded: Mumbai + Bengaluru + Hyderabad → meet in Delhi → Manali together. Edit names, budgets and dates, then copy the share link.');
        });

        card.addEventListener('change', (e) => {
            const wrap = e.target.closest('[data-traveller]');
            const field = e.target.dataset && e.target.dataset.meetField;
            if (!wrap || !field || !meet) return;
            const t = meet.travellers.find((x) => x.id === wrap.dataset.traveller);
            if (!t) return;
            if (field === 'budget') t.budget = e.target.value === '' ? null : clampNum(e.target.value, 0, 10000000, null);
            else if (field === 'name') t.name = e.target.value.trim().slice(0, 30);
            else if (field === 'arrivalDate') t.arrivalDate = isoOk(e.target.value);
            else t[field] = e.target.value;
            t.updatedAt = Date.now();
            persist(true); render();
        });
        card.addEventListener('click', (e) => {
            const remove = e.target.closest('[data-meet-remove]');
            if (remove && meet) {
                meet.travellers = meet.travellers.filter((t) => t.id !== remove.dataset.meetRemove);
                persist(true); render(); return;
            }
            const originSearch = e.target.closest('[data-meet-origin-search]');
            if (originSearch && meet) {
                const wrap = originSearch.closest('[data-traveller]');
                const input = wrap.querySelector('[data-meet-origin-input]');
                const box = wrap.querySelector('[data-meet-origin-results]');
                const travellerId = originSearch.dataset.meetOriginSearch;
                box.innerHTML = '<div class="craving-msg"><span class="spinner"></span> Searching…</div>';
                geocodeCity(input.value).then((results) => {
                    box.innerHTML = results.length ? results.map((p, i) =>
                        `<div class="ev-row"><div class="ev-main"><div class="ev-name">${esc(p.name)}</div>
                         <div class="ev-sub">${esc(p.addr.split(',').slice(1, 4).join(',').trim())}</div></div>
                         <div class="ev-actions"><button type="button" data-meet-origin-pick="${i}">Use</button></div></div>`).join('')
                        : '<div class="craving-msg">No city found. Try the full name.</div>';
                    box.querySelectorAll('[data-meet-origin-pick]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const t = meet.travellers.find((x) => x.id === travellerId);
                            if (t) { t.origin = slimPlace(results[Number(btn.dataset.meetOriginPick)]); t.updatedAt = Date.now(); }
                            persist(true); render();
                        });
                    });
                }).catch(() => { box.innerHTML = '<div class="craving-msg">Search is busy right now.</div>'; });
                return;
            }
            const spots = e.target.closest('[data-meet-spots]');
            if (spots) { searchSpots(spots.dataset.meetSpots); return; }
            const wish = e.target.closest('[data-meet-spot-wish]');
            if (wish) {
                const p = spotResults[Number(wish.dataset.meetSpotWish)];
                const name = window.VoyageGroup && window.VoyageGroup.getName ? window.VoyageGroup.getName() : '';
                if (!name) { status('Add your name in “Plan with friends” first.'); return; }
                if (p && window.VoyageGroup && window.VoyageGroup.addWishItem) {
                    window.VoyageGroup.addWishItem({
                        title: p.name, lat: p.lat, lon: p.lon, addr: p.addr,
                        priority: 'must', by: name, votes: [name], at: Date.now()
                    });
                    status(`Added “${p.name}” to the group wishlist.`);
                }
                return;
            }
            const add = e.target.closest('[data-meet-spot-add]');
            if (add) {
                const p = spotResults[Number(add.dataset.meetSpotAdd)];
                if (p && window.VoyagePlanner && window.VoyagePlanner.openAddDialog) {
                    window.VoyagePlanner.openAddDialog({
                        kind: 'place', title: p.name, lat: p.lat, lon: p.lon,
                        venueName: p.name, time: spotKind === 'food' ? '13:00' : '16:00', dwell: 90
                    });
                }
            }
        });

        render();
    }

    window.VoyageMeet = Object.assign({}, pure, {
        getState: () => (meet ? sanitizeMeet(meet) : null),
        setState: (state) => { meet = sanitizeMeet(state); persist(false); render(); syncEventsContext(); },
        clear: () => { meet = null; persist(false); render(); syncEventsContext(); },
        mergeIncoming: (incoming) => {
            const result = mergeMeet(meet, incoming);
            meet = result.meet;
            persist(false); render(); syncEventsContext();
            return result.changes;
        },
        // Events/Explore context: meeting city + shared dates in meet-up mode.
        context: () => (meet && meet.enabled && meet.meeting)
            ? { lat: meet.meeting.lat, lon: meet.meeting.lon, name: meet.meeting.name,
                startISO: meet.startISO, days: meet.days }
            : null,
        render
    });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
