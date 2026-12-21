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
    const todayISO = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    // A traveller only counts (split, phases, share payload) once they have
    // both a name and an origin. Draft cards stay editable locally.
    const isCompleteTraveller = (t) => !!(t && String(t.name || '').trim() && t.origin
        && Number.isFinite(Number(t.origin.lat)) && Number.isFinite(Number(t.origin.lon)));
    const stamp = (prev) => Math.max(Date.now(), (Number(prev) || 0) + 1);
    // Budget fields are authoritative as typed: digits only, so "22,000",
    // "₹22000" and 22000 all mean exactly 22000 — never an append/concat
    // of the old value, never a summary/total. Empty means not stated.
    function parseBudgetInput(v) {
        if (v == null || v === '') return null;
        if (typeof v === 'number') return Number.isFinite(v) ? clampNum(Math.round(v), 0, 10000000, null) : null;
        const digits = String(v).replace(/[^0-9]/g, '');
        if (!digits) return null;
        return clampNum(parseInt(digits, 10), 0, 10000000, null);
    }
    // One traveller field edit (typed in the card or flushed from DOM):
    // replaces the field, stamps monotonically, keeps the stable id.
    function applyTravellerEdit(t, field, value, now) {
        if (!t) return t;
        const before = JSON.stringify([t.name, t.budget, t.transport, t.arrivalDate, t.arrivalTime, t.notes]);
        if (field === 'budget') t.budget = parseBudgetInput(value);
        else if (field === 'name') t.name = String(value || '').trim().slice(0, 30);
        else if (field === 'arrivalDate') t.arrivalDate = isoOk(value);
        else if (field === 'transport') t.transport = TRANSPORTS.includes(value) ? value : 'any';
        else if (field === 'arrivalTime') t.arrivalTime = /^\d{2}:\d{2}$/.test(value || '') ? value : '';
        else if (field === 'notes') t.notes = String(value || '').trim().slice(0, 160);
        else return t;
        if (JSON.stringify([t.name, t.budget, t.transport, t.arrivalDate, t.arrivalTime, t.notes]) !== before) {
            t.updatedAt = Math.max(Number(now) || Date.now(), (Number(t.updatedAt) || 0) + 1);
            if (isCompleteTraveller(t)) t.draft = false;
        }
        return t;
    }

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
            budget: parseBudgetInput(raw.budget),
            notes: String(raw.notes || '').trim().slice(0, 160),
            draft: !!raw.draft,
            updatedAt: Number(raw.updatedAt) || 0
        };
    }

    function sanitizeMeet(raw, opts) {
        if (!raw || typeof raw !== 'object') return null;
        const keepIncomplete = !!(opts && opts.keepIncomplete);
        const meeting = slimPlace(raw.meeting);
        const travellers = (Array.isArray(raw.travellers) ? raw.travellers : [])
            .map(sanitizeTraveller)
            .filter((t) => isCompleteTraveller(t)
                || (keepIncomplete && (t.draft || t.name || t.origin)))
            .slice(0, MAX_TRAVELLERS);
        if (!meeting && !travellers.length && !raw.enabled) return null;
        return {
            enabled: !!raw.enabled,
            meeting,
            startISO: isoOk(raw.startISO),
            days: Math.round(clampNum(raw.days, 1, 30, 3)),
            sharedBudget: parseBudgetInput(raw.sharedBudget),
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
    function estimateLeg(origin, dest, transport, roadKmOverride) {
        const straight = haversineKm(origin, dest);
        if (straight == null) return null;
        const roadKm = Number.isFinite(Number(roadKmOverride)) && Number(roadKmOverride) > 0
            ? Math.round(Number(roadKmOverride)) : Math.round(straight * 1.25);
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
            roadReal: Number.isFinite(Number(roadKmOverride)) && Number(roadKmOverride) > 0,
            drivingHours: roadKm / 55,
            alternatives: Object.keys(modes).filter((k) => modes[k]).map((k) => ({
                mode: k, label: modes[k].label, cost: modes[k].cost, hours: modes[k].hours
            }))
        };
    }

    // Per-person totals: own travel estimate + equal share of shared budget,
    // compared with their stated personal budget (null = not stated).
    function budgetSummary(meet, routesById) {
        const m = sanitizeMeet(meet, { keepIncomplete: true });
        if (!m) return [];
        const complete = m.travellers.filter(isCompleteTraveller);
        const n = complete.length;
        const share = m.sharedBudget != null && n ? Math.round(m.sharedBudget / n) : null;
        return m.travellers.map((t) => {
            const done = isCompleteTraveller(t);
            const route = routesById && (routesById[t.id] || (routesById.get && routesById.get(t.id)));
            const leg = done && m.meeting
                ? estimateLeg(t.origin, m.meeting, t.transport, route && route.km) : null;
            if (leg && route) leg.drivingHours = route.hours;
            const travel = leg ? leg.cost : null;
            const total = !done || (travel == null && share == null) ? null : (travel || 0) + (share || 0);
            return {
                id: t.id, name: t.name, complete: done,
                travel, share: done ? share : null, total,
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
const local = sanitizeMeet(localRaw, { keepIncomplete: true });
        const incoming = sanitizeMeet(incomingRaw);
        if (!incoming) return { meet: local, changes: [] };
        if (!local) {
            return { meet: incoming, changes: incoming.travellers.map((t) => `${t.name || 'A traveller'} joined`) };
        }
        const changes = [];
        const byId = new Map(local.travellers.map((t) => [t.id, t]));
        const byName = new Map(local.travellers.filter((t) => t.name).map((t) => [norm(t.name), t]));
        // Renamed traveller with a regenerated id (e.g. Heer -> Asha after
        // reloading the example) still matches by unique origin city.
        const originKey = (t) => t && t.origin
            ? `${Number(t.origin.lat).toFixed(2)}|${Number(t.origin.lon).toFixed(2)}` : '';
        const originCounts = new Map();
        local.travellers.forEach((t) => { const k = originKey(t); if (k) originCounts.set(k, (originCounts.get(k) || 0) + 1); });
        const byOrigin = new Map(local.travellers
            .filter((t) => originKey(t) && originCounts.get(originKey(t)) === 1)
            .map((t) => [originKey(t), t]));
        const travellers = local.travellers.map((t) => ({ ...t }));
        for (const inc of incoming.travellers) {
            const found = byId.get(inc.id) || (inc.name ? byName.get(norm(inc.name)) : null)
                || (originKey(inc) ? byOrigin.get(originKey(inc)) : null);
            if (!found) {
                if (travellers.length < MAX_TRAVELLERS) {
                    travellers.push({ ...inc });
                    changes.push(`${inc.name || 'A traveller'} joined${inc.origin ? ' from ' + inc.origin.name : ''}`);
                }
            } else if ((inc.updatedAt || 0) > (found.updatedAt || 0)) {
                const idx = travellers.findIndex((t) => t.id === found.id);
                travellers[idx] = { ...inc, id: found.id };
                const inr = (v) => v == null ? 'no budget' : '₹' + Math.round(v).toLocaleString('en-IN');
                if (found.budget !== inc.budget) {
                    changes.push(`${inc.name || found.name} updated their budget ${inr(found.budget)} → ${inr(inc.budget)}`);
                } else if (found.name !== inc.name && inc.name) {
                    changes.push(`${found.name || 'A traveller'} is now ${inc.name}`);
                } else {
                    changes.push(`${inc.name || found.name} updated their leg/budget`);
                }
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
return { meet: sanitizeMeet(meet, { keepIncomplete: true }), changes };
    }

    function sameMeeting(a, b) {
        const ma = a && sanitizeMeet(a) && sanitizeMeet(a).meeting;
        const mb = b && sanitizeMeet(b) && sanitizeMeet(b).meeting;
        return !!(ma && mb && Math.abs(ma.lat - mb.lat) < 0.05 && Math.abs(ma.lon - mb.lon) < 0.05);
    }


    // Food/shopping quality: real retail/food venues only. Generic names
    // ("Market", "the shopping mall") and non-retail hits (an IT office
    // returned for "shopping mall") are dropped; no popularity is claimed.
    const GENERIC_SPOT = /^(the )?(shopping )?(mall|market|marketplace|shopping cent(er|re)|store|shop|restaurant|cafe|café|souvenir shop|department store)$/i;
    const ODD_SPOT = /\b(exit|entrance|parking|toilet|ticket (counter|office)|bus stop|metro station)\b/i;
    function isQualitySpot(kind, p) {
        if (!p || !String(p.name || '').trim()) return false;
        if (GENERIC_SPOT.test(String(p.name).trim())) return false;
        if (ODD_SPOT.test(String(p.name).trim())) return false;
        const cat = p.category || p.class || '';
        const type = p.type || '';
        const tags = p.tags || {};
        if (kind === 'food') {
            return (cat === 'amenity' && /^(restaurant|cafe|fast_food|food_court)$/.test(type))
                || /^(restaurant|cafe|fast_food|food_court)$/.test(tags.amenity || '');
        }
        return (cat === 'shop' && /^(mall|department_store|clothes|gift|souvenir|jewelry|shoes|bag|boutique|general|variety_store)$/.test(type))
            || (cat === 'amenity' && type === 'marketplace')
            || /^(mall|department_store|clothes|gift|souvenir|jewelry|shoes|bag|boutique|general|variety_store)$/.test(tags.shop || '')
            || tags.amenity === 'marketplace';
    }
    function rankSpots(kind, list, centre) {
        const seen = new Set();
        return (list || []).filter((p) => isQualitySpot(kind, p)
            && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)))
            .map((p) => {
                const dist = Number.isFinite(p.dist) ? p.dist : haversineKm(centre, p);
                return { ...p, dist };
            })
            .filter((p) => {
                const key = `${norm(p.name)}|${Number(p.lat).toFixed(3)}|${Number(p.lon).toFixed(3)}`;
                if (seen.has(key)) return false;
                seen.add(key); return true;
            })
            .sort((a, b) => a.dist - b.dist || String(a.name).localeCompare(String(b.name)))
            .slice(0, 8);
    }


    // Exact Web-Mercator fit for the meet-up pins, accounting for the
    // marker icons themselves (34px pins + border/shadow), not just
    // pin centres: at zoom 6.0/14px padding Bengaluru and Manali
    // centres were inside but their icons clipped top/bottom. Fit
    // with 20px horizontal / 44px vertical padding, snap to the
    // nearest 0.1 (the map zoomSnap), then step down 0.1 if the full
    // marker bbox would still leave the viewport. Desktop example:
    // exact ~5.866 -> zoom 5.9, ~35.8deg span, full markers inside
    // (integer fitBounds zoom 5 was Arabia-to-China, ~67deg).
    // Pure + unit-tested.
    function meetFitView(pts, size, opts) {
        const clean = (pts || []).map((p) => Array.isArray(p)
            ? { lat: Number(p[0]), lon: Number(p[1]) }
            : { lat: Number(p && p.lat), lon: Number(p && (p.lon != null ? p.lon : p.lng)) })
            .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)
                && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180);
        if (!clean.length || !size || !(size.x > 0) || !(size.y > 0)) return null;
        const padX = opts && Number.isFinite(opts.paddingX) ? opts.paddingX
            : opts && Number.isFinite(opts.padding) ? opts.padding : 20;
        const padY = opts && Number.isFinite(opts.paddingY) ? opts.paddingY
            : opts && Number.isFinite(opts.padding) ? opts.padding : 44;
        const markerHalf = opts && Number.isFinite(opts.markerHalf) ? opts.markerHalf : 22;
        const maxZoom = opts && Number.isFinite(opts.maxZoom) ? opts.maxZoom : 8;
        const proj = (p) => {
            const r = p.lat * Math.PI / 180;
            return {
                x: (p.lon + 180) / 360,
                y: (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2
            };
        };
        const xy = clean.map(proj);
        const minX = Math.min(...xy.map((q) => q.x)), maxX = Math.max(...xy.map((q) => q.x));
        const minY = Math.min(...xy.map((q) => q.y)), maxY = Math.max(...xy.map((q) => q.y));
        const availX = Math.max(40, size.x - padX * 2), availY = Math.max(40, size.y - padY * 2);
        const scaleX = maxX > minX ? availX / (256 * (maxX - minX)) : Infinity;
        const scaleY = maxY > minY ? availY / (256 * (maxY - minY)) : Infinity;
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
        let zoom = Math.log2(Math.min(scaleX, scaleY));
        if (!Number.isFinite(zoom)) zoom = maxZoom;
        zoom = Math.min(maxZoom, Math.round(zoom * 10) / 10);
        const markersInside = (z) => {
            const w = 256 * 2 ** z;
            return xy.every((q) => Math.abs((q.x - cx) * w) + markerHalf <= size.x / 2 + 0.5
                && Math.abs((q.y - cy) * w) + markerHalf <= size.y / 2 + 0.5);
        };
        while (zoom > 0 && !markersInside(zoom)) zoom = Math.round((zoom - 0.1) * 10) / 10;
        zoom = Math.round(zoom * 10) / 10;
        const center = {
            lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180 / Math.PI,
            lon: cx * 360 - 180
        };
        return { center, zoom, bounds: {
            south: Math.min(...clean.map((p) => p.lat)), north: Math.max(...clean.map((p) => p.lat)),
            west: Math.min(...clean.map((p) => p.lon)), east: Math.max(...clean.map((p) => p.lon))
        } };
    }

    const pure = {
        sanitizeMeet, sanitizeTraveller, slimPlace, haversineKm, estimateLeg,
        budgetSummary, mergeMeet, sameMeeting, isCompleteTraveller, isQualitySpot, rankSpots, todayISO, MAX_TRAVELLERS,
        parseBudgetInput, applyTravellerEdit, meetFitView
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
    try { meet = sanitizeMeet(JSON.parse(localStorage.getItem(MEET_KEY)), { keepIncomplete: true }); } catch (e) { meet = null; }
    const legRoutes = new Map(); // travellerId|onward -> {km, hours, real}
    let spotResults = [];
    let spotKind = '';
    let meetMapLayer = null;
    let lastMeetMapSig = '';
    const spotCache = new Map();

    function ensureMeet() {
        if (!meet) {
            meet = sanitizeMeet({ enabled: true, days: 3, startISO: todayISO(), travellers: [], updatedAt: Date.now() },
                { keepIncomplete: true });
        }
        if (meet.enabled && !meet.startISO) meet.startISO = todayISO();
        return meet;
    }
    // Flush any not-yet-committed form edits (typing a budget then tapping
    // Copy share link may not fire 'change' first) and stamp travellers
    // whose fields actually changed, monotonically, so merge-back wins.
    function flushFromDom() {
        if (!meet) return;
        const start = $('meet-start');
        if (start && isoOk(start.value)) meet.startISO = start.value;
        const days = $('meet-days');
        if (days && days.value) meet.days = Math.round(clampNum(days.value, 1, 30, meet.days || 3));
        const shared = $('meet-shared-budget');
        if (shared) meet.sharedBudget = parseBudgetInput(shared.value);
        document.querySelectorAll('[data-traveller]').forEach((wrap) => {
            const t = meet.travellers.find((x) => x.id === wrap.dataset.traveller);
            if (!t) return;
            wrap.querySelectorAll('[data-meet-field]').forEach((el) => {
                applyTravellerEdit(t, el.dataset.meetField, el.value);
            });
        });
        persist(false);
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
            const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=simplified&geometries=geojson`, { signal: ctrl.signal });
            clearTimeout(timer);
            const data = await res.json();
            const route = data && data.routes && data.routes[0];
            if (route) out = { km: Math.round(route.distance / 1000), hours: route.duration / 3600, real: true, coords: route.geometry && route.geometry.coordinates ? route.geometry.coordinates.map((c) => [c[1], c[0]]) : null };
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
            ? `<div class="ev-sub" data-meet-budget-summary>Travel est. ${inr(summary.travel)} + shared share ${inr(summary.share)} = <strong>${inr(summary.total)}</strong>`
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
            <label>My budget ₹ <input type="text" data-meet-field="budget" inputmode="numeric" pattern="[0-9,]*" autocomplete="off"
              value="${t.budget == null ? '' : esc(t.budget)}" placeholder="e.g. 20000" aria-label="My budget in rupees"></label>
          </div>
          <input type="text" data-meet-field="notes" value="${esc(t.notes)}" maxlength="160"
            placeholder="Notes (optional): lands late, vegetarian, wants shopping…" aria-label="Traveller notes">
          ${leg ? `<div class="ev-sub">🧭 ${esc(t.origin.name)} → ${esc(meet.meeting.name)} · road route ${leg.roadKm.toLocaleString('en-IN')} km${leg.roadReal ? '' : ' (estimate — refining…)'} · about ${fmtHours(leg.drivingHours)} driving · ${esc(leg.label)} about ${fmtHours(leg.hours)} · ${inr(leg.cost)} est.</div>` : ''}
          ${summary && !summary.complete ? '<div class="ev-sub">✏️ Draft — add a name and origin city to count in the shared split and phases.</div>' : ''}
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
        if (!meet) {
            // Clear trip must wipe the form itself, not just storage —
            // otherwise meeting/onward/name values linger (and browser
            // form-restore can resurrect them after reload).
            ['meet-city-input', 'meet-start', 'meet-shared-budget', 'meet-onward-input',
             'meet-onward-days', 'meet-city-results', 'meet-onward-results', 'meet-status']
                .forEach((id) => { const el = $(id); if (el) { if ('value' in el) el.value = ''; else el.innerHTML = ''; } });
            const daysEl = $('meet-days'); if (daysEl) daysEl.value = 3;
            const trav = $('meet-travellers'); if (trav) trav.innerHTML = '';
            const phases = $('meet-phases'); if (phases) phases.innerHTML = '';
            spotResults = []; spotKind = ''; spotCache.clear();
            drawMeetMap();
            return;
        }
        if (!on) { drawMeetMap(); return; }
        // A background re-render (OSRM leg landing) must never replace the
        // field being typed in: capture focus/value/cursor, restore after.
        const active = document.activeElement;
        const activeWrap = active && active.closest ? active.closest('[data-traveller]') : null;
        const focusState = activeWrap && active.dataset && active.dataset.meetField ? {
            traveller: activeWrap.dataset.traveller, field: active.dataset.meetField,
            value: active.value,
            start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
            end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null
        } : null;
        ensureMeet();
        const setVal = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v == null ? '' : v; };
        setVal('meet-city-input', meet.meeting ? meet.meeting.name : '');
        setVal('meet-start', meet.startISO || '');
        setVal('meet-days', meet.days);
        setVal('meet-shared-budget', meet.sharedBudget);
        setVal('meet-onward-input', meet.onward ? meet.onward.name : '');
        setVal('meet-onward-days', meet.onwardDays || '');

const summaries = budgetSummary(meet, routesById());
        const list = $('meet-travellers');
        if (list) {
            list.innerHTML = meet.travellers.length
                ? meet.travellers.map((t, i) => travellerCard(t, summaries[i])).join('')
                : '<div class="craving-msg">No travellers yet. Add yourself, then share the link — friends add their own city and budget.</div>';
        }
renderPhases(summaries);
        drawMeetMap();
        if (focusState) {
            const wrap = document.querySelector(`[data-traveller="${focusState.traveller}"]`);
            const el = wrap && wrap.querySelector(`[data-meet-field="${focusState.field}"]`);
            if (el) {
                el.value = focusState.value;
                el.focus();
                if (focusState.start != null && el.setSelectionRange) {
                    try { el.setSelectionRange(focusState.start, focusState.end); } catch (e) { /* date/time inputs */ }
                }
            }
        }
    }

    // Live budget summary inside the card being typed in — no full render,
    // so typing 22000 immediately shows the summary against ₹22,000.
    function updateBudgetSummaryInPlace(wrap, t) {
        if (!wrap || !meet) return;
        const summaries = budgetSummary(meet, routesById());
        const i = meet.travellers.findIndex((x) => x.id === t.id);
        const summary = summaries[i];
        const el = wrap.querySelector('[data-meet-budget-summary]');
        if (!el || !summary || summary.total == null) return;
        el.innerHTML = `Travel est. ${inr(summary.travel)} + shared share ${inr(summary.share)} = <strong>${inr(summary.total)}</strong>`
            + (summary.budget != null
                ? (summary.diff >= 0
                    ? ` · ✅ ${inr(summary.diff)} under their ${inr(summary.budget)} budget`
                    : ` · ⚠️ ${inr(-summary.diff)} over their ${inr(summary.budget)} budget`)
                : ' · no personal budget set')
            + ' <em>(estimates, not fares)</em>';
    }

    function renderPhases(summaries) {
        const box = $('meet-phases');
        if (!box || !meet) return;
        const m = meet;
        const city = m.meeting ? m.meeting.name : 'the meeting city';
        const complete = m.travellers.filter(isCompleteTraveller);
        const arrive = complete.length ? complete.map((t) => {
            const i = m.travellers.indexOf(t);
            const s = summaries[i];
            const route = t.origin && m.meeting ? legRoutes.get(
                `${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${m.meeting.lat.toFixed(3)},${m.meeting.lon.toFixed(3)}`) : null;
            return `<div class="ev-row"><div class="ev-main">
              <div class="ev-name">🧍 ${esc(t.name || 'Traveller')}${t.origin ? ` · ${esc(t.origin.name)} → ${esc(city)}` : ' · origin not set'}</div>
              <div class="ev-sub">${t.arrivalDate ? `Arrives ${esc(t.arrivalDate)}${t.arrivalTime ? ' ' + esc(t.arrivalTime) : ''} · ` : ''}`
                + `${s && s.leg ? `road route ${s.leg.roadKm.toLocaleString('en-IN')} km${s.leg.roadReal ? '' : ' (estimate — refining…)'} · about ${fmtHours(s.leg.drivingHours)} driving · ${esc(s.leg.label)} about ${fmtHours(s.leg.hours)}` : ''}`
                + `${s && s.travel != null ? ` · travel ${inr(s.travel)} est.` : ''}</div></div></div>`;
        }).join('') : '<div class="craving-msg">Add travellers above — each leg shows here.</div>';

        const share = m.sharedBudget != null && complete.length
            ? `${inr(m.sharedBudget)} shared budget · ${inr(Math.round(m.sharedBudget / complete.length))} per person (${complete.length} traveller${complete.length > 1 ? 's' : ''})`
            : 'No shared budget set yet — add one above so everyone sees their share.';
        const onward = m.onward
            ? `<div class="ev-sub">Then together: ${esc(city)} → ${esc(m.onward.name)}${m.onwardDays ? ` · ${m.onwardDays} day${m.onwardDays > 1 ? 's' : ''} there` : ''} after ${m.days} day${m.days > 1 ? 's' : ''} in ${esc(city)}. <span data-meet-onward-route>Route estimate loading…</span></div>`
            : '<div class="ev-sub">Optional: add an onward place above (e.g. Manali for the mountains) to extend the trip together.</div>';

        box.innerHTML = `
          <div class="events-block"><div class="events-block-title">1 · Arrive separately</div>${arrive}</div>
          <div class="events-block"><div class="events-block-title">2 · Together in ${esc(city)}${m.startISO ? ` · from ${esc(m.startISO)}` : ''} · ${m.days} day${m.days > 1 ? 's' : ''}</div>
            <div class="ev-sub">${esc(share)} Estimates only — check real fares/tickets before booking.</div>
            <div class="meet-row">
              <button type="button" class="craving-go" data-meet-spots="food">🍽️ Nearby food spots</button>
              <button type="button" class="craving-go" data-meet-spots="shopping">🛍️ Nearby shopping spots</button>
            </div>
            <div class="ev-sub">Real places from map data near the centre, nearest first. No ratings in the data, so these are nearby spots, not a popularity ranking — check reviews before you go.</div>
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
                    if (el) el.textContent = `Route: ${r.km.toLocaleString('en-IN')} km · about ${fmtHours(r.hours)} driving${r.real ? '' : ' (estimate)'}.`;
                }));
            }
        }
        if (pending) Promise.all(jobs).then(() => render()).catch(() => {});
    }


    // Meet-up map layer: origin pins -> meeting city -> onward, with road
    // geometry when OSRM has answered (straight dashed line until then).
    // Refits only when the meet-up signature changes, never on budget edits
    // or while the user is panning around.
    function drawMeetMap() {
        const map = window.VoyageMap && window.VoyageMap.getMap ? window.VoyageMap.getMap() : null;
        if (!map || typeof L === 'undefined') return;
        if (!meet || !meet.enabled || !meet.meeting) {
            if (meetMapLayer) { map.removeLayer(meetMapLayer); meetMapLayer = null; lastMeetMapSig = ''; }
            return;
        }
        const complete = meet.travellers.filter(isCompleteTraveller);
        const sig = [meet.meeting.lat, meet.meeting.lon,
            ...complete.map((t) => `${t.id}:${t.origin.lat},${t.origin.lon}`),
            meet.onward ? `${meet.onward.lat},${meet.onward.lon}` : ''].join('|');
        const routeSig = sig + '|' + complete.map((t) => {
            const r = legRoutes.get(`${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${meet.meeting.lat.toFixed(3)},${meet.meeting.lon.toFixed(3)}`);
            return r && r.coords ? 'road' : 'est';
        }).join(',');
        if (routeSig === lastMeetMapSig && meetMapLayer) return;
        const fit = sig !== lastMeetMapSig.split('|road')[0] && !lastMeetMapSig.startsWith(sig);
        lastMeetMapSig = routeSig;
        if (meetMapLayer) map.removeLayer(meetMapLayer);
        meetMapLayer = L.layerGroup().addTo(map);
        const pin = (place, label, color) => L.marker([place.lat, place.lon], {
            icon: L.divIcon({
                className: 'meet-pin-icon',
                html: `<div class="meet-pin" style="background:${color}">${label}</div>`,
                iconSize: [34, 34], iconAnchor: [17, 17]
            }), zIndexOffset: 900
        }).bindPopup(`<strong>${esc(place.name)}</strong>`).addTo(meetMapLayer);
        const pts = [[meet.meeting.lat, meet.meeting.lon]];
        pin(meet.meeting, '★', '#f59e0b');
        complete.forEach((t, i) => {
            pin(t.origin, String.fromCharCode(65 + i), '#6366f1');
            pts.push([t.origin.lat, t.origin.lon]);
            const r = legRoutes.get(`${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${meet.meeting.lat.toFixed(3)},${meet.meeting.lon.toFixed(3)}`);
            L.polyline(r && r.coords ? r.coords : [[t.origin.lat, t.origin.lon], [meet.meeting.lat, meet.meeting.lon]],
                { color: '#6366f1', weight: 3, opacity: 0.75, dashArray: r && r.coords ? null : '6 8' })
                .bindPopup(`${esc(t.name)}: ${esc(t.origin.name)} → ${esc(meet.meeting.name)}`)
                .addTo(meetMapLayer);
            if (!r) osrmLeg(t.origin, meet.meeting).then(() => drawMeetMap()).catch(() => {});
        });
        if (meet.onward) {
            pin(meet.onward, '⛰', '#10b981');
            pts.push([meet.onward.lat, meet.onward.lon]);
            const r = legRoutes.get(`${meet.meeting.lat.toFixed(3)},${meet.meeting.lon.toFixed(3)}>${meet.onward.lat.toFixed(3)},${meet.onward.lon.toFixed(3)}`);
            L.polyline(r && r.coords ? r.coords : [[meet.meeting.lat, meet.meeting.lon], [meet.onward.lat, meet.onward.lon]],
                { color: '#10b981', weight: 3, opacity: 0.8, dashArray: r && r.coords ? null : '6 8' })
                .bindPopup(`${esc(meet.meeting.name)} → ${esc(meet.onward.name)} together`)
                .addTo(meetMapLayer);
            if (!r) osrmLeg(meet.meeting, meet.onward).then(() => drawMeetMap()).catch(() => {});
        }
        if (fit && pts.length > 1) fitMeetBounds(map, pts);
    }

    let meetFitToken = 0;
    function fitMeetBounds(map, pts) {
        // Frame the pins at India scale. A single fit during layout can
        // land at world zoom (Arabia–China) if the container size was not
        // settled; re-fit next frame + after 400ms, cancelled by user pan.
        const token = ++meetFitToken;
        const container = map.getContainer && map.getContainer();
        const cancel = () => { if (meetFitToken === token) meetFitToken++; cleanup(); };
        const cleanup = () => {
            map.off('dragstart', cancel);
            if (container) {
                container.removeEventListener('wheel', cancel);
                container.removeEventListener('touchstart', cancel);
            }
        };
        map.on('dragstart', cancel);
        if (container) {
            container.addEventListener('wheel', cancel, { passive: true });
            container.addEventListener('touchstart', cancel, { passive: true });
        }
        const doFit = () => {
            if (meetFitToken !== token || !meet || !meet.enabled || !meet.meeting) return;
            const size = map.getSize && map.getSize();
            if (size && (size.x < 80 || size.y < 80)) return; // layout not settled; deferred fit retries
            map.stop();
            map.invalidateSize({ pan: false });
            // Fractional exact fit (see meetFitView): integer-zoom
            // fitBounds snapped this to zoom 5 = Arabia-to-China.
            const view = meetFitView(pts, map.getSize(), { paddingX: 20, paddingY: 44, markerHalf: 22, maxZoom: 8 });
            if (view) map.setView([view.center.lat, view.center.lon], view.zoom, { animate: false });
        };
        doFit();
        requestAnimationFrame(doFit);
        setTimeout(() => { doFit(); cleanup(); }, 400);
    }

    async function searchSpots(kind) {
        const box = $('meet-spots');
        if (!meet || !meet.meeting) { status('Pick the meeting city first.'); return; }
        spotKind = kind;
        const c = meet.meeting;
        const cacheKey = `${kind}|${c.lat.toFixed(3)},${c.lon.toFixed(3)}`;
        if (box) box.innerHTML = `<div class="craving-msg"><span class="spinner"></span> Finding real ${kind} spots near ${esc(c.name)} centre…</div>`;
        if (spotCache.has(cacheKey)) {
            spotResults = spotCache.get(cacheKey);
        } else {
            // Small viewbox first: Nominatim relevance in a huge box returns
            // far/generic hits (an IT office for "shopping mall"); a tight
            // box around the centre returns central markets/restaurants.
            // Widen only if quality results are thin. Category/type filters
            // in rankSpots drop non-retail and generic names.
            const terms = kind === 'food'
                ? ['restaurant', 'cafe']
                : ['marketplace', 'department store', 'gift shop', 'clothes shop'];
            let found = [];
            for (const d of [0.045, 0.09, 0.18]) {
                const viewbox = `${c.lon - d},${c.lat + d},${c.lon + d},${c.lat - d}`;
                for (const term of terms) {
                    try {
                        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&q=${encodeURIComponent(term)}`
                            + `&limit=20&viewbox=${viewbox}&bounded=1`);
                        const data = await res.json();
                        if (Array.isArray(data)) {
                            for (const it of data) {
                                const name = it.name || String(it.display_name || '').split(',')[0].trim();
                                const lat = Number(it.lat), lon = Number(it.lon);
                                if (name && Number.isFinite(lat) && Number.isFinite(lon)) {
                                    found.push({
                                        name, lat, lon, addr: String(it.display_name || ''),
                                        category: it.category || it.class || '', type: it.type || '',
                                        tags: it.extratags || {}, dist: haversineKm(c, { lat, lon })
                                    });
                                }
                            }
                        }
                    } catch (e) { /* try next term */ }
                }
                if (rankSpots(kind, found, c).length >= 5) break;
            }
            spotResults = rankSpots(kind, found, c);
            spotCache.set(cacheKey, spotResults);
        }
        if (!box) return;
        box.innerHTML = (spotResults.length ? spotResults.map((p, i) =>
            `<div class="ev-row"><div class="ev-main"><div class="ev-name">${kind === 'food' ? '🍽️' : '🛍️'} ${esc(p.name)}</div>
             <div class="ev-sub">${p.dist < 1 ? Math.round(p.dist * 1000) + ' m' : p.dist.toFixed(1) + ' km'} from centre${p.type ? ' · ' + esc(String(p.type).replace(/_/g, ' ')) : ''}</div></div>
             <div class="ev-actions"><button type="button" data-meet-spot-wish="${i}">➕ Wishlist</button>
             <button type="button" data-meet-spot-add="${i}">➕ Itinerary</button></div></div>`).join('')
            : '<div class="craving-msg">No quality spots found in the map data nearby right now — the data here is thin. Try the group wishlist search instead.</div>')
            + '<div class="ev-sub">Nearby real places from OpenStreetMap, nearest first — no ratings in the data, so check reviews before you go.</div>';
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
        if (meet && meet.enabled) {
            if (!meet.startISO) meet.startISO = todayISO();
            if (window.VoyagePlanner && window.VoyagePlanner.setTripStart) {
                window.VoyagePlanner.setTripStart(meet.startISO);
                return;
            }
        }
        if (window.VoyagePlanner && window.VoyagePlanner.refreshEventsCard) {
            window.VoyagePlanner.refreshEventsCard();
        }
    }
    function routesById() {
        const out = {};
        if (!meet || !meet.meeting) return out;
        for (const t of meet.travellers) {
            if (!t.origin) continue;
            const r = legRoutes.get(`${t.origin.lat.toFixed(3)},${t.origin.lon.toFixed(3)}>${meet.meeting.lat.toFixed(3)},${meet.meeting.lon.toFixed(3)}`);
            if (r) out[t.id] = r;
        }
        return out;
    }

    function ensureMeetDate() {
        if (meet && meet.enabled && !meet.startISO) { meet.startISO = todayISO(); persist(false); }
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
        bind('meet-shared-budget', (el) => { meet.sharedBudget = parseBudgetInput(el.value); });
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
            meet.travellers.push(sanitizeTraveller({ name, draft: true, updatedAt: Date.now() }));
            persist(true); render();
            status(`Added ${name}. Now search your origin city and set your budget.`);
        });
        $('meet-add-traveller').addEventListener('click', () => {
            ensureMeet();
            if (meet.travellers.length >= MAX_TRAVELLERS) { status(`Up to ${MAX_TRAVELLERS} travellers in one link.`); return; }
            meet.travellers.push(sanitizeTraveller({ draft: true, updatedAt: Date.now() }));
            status('Draft traveller added — they only count in the split once they have a name and origin city.');
            persist(true); render();
        });
        $('meet-example').addEventListener('click', () => {
            // Heer's example, prefilled with real city coordinates (Delhi meeting).
            meet = sanitizeMeet({
                enabled: true,
                meeting: { name: 'Delhi', lat: 28.6139, lon: 77.2090 },
                startISO: (meet && meet.startISO) || todayISO(), days: 3, sharedBudget: 30000,
                onward: { name: 'Manali', lat: 32.2396, lon: 77.1887 }, onwardDays: 3,
                travellers: [
                    { id: 'example-heer', name: 'Heer', origin: { name: 'Mumbai', lat: 19.0760, lon: 72.8777 }, transport: 'flight', budget: 25000, arrivalDate: (meet && meet.startISO) || todayISO(), updatedAt: Date.now() },
                    { id: 'example-bengaluru', name: 'Friend (Bengaluru)', origin: { name: 'Bengaluru', lat: 12.9716, lon: 77.5946 }, transport: 'flight', budget: 20000, arrivalDate: (meet && meet.startISO) || todayISO(), updatedAt: Date.now() },
                    { id: 'example-hyderabad', name: 'Friend (Hyderabad)', origin: { name: 'Hyderabad', lat: 17.3850, lon: 78.4867 }, transport: 'any', budget: 18000, arrivalDate: (meet && meet.startISO) || todayISO(), updatedAt: Date.now() }
                ],
                updatedAt: Date.now()
            });
            persist(true); render(); syncEventsContext();
            status('Example loaded: Mumbai + Bengaluru + Hyderabad → meet in Delhi → Manali together. Edit names, budgets and dates, then copy the share link.');
        });

        // Stamp edits on input too: typing a budget then tapping Copy share
        // link / hearting must not lose the edit if 'change' never fires.
        // Tapping a budget field selects its contents, so typing replaces
        // 20000 with 22000 instead of appending to it.
        card.addEventListener('focusin', (e) => {
            if (e.target.dataset && e.target.dataset.meetField === 'budget' && e.target.select) {
                e.target.select();
            }
        });
        card.addEventListener('input', (e) => {
            const wrap = e.target.closest('[data-traveller]');
            const field = e.target.dataset && e.target.dataset.meetField;
            if (!wrap || !field || !meet) return;
            const t = meet.travellers.find((x) => x.id === wrap.dataset.traveller);
            if (!t) return;
            applyTravellerEdit(t, field, e.target.value);
            persist(true);
            if (field === 'budget') updateBudgetSummaryInPlace(wrap, t);
        });
        card.addEventListener('change', (e) => {
            const wrap = e.target.closest('[data-traveller]');
            const field = e.target.dataset && e.target.dataset.meetField;
            if (!wrap || !field || !meet) return;
            const t = meet.travellers.find((x) => x.id === wrap.dataset.traveller);
            if (!t) return;
            applyTravellerEdit(t, field, e.target.value);
            if (field === 'budget') e.target.value = t.budget == null ? '' : t.budget;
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
                            if (t) { t.origin = slimPlace(results[Number(btn.dataset.meetOriginPick)]); t.updatedAt = stamp(t.updatedAt); if (isCompleteTraveller(t)) t.draft = false; }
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

ensureMeetDate();
        render();
        syncEventsContext();
    }

    window.VoyageMeet = Object.assign({}, pure, {
        getState: () => { flushFromDom(); return meet ? sanitizeMeet(meet, { keepIncomplete: true }) : null; },
        flushFromDom,
        setState: (state) => { meet = sanitizeMeet(state, { keepIncomplete: true }); if (meet && meet.enabled && !meet.startISO) meet.startISO = todayISO(); persist(false); render(); syncEventsContext(); },
        clear: () => { meet = null; meetFitToken++; lastMeetMapSig = ''; persist(false); render(); syncEventsContext(); },
        mergeIncoming: (incoming) => {
            const result = mergeMeet(meet, incoming);
            meet = result.meet;
            persist(false); render(); syncEventsContext();
            return result.changes;
        },
        // Events/Explore context: meeting city + shared dates in meet-up mode.
        context: () => (meet && meet.enabled && meet.meeting)
            ? { lat: meet.meeting.lat, lon: meet.meeting.lon, name: meet.meeting.name,
                startISO: meet.startISO || todayISO(), days: meet.days,
                onward: meet.onward || null, onwardDays: meet.onwardDays || 0,
                travellers: meet.travellers.filter(isCompleteTraveller) }
            : null,
        render
    });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
