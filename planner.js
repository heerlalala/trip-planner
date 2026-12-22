/* ==========================================================================
   Voyage Trip Planner
   - Trip questionnaire: who's going, what to cover, pace, start time
   - Live "open now" status from OpenStreetMap opening hours
   - "Craving something?" finder (ice cream, desserts, coffee, ...)
   - Day-by-day timed itinerary along the route with real drive times
   Data: OpenStreetMap (Overpass) for places, OSRM for roads. No API keys.
   ========================================================================== */
(function () {
    'use strict';

    const PREFS_KEY = 'voyage.plan.prefs.v1';
    const DAY_COLORS = ['#6366f1', '#f43f5e', '#10b981', '#f59e0b', '#06b6d4', '#a855f7', '#ec4899'];
    const MAX_PLAN_DAYS = 5;

    // ----------------------------------------------------------------------
    // Small helpers
    // ----------------------------------------------------------------------
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const rotate = (arr, n) => arr.slice(n).concat(arr.slice(0, n));

    function fmtClock(min) {
        const m = ((Math.round(min) % 1440) + 1440) % 1440;
        const h24 = Math.floor(m / 60);
        const mm = m % 60;
        return `${h24 % 12 || 12}:${String(mm).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
    }

    function fmtDur(min) {
        min = Math.round(min);
        if (min < 60) return `${min} min`;
        const h = Math.floor(min / 60);
        const m = min % 60;
        return m ? `${h}h ${m}m` : `${h}h`;
    }

    function fmtKm(km) {
        if (km < 1) return `${Math.round(km * 1000)} m`;
        return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
    }

    function timeToMin(hhmm) {
        const parts = String(hhmm || '08:30').split(':').map(Number);
        return (parts[0] || 0) * 60 + (parts[1] || 0);
    }

    function safeUrl(u) {
        return /^https?:\/\//i.test(u || '') ? u : '';
    }

    function gmapsPlaceUrl(p) {
        return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}%20${p.lat}%2C${p.lon}`;
    }

    function gmapsDirectionsUrl(p) {
        return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
    }

    // ----------------------------------------------------------------------
    // Opening hours (subset of the OSM opening_hours syntax that covers
    // the vast majority of real tags; anything else is reported as unknown)
    // ----------------------------------------------------------------------
    const DAY_NAMES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const DAY_LONG = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const DAY_TOKEN = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)';
    const DAY_SEL_RE = new RegExp(
        `^(${DAY_TOKEN}(?:\\s*-\\s*${DAY_TOKEN})?(?:\\s*,\\s*${DAY_TOKEN}(?:\\s*-\\s*${DAY_TOKEN})?)*)\\s*(.*)$`
    );

    // Returns a list of weekday indexes (Mo=0), [] for holiday-only selectors, null if unsupported
    function expandDays(sel) {
        const out = new Set();
        for (const raw of sel.split(',')) {
            const part = raw.trim();
            if (part === 'PH') continue;
            const range = /^(Mo|Tu|We|Th|Fr|Sa|Su)\s*-\s*(Mo|Tu|We|Th|Fr|Sa|Su)$/.exec(part);
            if (range) {
                let a = DAY_NAMES.indexOf(range[1]);
                const b = DAY_NAMES.indexOf(range[2]);
                for (let guard = 0; guard < 8; guard++) {
                    out.add(a);
                    if (a === b) break;
                    a = (a + 1) % 7;
                }
            } else if (DAY_NAMES.includes(part)) {
                out.add(DAY_NAMES.indexOf(part));
            } else {
                return null;
            }
        }
        return Array.from(out);
    }

    function parseOpeningHours(raw) {
        if (typeof raw !== 'string') return null;
        let src = raw.trim();
        if (!src) return null;
        if (/^24\/7$/i.test(src)) return { always: true };
        // Features we deliberately do not interpret
        if (/sunrise|sunset|dawn|dusk|week|easter|\bSH\b|\d{4}|\[|"|\+/i.test(src)) return null;
        if (/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(src)) return null;

        const days = [[], [], [], [], [], [], []];
        // ", Sa ..." (comma followed by a weekday) means an additional rule
        src = src.replace(/\s*,\s+(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/g, ';+');

        for (let rule of src.split(';').map((r) => r.trim()).filter(Boolean)) {
            let additive = false;
            if (rule.startsWith('+')) {
                additive = true;
                rule = rule.slice(1).trim();
            }
            let sel = null;
            let rest = rule;
            const m = DAY_SEL_RE.exec(rule);
            if (m) {
                sel = m[1];
                rest = m[2].trim();
            }
            let targets = [0, 1, 2, 3, 4, 5, 6];
            if (sel) {
                targets = expandDays(sel);
                if (targets === null) return null;
                if (targets.length === 0) continue; // public-holiday-only rule: ignored
            }
            let ranges;
            if (/^(off|closed)$/i.test(rest)) {
                ranges = [];
            } else if (/^(open|24\/7)$/i.test(rest)) {
                ranges = [[0, 1440]];
            } else {
                ranges = [];
                for (const part of rest.split(',')) {
                    const t = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
                    if (!t) return null;
                    if (+t[1] > 24 || +t[3] > 24 || +t[2] > 59 || +t[4] > 59) return null;
                    const s = +t[1] * 60 + +t[2];
                    let e = +t[3] * 60 + +t[4];
                    if (e <= s) e += 1440; // runs past midnight
                    ranges.push([s, e]);
                }
                if (!ranges.length) return null;
            }
            for (const d of targets) {
                days[d] = additive ? days[d].concat(ranges) : ranges.map((r) => r.slice());
            }
        }
        return { days };
    }

    // wd: Monday=0 ... Sunday=6, min: minutes since midnight
    function isOpenAt(model, wd, min) {
        if (model.always) return true;
        for (const [s, e] of model.days[wd]) {
            if (min >= s && min < e) return true;
        }
        const prev = model.days[(wd + 6) % 7];
        for (const [s, e] of prev) {
            if (e > 1440 && min + 1440 >= s && min + 1440 < e) return true;
        }
        return false;
    }

    // Next time the open/closed state flips, searching up to a week ahead
    function nextChange(model, wd, min) {
        if (model.always) return null;
        const cur = isOpenAt(model, wd, min);
        const bounds = [];
        // start from yesterday so a closing time after midnight (e.g. 18:00-02:00) is found
        for (let off = -1; off <= 8; off++) {
            for (const [s, e] of model.days[(wd + off + 7) % 7]) {
                bounds.push(off * 1440 + s, off * 1440 + e);
            }
        }
        bounds.sort((a, b) => a - b);
        for (const b of bounds) {
            if (b <= min) continue;
            const w = (wd + Math.floor(b / 1440)) % 7;
            const m = b % 1440;
            if (isOpenAt(model, w, m) !== cur) {
                return { inMin: b - min, wd: w, min: m, sameDay: Math.floor(b / 1440) === 0 };
            }
        }
        return null;
    }

    function nowClock() {
        const d = new Date();
        return { wd: (d.getDay() + 6) % 7, min: d.getHours() * 60 + d.getMinutes() };
    }

    // Status of a place at a given weekday/time. live=true uses "now" wording.
    function openStatus(tags, wd, min, live) {
        const raw = tags && tags.opening_hours;
        const model = raw ? parseOpeningHours(raw) : null;
        if (!model) {
            return {
                state: 'unknown',
                label: raw ? 'Hours not verified' : 'Hours not listed'
            };
        }
        if (model.always) return { state: 'open', label: 'Open 24 hours' };
        const open = isOpenAt(model, wd, min);
        const ch = nextChange(model, wd, min);
        if (open) {
            const base = live ? 'Open now' : 'Open';
            return { state: 'open', label: ch ? `${base} · closes ${fmtClock(ch.min)}` : base };
        }
        const base = live ? 'Closed now' : 'Closed';
        if (!ch) return { state: 'closed', label: base };
        const when = ch.sameDay ? fmtClock(ch.min) : `${DAY_LONG[ch.wd]} ${fmtClock(ch.min)}`;
        return { state: 'closed', label: `${base} · opens ${when}` };
    }

    function liveStatus(tags) {
        const n = nowClock();
        return openStatus(tags, n.wd, n.min, true);
    }

    function statusHTML(tags) {
        const s = liveStatus(tags);
        const dot = s.state === 'open' ? '🟢' : s.state === 'closed' ? '🔴' : '⚪';
        return `<div class="poi-detail place-status ${s.state}"><span>${dot}</span> ${esc(s.label)}</div>`;
    }

    // ----------------------------------------------------------------------
    // Place categories used by the planner (one source for both the
    // Overpass query and the client-side matching)
    // ----------------------------------------------------------------------
    const PLAN_CATEGORIES = {
        food: [['amenity', /^(restaurant|food_court)$/]],
        cafe: [['amenity', /^cafe$/]],
        dessert: [
            ['amenity', /^ice_cream$/],
            ['shop', /^(ice_cream|confectionery|pastry|chocolate)$/],
            ['cuisine', /(ice_cream|dessert|gelato|frozen_yoghurt|waffle|crepe)/i]
        ],
        landmark: [
            ['historic', /^(monument|memorial|castle|fort|ruins|archaeological_site)$/],
            ['tourism', /^(attraction|viewpoint|museum|gallery)$/]
        ],
        nature: [
            ['leisure', /^(park|garden|nature_reserve)$/],
            ['natural', /^(beach|peak|waterfall)$/],
            ['tourism', /^(camp_site|picnic_site)$/]
        ],
        adventure: [
            ['leisure', /^(theme_park|water_park)$/],
            ['tourism', /^(zoo|theme_park|aquarium)$/]
        ],
        shop: [['shop', /^(mall|supermarket|department_store)$/]],
        nightlife: [['amenity', /^(pub|bar|nightclub)$/]],
        hotel: [['tourism', /^(hotel|guest_house|resort|hostel)$/]]
    };

    const CATEGORY_EMOJI = {
        food: '🍽️', cafe: '☕', dessert: '🍦', landmark: '🏛️', nature: '🌳',
        adventure: '🎡', shop: '🛍️', nightlife: '🍺', hotel: '🏨'
    };

    function matchesFilters(tags, filters) {
        return filters.some(([key, re]) => tags[key] != null && re.test(tags[key]));
    }

    function matchesCategory(tags, cat) {
        const f = PLAN_CATEGORIES[cat];
        return !!f && matchesFilters(tags || {}, f);
    }

    function filtersForCats(cats) {
        return cats.reduce((acc, c) => acc.concat(PLAN_CATEGORIES[c] || []), []);
    }

    // One Overpass request with a separate, size-limited result set per item
    function buildAroundQuery(items) {
        let q = '[out:json][timeout:12];\n';
        items.forEach((it, i) => {
            q += '(\n';
            it.filters.forEach(([k, re]) => {
                q += `  nw(around:${it.radius},${it.lat.toFixed(5)},${it.lon.toFixed(5)})["${k}"~"${re.source}"${re.ignoreCase ? ',i' : ''}]["name"];\n`;
            });
            q += `)->.s${i};\n.s${i} out body center ${it.limit};\n`;
        });
        return q;
    }

    function normalizeElements(data) {
        const out = [];
        const seen = new Set();
        ((data && data.elements) || []).forEach((el) => {
            const lat = el.lat != null ? el.lat : el.center && el.center.lat;
            const lon = el.lon != null ? el.lon : el.center && el.center.lon;
            if (lat == null || lon == null || !el.tags || !el.tags.name) return;
            const id = `${el.type}/${el.id}`;
            if (seen.has(id)) return;
            seen.add(id);
            out.push({ id, lat, lon, tags: el.tags, name: el.tags.name });
        });
        return out;
    }

    async function overpassQuery(query) {
        // Short attempt only: callers race this against the Nominatim fallback,
        // so a busy Overpass can no longer stall Explore for a minute.
        return fetchOverpass(query, OVERPASS_SERVERS, () => {}, { timeoutMs: 7000, maxServers: 2, deadlineMs: 10000 });
    }

    // ----------------------------------------------------------------------
    // Preferences
    // ----------------------------------------------------------------------
    const COVER_OPTIONS = [
        ['breakfast', '🍳', 'Breakfast'],
        ['lunch', '🍽️', 'Lunch'],
        ['dinner', '🍴', 'Dinner'],
        ['cafe', '☕', 'Cafés'],
        ['dessert', '🍦', 'Ice cream & desserts'],
        ['sights', '🏛️', 'Sightseeing'],
        ['nature', '🌳', 'Nature & parks'],
        ['adventure', '🎡', 'Fun & adventure'],
        ['shopping', '🛍️', 'Shopping'],
        ['nightlife', '🍺', 'Nightlife'],
        ['stay', '🏨', 'Hotel for the night']
    ];

    const GROUPS = [
        ['family', '👨‍👩‍👧', 'Family with kids'],
        ['friends', '🧑‍🤝‍🧑', 'Friends'],
        ['couple', '💑', 'Couple'],
        ['solo', '🧍', 'Solo'],
        ['seniors', '👴', 'With seniors']
    ];

    const GROUP_PRESETS = {
        family: ['breakfast', 'lunch', 'dinner', 'dessert', 'sights', 'nature', 'adventure', 'stay'],
        friends: ['breakfast', 'lunch', 'dinner', 'cafe', 'dessert', 'sights', 'adventure', 'nightlife', 'stay'],
        couple: ['breakfast', 'lunch', 'dinner', 'cafe', 'dessert', 'sights', 'nature', 'stay'],
        solo: ['breakfast', 'lunch', 'dinner', 'cafe', 'sights', 'nature', 'stay'],
        seniors: ['breakfast', 'lunch', 'dinner', 'cafe', 'dessert', 'sights', 'nature', 'stay']
    };

    // Which Explore categories each "cover" choice needs on the map
    const COVER_TO_CATEGORIES = {
        breakfast: ['cafe', 'food'], lunch: ['food'], dinner: ['food'], cafe: ['cafe'],
        dessert: ['dessert'], sights: ['landmark'], nature: ['nature'], adventure: ['adventure'],
        shopping: ['shop'], nightlife: ['nightlife'], stay: ['hotel']
    };

    function todayISO() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function coverFromList(list) {
        const cover = {};
        list.forEach((k) => { cover[k] = true; });
        return cover;
    }

    function defaultPrefs() {
        return {
            group: 'family',
            cover: coverFromList(GROUP_PRESETS.family),
            pace: 'balanced',
            startTime: '08:30',
            startDate: (()=>{const d=new Date();d.setDate(d.getDate()+7);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`})()
        };
    }

    function loadPrefs() {
        const base = defaultPrefs();
        try {
            const saved = JSON.parse(localStorage.getItem(PREFS_KEY));
            if (saved && typeof saved === 'object') {
                return {
                    group: GROUP_PRESETS[saved.group] ? saved.group : base.group,
                    cover: saved.cover && typeof saved.cover === 'object' ? saved.cover : base.cover,
                    pace: ['relaxed', 'balanced', 'packed'].includes(saved.pace) ? saved.pace : base.pace,
                    startTime: /^\d{1,2}:\d{2}$/.test(saved.startTime) ? saved.startTime : base.startTime,
                    startDate: (saved.startDate && saved.startDate >= todayISO()) ? saved.startDate : base.startDate
                };
            }
        } catch (e) { /* ignore */ }
        return base;
    }

    function savePrefs(p) {
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
    }

    // ----------------------------------------------------------------------
    // Daily schedule template
    // ----------------------------------------------------------------------
    function buildSlotTemplate(prefs, dayIdx, nDays) {
        const c = prefs.cover || {};
        const group = prefs.group;
        const start = timeToMin(prefs.startTime);
        const pace = group === 'seniors' && prefs.pace === 'packed' ? 'balanced' : prefs.pace;

        const sightCats = [];
        if (c.sights) sightCats.push('landmark');
        if (c.nature) sightCats.push('nature');
        if (c.adventure && group !== 'seniors') sightCats.push('adventure');
        if (c.shopping) sightCats.push('shop');

        const slots = [];
        const add = (key, label, emoji, time, dwell, cats) => slots.push({ key, label, emoji, time, dwell, cats });

        if (c.breakfast) add('breakfast', 'Breakfast', '🍳', 9 * 60, 45, ['cafe', 'food']);

        if (sightCats.length) {
            const count = pace === 'relaxed' ? 1 : pace === 'balanced' ? 2 : 3;
            const times = [10 * 60 + 30, 14 * 60 + 45, 17 * 60 + 45];
            const dwell = group === 'seniors' ? 60 : 75;
            for (let j = 0; j < count; j++) {
                const cats = rotate(sightCats, (dayIdx * count + j) % sightCats.length);
                add(`sight${j}`, 'Sightseeing', CATEGORY_EMOJI[cats[0]] || '📍', times[j], dwell, cats);
            }
        }

        if (c.lunch) add('lunch', 'Lunch', '🍽️', 13 * 60, 60, ['food']);
        if (c.cafe) add('cafe', 'Café break', '☕', 16 * 60 + 30, 30, ['cafe']);
        if (c.dessert) {
            const afternoon = group === 'family' || group === 'seniors';
            add('dessert', 'Ice cream & dessert', '🍦', afternoon ? 17 * 60 + 15 : 21 * 60 + 15, 25, ['dessert']);
        }
        if (c.dinner) add('dinner', 'Dinner', '🍴', 20 * 60, 75, ['food']);
        if (c.nightlife && group !== 'family' && group !== 'seniors') {
            add('nightlife', 'Night out', '🍺', 22 * 60, 90, ['nightlife']);
        }

        slots.sort((a, b) => a.time - b.time);
        let list = slots.filter((s) => s.time >= start + 30);
        const cap = pace === 'relaxed' ? 5 : pace === 'balanced' ? 6 : 8;
        for (const drop of ['cafe','dessert','nightlife']) { if (list.length<=cap) break; list=list.filter(s=>s.key!==drop); }
        list = list.slice(0, cap);

        if (c.stay && nDays > 1 && dayIdx < nDays - 1) {
            list.push({ key: 'hotel', label: 'Overnight stay', emoji: '🏨', time: 23 * 60, dwell: 0, cats: ['hotel'], overnight: true });
        }
        return list;
    }

    // ----------------------------------------------------------------------
    // Route geometry
    // ----------------------------------------------------------------------
    function meetContext() {
        return window.VoyageMeet && window.VoyageMeet.context ? window.VoyageMeet.context() : null;
    }
    function getAnchors() {
        if (state.route.stops.length) return state.route.stops;
        if (state.currentDestination) return [state.currentDestination];
        const meet = meetContext();
        // Meet-up Explore plans the together days in the meeting city.
        return meet ? [{ lat: meet.lat, lon: meet.lon, name: meet.name }] : [];
    }

    function buildPath(latlngs) {
        const cum = [0];
        for (let i = 1; i < latlngs.length; i++) {
            cum.push(cum[i - 1] + haversineDistance(latlngs[i - 1][0], latlngs[i - 1][1], latlngs[i][0], latlngs[i][1]));
        }
        return { pts: latlngs, cum, total: cum[cum.length - 1] };
    }

    function pointAt(path, f) {
        if (path.pts.length === 1 || path.total === 0) return { lat: path.pts[0][0], lon: path.pts[0][1] };
        const target = clamp(f, 0, 1) * path.total;
        let i = 1;
        while (i < path.cum.length - 1 && path.cum[i] < target) i++;
        const segLen = path.cum[i] - path.cum[i - 1] || 1;
        const t = clamp((target - path.cum[i - 1]) / segLen, 0, 1);
        return {
            lat: path.pts[i - 1][0] + (path.pts[i][0] - path.pts[i - 1][0]) * t,
            lon: path.pts[i - 1][1] + (path.pts[i][1] - path.pts[i - 1][1]) * t
        };
    }

    function currentPathLatLngs(anchors) {
        const poly = state.route.polyline;
        if (poly && state.route.actualDuration && typeof poly.getLatLngs === 'function') {
            const ll = poly.getLatLngs().map((p) => [p.lat, p.lng]);
            if (ll.length > anchors.length) return ll;
        }
        return anchors.map((a) => [a.lat, a.lon]);
    }

    function buildContext(prefs) {
        const anchors = getAnchors();
        const path = buildPath(anchors.length > 1 ? currentPathLatLngs(anchors) : [[anchors[0].lat, anchors[0].lon]]);
        const distanceKm = state.route.actualDistance || path.total;
        const durationMin = state.route.actualDuration ? state.route.actualDuration / 60 : (distanceKm / 50) * 60;
        const mode = anchors.length >= 2 && distanceKm >= 60 ? 'corridor' : 'local';
        const meet = meetContext();
        const requested = Math.max(1, (meet && !state.currentDestination && !state.route.stops.length ? meet.days : state.trip.days) || 1);
        const nDays = Math.min(requested, MAX_PLAN_DAYS);
        const sd = new Date(`${prefs.startDate || todayISO()}T12:00:00`);
        const startWD = (sd.getDay() + 6) % 7;
        return { prefs, anchors, path, distanceKm, durationMin, mode, nDays, requestedDays: requested, startWD };
    }

    // Slots for every day, plus the Overpass query items needed to fill them
    function planSlots(ctx) {
        const { prefs, anchors, path, mode, nDays } = ctx;
        const startMin = timeToMin(prefs.startTime);
        const slotsByDay = [];
        const queryItems = [];
        const dest = anchors[anchors.length - 1];

        for (let d = 0; d < nDays; d++) {
            let slots = buildSlotTemplate(prefs, d, nDays);
            if (d===0 && ctx.durationMin>=360 && ctx.anchors.length>=2) {
                const arrival = startMin + ctx.durationMin;
                const after = slots.filter(s=>s.overnight || s.time >= arrival-90);
                slots = after.length ? after : slots.filter(s=>['dinner','hotel'].includes(s.key));
                ctx.travelDayNote = `Day 1 is mostly travel (~${Math.round(ctx.durationMin/60)}h) — only evening stops are planned after arrival.`;
            }
            const regular = slots.filter((s) => !s.overnight);
            const last = regular[regular.length - 1];
            const dayEnd = last ? last.time + last.dwell : startMin + 600;
            slots.forEach((slot) => {
                if (mode === 'corridor') {
                    const f0 = d / nDays;
                    const f1 = (d + 1) / nDays;
                    const prog = slot.overnight ? 1 : clamp((slot.time - startMin) / Math.max(1, dayEnd - startMin), 0, 1);
                    slot.target = pointAt(path, f0 + (f1 - f0) * prog);
                    queryItems.push({
                        lat: slot.target.lat, lon: slot.target.lon,
                        radius: slot.overnight ? 6000 : 5000,
                        filters: filtersForCats(slot.cats), limit: 8
                    });
                }
            });
            slotsByDay.push(slots);
        }

        if (mode === 'local') {
            const cats = new Set();
            slotsByDay.forEach((slots) => slots.forEach((s) => s.cats.forEach((c) => cats.add(c))));
            if (prefs.cover && prefs.cover.stay) cats.add('hotel');
            cats.forEach((cat) => {
                queryItems.push({
                    lat: dest.lat, lon: dest.lon, radius: 6000,
                    filters: filtersForCats([cat]), limit: cat === 'food' ? 40 : 20
                });
            });
        }
        return { slotsByDay, queryItems };
    }

    // ----------------------------------------------------------------------
    // Picking places
    // ----------------------------------------------------------------------
    function scoreCandidate(c, slot, target, wd, maxKm) {
        const catIdx = slot.cats.findIndex((cat) => matchesCategory(c.tags, cat));
        if (catIdx < 0) return Infinity;
        const d = haversineDistance(target.lat, target.lon, c.lat, c.lon);
        if (d > maxKm) return Infinity;
        let s = d + catIdx * 3;
        if (!slot.overnight) {
            const st = openStatus(c.tags, wd, slot.time % 1440, false);
            if (st.state === 'closed') return Infinity; // never schedule known-closed
            else if (st.state === 'unknown') s += 1.5;
            else s -= 1;
        }
        const nm=(c.name||'').toLowerCase();
        if (/parking|paan|pan shop|betel/.test(nm)) return Infinity;
        if (!slot.overnight && /hostel|backpacker/.test(nm)) return Infinity;
        if (/zoo/.test(nm)) s += 6;
        if (c.tags.wikidata || c.tags.wikipedia) s -= 5;
        if (/fort|palace|mahal|museum|temple|bazaar|market|garden|lake|beach|church|mosque|tomb|gate|tower|falls|park/.test(nm)) s -= 2.5;
        if (['attraction','museum','viewpoint'].includes(c.tags.tourism)) s -= 2;
        if (c.tags.cuisine) s -= 0.4;
        if (c.tags.website || c.tags['contact:website']) s -= 0.3;
        if (c.tags.phone || c.tags['contact:phone']) s -= 0.2;
        return s;
    }

    function rankCandidates(cands, slot, target, wd, used, maxKm) {
        const out = [];
        for (const c of cands) {
            if (used.has(c.id)) continue;
            const s = scoreCandidate(c, slot, target, wd, maxKm);
            if (s !== Infinity) out.push({ c, s });
        }
        out.sort((a, b) => a.s - b.s);
        return out;
    }

    function stopFromCandidate(c, slot, ranked) {
        return {
            kind: 'stop', slotKey: slot.key, label: slot.label, emoji: slot.emoji,
            id: c.id, name: c.name, lat: c.lat, lon: c.lon, tags: c.tags,
            dwell: slot.dwell, earliest: slot.overnight ? null : slot.time - 30,
            overnight: !!slot.overnight, slot,
            alts: ranked.slice(1, 7).map((r) => r.c.id)
        };
    }

    function assignPlan(ctx, slotsByDay, cands) {
        const { anchors, mode, nDays, startWD } = ctx;
        const maxKm = mode === 'corridor' ? 9 : 10;
        const dest = anchors[anchors.length - 1];
        const used = new Set();
        const notes = [];
        const days = [];
        let base = null;

        if (mode === 'local' && ctx.prefs.cover && ctx.prefs.cover.stay) {
            const ranked = rankCandidates(cands, { cats: ['hotel'], overnight: true }, dest, 0, used, 12);
            if (ranked.length) base = ranked[0].c;
        }

        let carry = (mode === 'local' && ctx.planAtDestination)
            ? { lat: dest.lat, lon: dest.lon, name: dest.name || 'Destination' }
            : { lat: anchors[0].lat, lon: anchors[0].lon, name: anchors[0].name || 'Start' };
        for (let d = 0; d < nDays; d++) {
            const wd = (startWD + d) % 7;
            const items = [{
                kind: 'start', label: d === 0 ? 'Start' : 'Start of day', emoji: '📍',
                name: carry.name, lat: carry.lat, lon: carry.lon, dwell: 0
            }];
            const dayNotes = [];
            let prev = { lat: carry.lat, lon: carry.lon };
            for (const slot of slotsByDay[d]) {
                const target = mode === 'corridor' ? slot.target : prev;
                const ranked = rankCandidates(cands, slot, target, wd, used, maxKm);
                if (!ranked.length) {
                    dayNotes.push(`No ${slot.label.toLowerCase()} found nearby for this part of the trip`);
                    continue;
                }
                const best = ranked[0].c;
                used.add(best.id);
                items.push(stopFromCandidate(best, slot, ranked));
                prev = best;
            }
            if (mode === 'corridor' && d === nDays - 1) {
                items.push({ kind: 'end', label: 'Arrive', emoji: '🏁', name: dest.name || 'Destination', lat: dest.lat, lon: dest.lon, dwell: 0 });
            }
            const lastItem = items[items.length - 1];
            carry = mode === 'local' && base
                ? { lat: base.lat, lon: base.lon, name: base.name }
                : mode === 'local'
                    ? { lat: dest.lat, lon: dest.lon, name: dest.name || 'Destination' }
                    : { lat: lastItem.lat, lon: lastItem.lon, name: lastItem.name };
            days.push({ index: d, wd, items, notes: dayNotes, legs: [], coords: [], estimated: false });
        }
        return { days, base, notes };
    }

    // ----------------------------------------------------------------------
    // Real drive times between stops (OSRM), with an estimate as fallback
    // ----------------------------------------------------------------------
    const legCache = new Map();

    function estimateLegs(pts) {
        const legs = [];
        for (let i = 1; i < pts.length; i++) {
            const km = haversineDistance(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) * 1.35;
            legs.push({ min: (km / 45) * 60, km, est: true });
        }
        return { legs, coords: pts.slice(), estimated: true };
    }

    async function fetchLegs(pts) {
        if (pts.length < 2) return { legs: [], coords: [], estimated: false };
        const key = pts.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';');
        if (legCache.has(key)) return legCache.get(key);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        try {
            const res = await fetch(
                `https://router.project-osrm.org/route/v1/driving/${key}?overview=simplified&geometries=geojson`,
                { signal: ctrl.signal }
            );
            const data = await res.json();
            const r = data && data.code === 'Ok' && data.routes && data.routes[0];
            if (r && r.legs && r.legs.length === pts.length - 1) {
                const out = {
                    legs: r.legs.map((l) => ({ min: l.duration / 60, km: l.distance / 1000, est: false })),
                    coords: r.geometry.coordinates.map((c) => [c[1], c[0]]),
                    estimated: false
                };
                legCache.set(key, out);
                return out;
            }
        } catch (e) {
            /* fall through to estimate */
        } finally {
            clearTimeout(timer);
        }
        return estimateLegs(pts);
    }

    function computeTimeline(items, legs, startMin) {
        let t = startMin;
        items[0].depart = t;
        for (let i = 1; i < items.length; i++) {
            const leg = legs[i - 1] || { min: 0, km: 0 };
            const it = items[i];
            it.legBefore = leg;
            const arrive = t + leg.min;
            const begin = it.earliest != null ? Math.max(arrive, it.earliest) : arrive;
            it.arrive = arrive;
            it.begin = begin;
            it.wait = begin - arrive;
            it.depart = begin + (it.dwell || 0);
            t = it.depart;
        }
    }

    function annotateStatuses(day) {
        day.items.forEach((it) => {
            if (it.kind !== 'stop') return;
            if (it.extraKind === 'event') {
                it.status = { state: 'event', label: `Starts ${fmtClock(it.earliest)} · ${fmtDur(it.dwell)}` };
                return;
            }
            const shift = Math.floor(it.begin / 1440);
            it.status = openStatus(it.tags, (day.wd + shift) % 7, it.begin % 1440, false);
        });
    }

    async function refreshDay(day, prefs) {
        const pts = day.items.map((i) => [i.lat, i.lon]);
        const r = await fetchLegs(pts);
        day.legs = r.legs;
        day.coords = r.coords;
        day.estimated = r.estimated;
        computeTimeline(day.items, day.legs, timeToMin(prefs.startTime));
        annotateStatuses(day);
        day.driveMin = r.legs.reduce((a, l) => a + l.min, 0);
        day.driveKm = r.legs.reduce((a, l) => a + l.km, 0);
        day.warnings = [];
        const limit = { relaxed: 5, balanced: 7, packed: 9 }[prefs.pace] * 60;
        if (day.driveMin > limit) {
            day.warnings.push(`Day ${day.index + 1} has ${fmtDur(day.driveMin)} of driving. Consider adding a day or choosing a lighter pace.`);
        }
        const lastItem = day.items[day.items.length - 1];
        if (lastItem.depart > 23 * 60 + 30) {
            day.warnings.push(`Day ${day.index + 1} runs very late (until ${fmtClock(lastItem.depart)}).`);
        }
        day.items.forEach((it) => {
            if (it.status && it.status.state === 'closed') {
                day.warnings.push(`${it.name} may be closed around ${fmtClock(it.begin)}. Try Swap for another option.`);
            }
        });
        day.items.forEach((it) => {
            if (it.kind !== 'stop') return;
            if (it.fixed && it.arrive > it.earliest + 10) {
                day.warnings.push(`You’d reach ${it.name} at ${fmtClock(it.arrive)}, ${Math.round(it.arrive - it.earliest)} min after its ${fmtClock(it.earliest)} start. Remove or move an earlier stop.`);
            } else if (!it.fixed && it.slot && !it.overnight && it.begin - it.slot.time > 45) {
                day.warnings.push(`${it.label} (${it.name}) now starts at ${fmtClock(it.begin)}, later than the planned ${fmtClock(it.slot.time)}.`);
            }
        });
    }

    // ----------------------------------------------------------------------
    // Shared popup for any place
    // ----------------------------------------------------------------------
    function cuisineLabel(tags) {
        return tags && tags.cuisine ? tags.cuisine.split(';')[0].replace(/_/g, ' ') : '';
    }

    function placePopupHTML(p, subtitle) {
        const tags = p.tags || {};
        const addr = [tags['addr:street'], tags['addr:suburb'] || tags['addr:city']].filter(Boolean).join(', ');
        const phone = tags.phone || tags['contact:phone'];
        const web = safeUrl(tags.website || tags['contact:website']);
        return `
      <div class="poi-popup enhanced">
        <div class="poi-popup-content">
          <div class="poi-popup-header"><div class="poi-popup-info">
            <h4>${esc(p.name)}</h4>
            <div class="poi-popup-type">${esc(subtitle || '')}</div>
          </div></div>
          <div class="poi-popup-details">
            ${statusHTML(tags)}
            ${tags.opening_hours ? `<div class="poi-detail"><span>🕐</span> ${esc(tags.opening_hours)}</div>` : ''}
            ${addr ? `<div class="poi-detail"><span>📍</span> ${esc(addr)}</div>` : ''}
            ${phone ? `<div class="poi-detail"><span>📞</span> ${esc(phone)}</div>` : ''}
          </div>
          <a class="poi-website-btn" href="${esc(gmapsPlaceUrl(p))}" target="_blank" rel="noopener noreferrer">🗺️ Reviews &amp; photos on Google Maps →</a>
          <a class="poi-website-btn" href="${esc(gmapsDirectionsUrl(p))}" target="_blank" rel="noopener noreferrer">🧭 Directions →</a>
          ${web ? `<a class="poi-website-btn" href="${esc(web)}" target="_blank" rel="noopener noreferrer">Visit website →</a>` : ''}
        </div>
      </div>`;
    }

    // ----------------------------------------------------------------------
    // "Craving something?" finder
    // ----------------------------------------------------------------------
    const CRAVINGS = {
        icecream: { emoji: '🍦', label: 'Ice cream', searchTerm: 'ice cream', time: '17:00', dwell: 30, filters: [
            ['amenity', /^ice_cream$/], ['shop', /^ice_cream$/],
            ['cuisine', /(ice_cream|gelato|frozen_yoghurt|kulfi)/i],
            ['name', /(ice ?cream|gelato|kulfi|creamery|baskin|naturals|amul)/i]
        ] },
        dessert: { emoji: '🍰', label: 'Desserts', searchTerm: 'sweets', time: '17:00', dwell: 30, filters: [
            ['shop', /^(confectionery|pastry|chocolate|bakery)$/],
            ['cuisine', /(dessert|cake|waffle|crepe|sweets|mithai|bakery)/i],
            ['name', /(sweets|mithai|dessert|bakery|cake|patisserie|halwai)/i]
        ] },
        coffee: { emoji: '☕', label: 'Coffee', searchTerm: 'cafe', time: '16:30', dwell: 30, filters: [['amenity', /^cafe$/], ['cuisine', /coffee/i]] },
        pizza: { emoji: '🍕', label: 'Pizza', searchTerm: 'pizza', time: '13:30', dwell: 60, filters: [['cuisine', /pizza/i], ['name', /pizza/i]] },
        burger: { emoji: '🍔', label: 'Burgers', searchTerm: 'burger', time: '13:30', dwell: 60, filters: [['cuisine', /burger/i], ['name', /burger/i]] },
        streetfood: { emoji: '🌮', label: 'Street food', searchTerm: 'chaat', time: '17:30', dwell: 45, filters: [
            ['cuisine', /(street_food|chaat|snack|vada_pav|pani_puri|roll)/i],
            ['name', /(chaat|vada ?pav|pani ?puri|street|rolls?)/i]
        ] },
        biryani: { emoji: '🍛', label: 'Biryani', searchTerm: 'biryani', searchTerms: ['biryani', 'biryani house', 'hyderabadi biryani'], time: '13:30', dwell: 60, filters: [['cuisine', /(biryani|mughlai|hyderabadi)/i], ['name', /(biryani|biriyani)/i]] }
    };

    const crav = { token: 0, layer: null, radius: 3000, spec: null, markers: [] };

    function filtersForTerm(term) {
        const t = String(term || '').replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 30);
        if (t.length < 2) return null;
        return [
            ['name', new RegExp(t.replace(/ +/g, ' ?'), 'i')],
            ['cuisine', new RegExp(t.replace(/ +/g, '_'), 'i')]
        ];
    }

    function getMyLocation() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) return reject(new Error('Geolocation not supported'));
            navigator.geolocation.getCurrentPosition(
                (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
                reject,
                { timeout: 8000, maximumAge: 300000 }
            );
        });
    }

    function clearCraving() {
        crav.token++;
        if (crav.layer && state.map) state.map.removeLayer(crav.layer);
        crav.layer = null;
        crav.markers = [];
        const out = $('craving-results');
        if (out) out.innerHTML = '';
        document.querySelectorAll('.craving-chip.active').forEach((c) => c.classList.remove('active'));
    }

    function fmtDist(km) {
        return km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(1)} km`;
    }

    async function runCraving(spec) {
        crav.spec = spec;
        const token = ++crav.token;
        const out = $('craving-results');
        if (!out) return;
        out.innerHTML = `<div class="craving-msg"><span class="spinner"></span> Looking for ${esc(spec.label.toLowerCase())}…</div>`;

        let center;
        try {
            const where = $('craving-where').value;
            if (where === 'me') center = await getMyLocation();
            else if (where === 'destination' && (state.currentDestination || state.route.stops.length)) {
                const d = state.currentDestination || state.route.stops[state.route.stops.length - 1];
                center = { lat: d.lat, lon: d.lon };
            } else { const c = state.map.getCenter(); center = { lat: c.lat, lon: c.lng }; }
        } catch (e) {
            out.innerHTML = '<div class="craving-msg">Couldn’t get your location. Allow location access, or choose “Around the map centre”.</div>';
            return;
        }

        const fetchCraving = async (radius) => {
            const raced = await raceFirstGood([
                { tag: 'overpass', promise: overpassQuery(buildAroundQuery([{
                    lat: center.lat, lon: center.lon, radius, filters: spec.filters, limit: 60
                }])).then((data) => dedupePlaces(normalizeElements(data), { uniqueNames: true })) },
                { tag: 'nominatim', promise: searchPlacesNearTerms(
                    spec.searchTerms || [spec.searchTerm || spec.label], center, radius, 25) }
            ]);
            return (Array.isArray(raced.value) ? raced.value : [])
                .map((p) => Object.assign(p, { dist: haversineDistance(center.lat, center.lon, p.lat, p.lon) }))
                .sort((a, b) => a.dist - b.dist)
                .slice(0, 12);
        };
        let places;
        try {
            places = await fetchCraving(crav.radius);
            if (token !== crav.token) return;
            // Thin results (e.g. biryani in Jaipur): widen once automatically
            if (places.length < 5 && crav.radius < 10000) {
                const wider = await fetchCraving(10000).catch(() => []);
                if (token !== crav.token) return;
                if (wider.length > places.length) { places = wider; crav.radius = 10000; }
            }
        } catch (e) {
            if (token !== crav.token) return;
            out.innerHTML = '<div class="craving-msg">The map servers are busy right now. <button class="craving-link" data-craving-action="retry">Try again</button></div>';
            return;
        }

        if (crav.layer) state.map.removeLayer(crav.layer);
        crav.layer = L.layerGroup().addTo(state.map);
        crav.markers = [];

        if (!places.length) {
            out.innerHTML = `<div class="craving-msg">No ${esc(spec.label.toLowerCase())} found within ${crav.radius / 1000} km.
        ${crav.radius < 10000 ? '<button class="craving-link" data-craving-action="wider">Search wider (10 km)</button>' : 'Try a wider search or a different craving.'}</div>`;
            return;
        }

        const rows = places.map((p, i) => {
            const marker = L.marker([p.lat, p.lon], {
                icon: L.divIcon({
                    className: 'craving-pin-icon',
                    html: `<div class="craving-pin">${spec.emoji}</div>`,
                    iconSize: [34, 34], iconAnchor: [17, 17]
                })
            }).addTo(crav.layer);
            marker.bindPopup(() => placePopupHTML(p, spec.label), { maxWidth: 280, className: 'enhanced-popup' });
            crav.markers[i] = marker;
            const st = liveStatus(p.tags);
            const dot = st.state === 'open' ? '🟢' : st.state === 'closed' ? '🔴' : '⚪';
            return `<div class="craving-row"><button class="craving-item" data-craving-index="${i}">
        <span class="craving-item-emoji">${spec.emoji}</span>
        <span class="craving-item-body">
          <span class="craving-item-name">${esc(p.name)}</span>
          <span class="craving-item-sub">${fmtDist(p.dist)} away · ${dot} ${esc(st.label)}</span>
        </span></button>
        <button type="button" class="craving-add" data-craving-add="${i}" title="Add to my plan" aria-label="Add ${esc(p.name)} to my plan">➕</button></div>`;
        });
        crav.places = places;
        out.innerHTML = rows.join('') + (crav.radius < 10000 && places.length < 5
            ? '<button class="craving-link" data-craving-action="wider">Few results — search wider (10 km)</button>' : '');

        const group = L.featureGroup ? L.featureGroup(crav.markers) : null;
        if (group && group.getBounds) {
            try { state.map.fitBounds(group.getBounds().pad(0.2), { maxZoom: 16 }); } catch (e) { /* ignore */ }
        }
    }

    function onCravingClick(e) {
        const chip = e.target.closest('[data-craving]');
        if (chip) {
            const c = CRAVINGS[chip.dataset.craving];
            document.querySelectorAll('.craving-chip').forEach((el) => el.classList.toggle('active', el === chip));
            crav.radius = 3000;
            runCraving({ label: c.label, emoji: c.emoji, filters: c.filters, time: c.time, dwell: c.dwell, searchTerm: c.searchTerm, searchTerms: c.searchTerms });
            return;
        }
        const add = e.target.closest('[data-craving-add]');
        if (add && crav.places) {
            const p = crav.places[Number(add.dataset.cravingAdd)];
            const sp = crav.spec || {};
            openAddDialog({
                kind: 'place', title: p.name, lat: p.lat, lon: p.lon, tags: p.tags, venueName: p.name,
                time: sp.time || '13:00', dwell: sp.dwell || 60, emoji: sp.emoji && sp.emoji !== '🔎' ? sp.emoji : '📌'
            });
            return;
        }
        const act = e.target.closest('[data-craving-action]');
        if (act) {
            if (act.dataset.cravingAction === 'wider') crav.radius = 10000;
            if (crav.spec) runCraving(crav.spec);
            return;
        }
        const item = e.target.closest('[data-craving-index]');
        if (item && crav.places) {
            const i = Number(item.dataset.cravingIndex);
            const p = crav.places[i];
            state.map.flyTo([p.lat, p.lon], 17, { duration: 0.8 });
            if (crav.markers[i] && crav.markers[i].openPopup) crav.markers[i].openPopup();
        }
    }

    function runCravingFromText() {
        const input = $('craving-input');
        const filters = filtersForTerm(input.value);
        if (!filters) {
            $('craving-results').innerHTML = '<div class="craving-msg">Type at least 2 letters, e.g. “falooda” or “brownie”.</div>';
            return;
        }
        document.querySelectorAll('.craving-chip').forEach((el) => el.classList.remove('active'));
        crav.radius = 3000;
        runCraving({ label: input.value.trim(), emoji: '🔎', filters, searchTerm: input.value.trim() });
    }

    // ----------------------------------------------------------------------
    // Trip questionnaire
    // ----------------------------------------------------------------------
    let draft = null;

    function modalChips(items, activeFn, attr) {
        return items.map(([key, emoji, label]) =>
            `<button type="button" class="plan-chip${activeFn(key) ? ' active' : ''}" data-${attr}="${key}">${emoji} ${esc(label)}</button>`
        ).join('');
    }

    function renderModalBody() {
        const body = $('plan-modal-body');
        if (!body) return;
        body.innerHTML = `
      <div class="plan-section"><h3>Who’s travelling?</h3>
        <div class="plan-chips">${modalChips(GROUPS, (k) => draft.group === k, 'group')}</div></div>
      <div class="plan-section"><h3>What would you like to cover?</h3>
        <div class="plan-chips">${modalChips(COVER_OPTIONS, (k) => !!draft.cover[k], 'cover')}</div></div>
      <div class="plan-section"><h3>Pace</h3>
        <div class="plan-chips">${modalChips(
            [['relaxed', '🐢', 'Relaxed'], ['balanced', '🚶', 'Balanced'], ['packed', '⚡', 'Packed']],
            (k) => draft.pace === k, 'pace')}</div></div>
      <div class="plan-section plan-row">
        <label>Start time<input type="time" id="plan-start-time" value="${esc(draft.startTime)}"></label>
        <label>Trip starts on<input type="date" id="plan-start-date" value="${esc(draft.startDate)}"></label>
      </div>
      <div class="plan-hint">Trip length: <strong>${state.trip.days} day${state.trip.days > 1 ? 's' : ''}</strong>
        (change it under “Trip Duration”${state.trip.days > MAX_PLAN_DAYS ? `; plans cover the first ${MAX_PLAN_DAYS} days` : ''}).</div>
      <div class="plan-error" id="plan-modal-error" role="alert"></div>`;
    }

    function closeModal() {
        const o = $('plan-overlay');
        if (o) o.remove();
        document.removeEventListener('keydown', onModalKey);
    }

    function onModalKey(e) {
        if (e.key === 'Escape') closeModal();
    }

    function openModal() {
        closeModal();
        draft = loadPrefs();
        const meet0 = meetContext();
        if (meet0 && !state.currentDestination) tripStartISO = meet0.startISO || todayISO();
        draft.startDate = tripStartISO;
        const overlay = document.createElement('div');
        overlay.className = 'plan-overlay';
        overlay.id = 'plan-overlay';
        overlay.innerHTML = `
      <div class="plan-modal" role="dialog" aria-modal="true" aria-labelledby="plan-modal-title">
        <button type="button" class="plan-modal-close" data-m="close" aria-label="Close">✕</button>
        <h2 id="plan-modal-title">Let’s plan your trip</h2>
        <p class="plan-modal-sub">${meetContext() && !state.currentDestination ? `Meet-up plan for ${esc(meetContext().name)}${meetContext().onward ? ' (then onward to ' + esc(meetContext().onward.name) + ')' : ''} — timed together days with real places.` : 'Tell us who’s going and what to cover. We’ll build a timed plan along your route with real drive times.'}</p>
        <div id="plan-modal-body"></div>
        <div class="plan-modal-actions">
          <button type="button" class="btn btn-gradient" data-m="go"><span>✨</span> Plan my trip</button>
          <button type="button" class="plan-skip" data-m="skip">Just show places on the map</button>
        </div>
      </div>`;
        document.body.appendChild(overlay);
        renderModalBody();
        overlay.addEventListener('click', onModalClick);
        overlay.addEventListener('change', (e) => {
            if (e.target.id === 'plan-start-time' && e.target.value) draft.startTime = e.target.value;
            if (e.target.id === 'plan-start-date' && e.target.value) {
                draft.startDate = e.target.value;
                tripStartISO = e.target.value;
                refreshEventsCard();
            }
        });
        document.addEventListener('keydown', onModalKey);
        const first = overlay.querySelector('.plan-chip');
        if (first) first.focus();
    }

    function onModalClick(e) {
        if (e.target.id === 'plan-overlay') return closeModal();
        const g = e.target.closest('[data-group]');
        if (g) {
            draft.group = g.dataset.group;
            draft.cover = coverFromList(GROUP_PRESETS[draft.group]);
            return renderModalBody();
        }
        const c = e.target.closest('[data-cover]');
        if (c) {
            draft.cover[c.dataset.cover] = !draft.cover[c.dataset.cover];
            return renderModalBody();
        }
        const p = e.target.closest('[data-pace]');
        if (p) {
            draft.pace = p.dataset.pace;
            return renderModalBody();
        }
        const m = e.target.closest('[data-m]');
        if (!m) return;
        if (m.dataset.m === 'close') return closeModal();
        if (m.dataset.m === 'skip') {
            closeModal();
            return explorePlaces();
        }
        if (m.dataset.m === 'go') {
            const t = $('plan-start-time');
            const d = $('plan-start-date');
            if (t && t.value) draft.startTime = t.value;
            if (d && d.value) { draft.startDate = d.value; tripStartISO = d.value; refreshEventsCard(); }
            if (!Object.values(draft.cover).some(Boolean)) {
                $('plan-modal-error').textContent = 'Pick at least one thing to cover.';
                return;
            }
            const prefs = JSON.parse(JSON.stringify(draft));
            savePrefs(prefs);
            closeModal();
            startPlanning(prefs);
        }
    }

    function applyCoverToCategories(cover) {
        const cats = new Set();
        Object.keys(cover).filter((k) => cover[k]).forEach((k) => (COVER_TO_CATEGORIES[k] || []).forEach((c) => cats.add(c)));
        state.selectedCategories.clear();
        cats.forEach((c) => state.selectedCategories.add(c));
        document.querySelectorAll('.poi-category').forEach((el) => {
            const on = cats.has(el.dataset.category);
            el.classList.toggle('active', on);
            const input = el.querySelector('input');
            if (input) input.checked = on;
        });
    }

    function openTripPlanner() {
        const meet = meetContext();
        const dest = state.currentDestination || (meet ? { lat: meet.lat, lon: meet.lon, name: meet.name } : null);
        if (dest && window.prefetchDestinationPlaces) {
            window.prefetchDestinationPlaces(dest);
        }
        if (state.route.stops.length === 0 && !state.currentDestination && !meet) {
            alert('Please select a destination first, or turn on Meet-up mode and pick a meeting city.');
            const input = $('destination-search');
            if (input) input.focus();
            return;
        }
        if (meet && !state.currentDestination) {
            tripStartISO = meet.startISO || todayISO();
            state.trip.days = Math.max(1, Math.min(30, meet.days || state.trip.days || 3));
            const dv = $('days-value');
            if (dv) dv.textContent = state.trip.days;
            refreshEventsCard();
        }
        openModal();
    }

    // ----------------------------------------------------------------------
    // Building and showing the plan
    // ----------------------------------------------------------------------
    let tripStartISO = todayISO();
    const EXTRAS_KEY = 'voyage.extras.v1';
    let extras = [];
    try {
        const savedExtras = JSON.parse(localStorage.getItem(EXTRAS_KEY));
        if (savedExtras && Array.isArray(savedExtras.extras)) {
            extras = savedExtras.extras;
            if (savedExtras.tripStartISO) tripStartISO = savedExtras.tripStartISO;
        }
    } catch (e) { /* ignore */ }
    function saveExtras() {
        try { localStorage.setItem(EXTRAS_KEY, JSON.stringify({ extras, tripStartISO, sig: extrasSig })); } catch (e) { /* ignore */ }
    }
    let extraSeq = 0;
    let extrasSig = '';
    try {
        const se = JSON.parse(localStorage.getItem(EXTRAS_KEY));
        if (se && se.sig) extrasSig = se.sig;
        extraSeq = extras.reduce((m, x) => Math.max(m, x.uid || 0), 0);
    } catch (e) { /* ignore */ }
    let plan = null;
    const PLAN_CACHE_KEY = 'voyage.plan.cache.v1';
    function slimTags(tags) {
        const keep = ['name', 'amenity', 'shop', 'tourism', 'leisure', 'cuisine', 'opening_hours', 'website', 'contact:website', 'phone', 'contact:phone'];
        const out = {};
        keep.forEach((k) => { if (tags && tags[k]) out[k] = tags[k]; });
        return out;
    }
    function savePlanCache() {
        if (!plan) return;
        // Keep the payload small (no alternatives, slim tags, downsampled
        // geometry): the full object could exceed the localStorage quota,
        // which silently meant no itinerary restored after reload.
        const strip = (it) => {
            const { marker, slot, alts, ...rest } = it;
            return { ...rest, tags: slimTags(it.tags) };
        };
        const downsample = (coords, max) => {
            if (!Array.isArray(coords) || coords.length <= max) return coords || [];
            const step = Math.ceil(coords.length / max);
            const out = coords.filter((_, i) => i % step === 0);
            if (out[out.length - 1] !== coords[coords.length - 1]) out.push(coords[coords.length - 1]);
            return out;
        };
        const payload = (coordMax) => JSON.stringify({
            t: Date.now(), sig: anchorsSig(),
            anchors: getAnchors().map((a) => ({ lat: a.lat, lon: a.lon, name: a.name || '' })),
            prefs: plan.prefs, warnings: plan.warnings,
            base: plan.base ? { id: plan.base.id, name: plan.base.name, lat: plan.base.lat, lon: plan.base.lon, tags: slimTags(plan.base.tags) } : null,
            days: plan.days.map((d) => ({
                index: d.index, wd: d.wd, items: d.items.map(strip),
                legs: d.legs, coords: coordMax ? downsample(d.coords, coordMax) : d.items.map((i) => [i.lat, i.lon]),
                estimated: d.estimated,
                driveMin: d.driveMin, driveKm: d.driveKm, warnings: d.warnings, notes: d.notes
            }))
        });
        try {
            localStorage.setItem(PLAN_CACHE_KEY, payload(160));
        } catch (e) {
            try { localStorage.setItem(PLAN_CACHE_KEY, payload(0)); } catch (e2) { /* quota: plan still shows this session */ }
        }
    }
    function restorePlanCache() {
        if (plan) return;
        try {
            const saved = JSON.parse(localStorage.getItem(PLAN_CACHE_KEY));
            if (!saved || !saved.days || !saved.days.length) return;
            // Accept the same endpoints even if a middle stop (e.g. Ajmer)
            // was added after planning: Mumbai->Jaipur plan, then Ajmer
            // inserted, must still restore on reload.
            const savedAnchors = (saved.anchors && saved.anchors.length) ? saved.anchors : parseAnchorsSig(saved.sig);
            if (saved.sig !== anchorsSig() && !anchorsEndpointsMatch(savedAnchors, getAnchors())) return;
            if (Date.now() - saved.t > 7 * 24 * 60 * 60 * 1000) return;
            plan = {
                prefs: saved.prefs, ctx: null, days: saved.days, base: saved.base,
                warnings: saved.warnings || [], active: 0, candById: new Map(),
                anchors: savedAnchors
            };
            showPlanPanel();
            renderPlan();
            drawPlan();
        } catch (e) { /* ignore */ }
    }
    let planToken = 0;
    let planning = false;
    let planLayer = null;

    const planBox = () => $('trip-plan');

    function showPlanPanel() {
        const p = $('itinerary-panel');
        if (p) p.style.display = 'block';
    }

    function setPlanProgress(text, step) {
        const box = planBox();
        if (!box) return;
        showPlanPanel();
        const nDays = Math.min(Math.max(1, state.trip.days || 1), MAX_PLAN_DAYS);
        const skeleton = Array.from({ length: Math.min(nDays, 4) }, (_, i) =>
            `<div class="plan-skeleton-row"><span>Day ${i + 1}</span><div class="plan-skeleton-bar"></div></div>`).join('');
        box.innerHTML = `<div class="plan-progress"><span class="spinner"></span>
      <div><strong>Planning your ${nDays}-day trip…</strong><div class="plan-progress-text">${esc(text)}</div></div>
      <div class="plan-steps">Step ${step} of 3</div></div>
      <div class="plan-skeleton" aria-hidden="true">${skeleton}</div>`;
    }

    function setPlanError(message) {
        const box = planBox();
        if (!box) return;
        showPlanPanel();
        box.innerHTML = `<div class="plan-error-card">⚠️ ${esc(message)}
      <div class="plan-header-actions"><button type="button" data-plan-action="retry">Try again</button>
      <button type="button" data-plan-action="edit">✏️ Edit preferences</button></div></div>`;
    }

    async function startPlanning(prefs) {
        if (planning) return;
        applyCoverToCategories(prefs.cover);
        // Sequential, not parallel: running both place queries at once
        // hammered the free Overpass servers and both timed out.
        await runPlan(prefs);
        await explorePlaces().catch((e) => console.error('Explore failed:', e));
    }

    async function runPlan(prefs) {
        const token = ++planToken;
        planning = true;
        try {
            setPlanProgress('Finding places along your route…', 1);
            const ctx = buildContext(prefs);
            let { slotsByDay, queryItems } = planSlots(ctx);
            let cands = [];
            let usedFallback = false;
            // Race both data paths: corridor Overpass (short attempt) vs
            // destination places (usually prefetched, so instant). First
            // real places win — Explore no longer waits ~60s to fail over.
            const dest = ctx.anchors[ctx.anchors.length - 1];
            const cats = new Set();
            slotsByDay.forEach((slots) => slots.forEach((s) => s.cats.forEach((c) => cats.add(c))));
            if (prefs.cover && prefs.cover.stay) cats.add('hotel');
            const raced = await raceFirstGood([
                { tag: 'overpass', promise: overpassQuery(buildAroundQuery(queryItems))
                    .then((data) => dedupePlaces(normalizeElements(data), { uniqueNames: true })) },
                { tag: 'fallback', promise: fetchCategoryPlacesFallback(dest, Array.from(cats), 8000) }
            ]);
            if (token !== planToken) return;
            if (raced.tag === 'fallback') {
                usedFallback = ctx.mode === 'corridor';
                ctx.mode = 'local';
                ctx.planAtDestination = true;
                slotsByDay = planSlots(ctx).slotsByDay;
            }
            cands = raced.value || [];
            if (!cands.length) {
                setPlanError('No places were found near your route. The free map servers may be busy, or the area has little data. Please try again.');
                return;
            }

            setPlanProgress('Choosing the best open places for each time of day…', 2);
            const assembled = assignPlan(ctx, slotsByDay, cands);
            if (extrasSig && extrasSig !== anchorsSig()) extras = []; // route changed: old additions no longer apply
            extras.forEach((ex) => insertExtra(assembled.days[Math.min(ex.dayIndex, assembled.days.length - 1)], ex));
            renderExtras();

            const warnings = [];
            if (usedFallback) warnings.push('This plan is centred on your destination for speed. Tap Try again later for places along the whole route.');
            if (ctx.travelDayNote) warnings.push(ctx.travelDayNote);
            if (ctx.requestedDays > MAX_PLAN_DAYS) {
                warnings.push(`Your trip is ${ctx.requestedDays} days; the plan covers the first ${MAX_PLAN_DAYS}.`);
            }
            plan = {
                prefs, ctx, days: assembled.days, base: assembled.base, warnings, active: 0,
                candById: new Map(cands.map((c) => [c.id, c])),
                anchors: ctx.anchors.map((a) => ({ lat: a.lat, lon: a.lon, name: a.name || '' }))
            };
            // Show the itinerary NOW with estimated legs; real OSRM drive
            // times fill in right after (labelled estimated until then).
            assembled.days.forEach((day) => {
                const pts = day.items.map((i) => [i.lat, i.lon]);
                const est = estimateLegs(pts);
                day.legs = est.legs; day.coords = est.coords; day.estimated = true;
                computeTimeline(day.items, day.legs, timeToMin(prefs.startTime));
                annotateStatuses(day);
                day.driveMin = est.legs.reduce((a, l) => a + l.min, 0);
                day.driveKm = est.legs.reduce((a, l) => a + l.km, 0);
                day.warnings = [];
            });
            showPlanPanel();
            renderPlan();
            drawPlan();
            focusDay(0, false);
            const box = planBox();
            if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
            savePlanCache();
            // Real drive times, all days in parallel, then one re-render
            await Promise.all(assembled.days.map((day) => refreshDay(day, prefs).catch(() => {})));
            if (token !== planToken) return;
            renderPlan();
            drawPlan();
            focusDay(plan.active, false);
            savePlanCache();
        } catch (e) {
            console.error('Planning failed:', e);
            if (token === planToken) setPlanError('We couldn’t reach the live place data. Please check your connection and try again.');
        } finally {
            if (token === planToken) planning = false;
        }
    }

    function legHTML(leg) {
        if (!leg) return '';
        return `<div class="plan-leg"><span>🚗</span> ${fmtDur(leg.min)} · ${fmtKm(leg.km)}${leg.est ? ' <em>(estimated)</em>' : ''}</div>`;
    }

    function itemHTML(day, it, i, pinLabel) {
        const color = DAY_COLORS[day.index % DAY_COLORS.length];
        const d = day.index;
        if (it.kind === 'start' || it.kind === 'end') {
            const time = it.kind === 'start' ? fmtClock(it.depart) : fmtClock(it.arrive);
            return `<div class="plan-item plan-item-edge">
        <div class="plan-time">${time}</div>
        <div class="plan-pin" style="background:${color}">${it.emoji}</div>
        <div class="plan-body"><div class="plan-title">${esc(it.label)}: ${esc(it.name)}</div></div></div>`;
        }
        const sub = [it.label, cuisineLabel(it.tags), it.venue].filter(Boolean).join(' · ');
        const st = it.status || { state: 'unknown', label: '' };
        const dot = st.state === 'open' ? '🟢' : st.state === 'closed' ? '🔴' : st.state === 'event' ? '🎫' : '⚪';
        return `<div class="plan-item">
      <div class="plan-time">${fmtClock(it.begin)}</div>
      <div class="plan-pin" style="background:${color}">${pinLabel}</div>
      <div class="plan-body">
        <button type="button" class="plan-title plan-title-btn" data-plan-action="focus" data-day="${d}" data-idx="${i}">${it.emoji} ${esc(it.name)}</button>
        <div class="plan-sub">${esc(sub)}${it.dwell ? ` · stay ~${it.dwell} min` : ''}${it.wait >= 15 ? ` · ${Math.round(it.wait)} min spare` : ''}</div>
        <div class="plan-status ${st.state}">${dot} ${esc(st.label)}</div>
        <div class="plan-actions">
          <a href="${esc(gmapsPlaceUrl(it))}" target="_blank" rel="noopener noreferrer">🗺️ Google Maps</a>
          ${it.alts && it.alts.length ? `<button type="button" data-plan-action="swap" data-day="${d}" data-idx="${i}">🔄 Swap</button>` : ''}
          <button type="button" data-plan-action="remove" data-day="${d}" data-idx="${i}">✕ Remove</button>
        </div>
      </div></div>`;
    }

    function dayHTML(day) {
        const stops = day.items.filter((i) => i.kind === 'stop').length;
        let html = `<div class="plan-day-summary"><span class="plan-meta-chunk">🚗 ${fmtDur(day.driveMin)} local driving</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">${fmtKm(day.driveKm)} in-city</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">${stops} stop${stops === 1 ? '' : 's'}</span>${day.estimated ? '<span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">times estimated</span>' : ''}</div>`;
        let n = 0;
        day.items.forEach((it, i) => {
            if (i > 0) html += legHTML(it.legBefore);
            if (it.kind === 'stop') n++;
            html += itemHTML(day, it, i, it.kind === 'stop' ? n : '');
        });
        (day.notes || []).forEach((t) => { html += `<div class="plan-note">ℹ️ ${esc(t)}</div>`; });
        return html;
    }

    function renderPlan() {
        const box = planBox();
        if (!box) return;
        if (!plan) { box.innerHTML = ''; return; }
        const { days, prefs } = plan;
        const group = GROUPS.find((g) => g[0] === prefs.group);
        const totalMin = days.reduce((a, d) => a + d.driveMin, 0);
        const totalKm = days.reduce((a, d) => a + d.driveKm, 0);
        const warnings = plan.warnings.concat(...days.map((d) => d.warnings || []));
        const base = plan.base ? `<div class="plan-note">🏨 Suggested base for your stay: <strong>${esc(plan.base.name)}</strong></div>` : '';

        box.innerHTML = `
      <div class="plan-header">
        <div>
          <div class="plan-title-main">🗓️ Your ${days.length}-day plan</div>
          <div class="plan-meta"><span class="plan-meta-chunk">${group ? group[1] + ' ' + esc(group[2]) : ''}</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">${esc(prefs.pace)} pace</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">from ${fmtClock(timeToMin(prefs.startTime))}</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">🚗 ${fmtDur(totalMin)} local driving</span><span class="plan-meta-sep"> · </span><span class="plan-meta-chunk">${fmtKm(totalKm)} in-city</span></div>
        </div>
        <div class="plan-header-actions">
          <button type="button" data-plan-action="add">➕ Add</button>
          <button type="button" data-plan-action="edit">✏️ Edit</button>
          <button type="button" data-plan-action="copy">📋 Copy</button>
        </div>
      </div>
      <div class="plan-tabs">${days.map((d, i) =>
          `<button type="button" class="plan-tab${i === plan.active ? ' active' : ''}" data-plan-action="tab" data-day="${i}" style="--tab-color:${DAY_COLORS[i % DAY_COLORS.length]}">Day ${i + 1}</button>`).join('')}</div>
      <div class="plan-day">${dayHTML(days[plan.active])}</div>
      ${base}
      ${warnings.map((w) => `<div class="plan-warning">⚠️ ${esc(w)}</div>`).join('')}
      ${warnings.length?'<button type="button" class="fix-warnings-btn" data-plan-action="fix-warnings">✨ Fix warnings — drop closed / too-late stops</button>':''}
      <div class="plan-footnote">Drive times are typical road estimates (no live traffic). Places and hours come from OpenStreetMap, so ratings aren’t shown; use 🗺️ Google Maps for reviews, and call ahead for important bookings.</div>`;
    }

    // ----- map drawing -----
    function clearPlanLayer() {
        if (planLayer && state.map) state.map.removeLayer(planLayer);
        planLayer = null;
    }

    function drawPlan() {
        clearPlanLayer();
        if (!plan || !state.map) return;
        planLayer = L.layerGroup().addTo(state.map);
        plan.lines = [];
        plan.days.forEach((day) => {
            const color = DAY_COLORS[day.index % DAY_COLORS.length];
            const coords = day.coords.length ? day.coords : day.items.map((i) => [i.lat, i.lon]);
            plan.lines[day.index] = L.polyline(coords, {
                color, weight: 5, opacity: day.index === plan.active ? 0.9 : 0.25
            }).addTo(planLayer);
            let n = 0;
            day.items.forEach((it) => {
                if (it.kind === 'stop') n++;
                const label = it.kind === 'stop' ? n : it.emoji;
                const marker = L.marker([it.lat, it.lon], {
                    icon: L.divIcon({
                        className: 'plan-pin-icon',
                        html: `<div class="plan-pin-map" style="background:${color}">${label}</div>`,
                        iconSize: [28, 28], iconAnchor: [14, 14]
                    })
                }).addTo(planLayer);
                marker.bindPopup(
                    () => placePopupHTML(it, [it.label, cuisineLabel(it.tags)].filter(Boolean).join(' · ')),
                    { maxWidth: 280, className: 'enhanced-popup' }
                );
                it.marker = marker;
            });
        });
    }

    function focusDay(i, fit = true) {
        if (!plan) return;
        plan.active = i;
        (plan.lines || []).forEach((line, idx) => {
            if (line && line.setStyle) line.setStyle({ opacity: idx === i ? 0.9 : 0.25 });
        });
        const line = plan.lines && plan.lines[i];
        if (fit && line && line.getBounds) {
            try { state.map.fitBounds(line.getBounds().pad(0.15)); } catch (e) { /* ignore */ }
        }
    }

    async function refreshAndRender(d) {
        const box = planBox();
        box.classList.add('busy');
        try {
            await refreshDay(plan.days[d], plan.prefs);
        } finally {
            box.classList.remove('busy');
        }
        renderPlan();
        drawPlan();
        focusDay(plan.active, false);
        savePlanCache();
    }

    async function swapItem(d, i) {
        const item = plan.days[d].items[i];
        const inUse = new Set();
        plan.days.forEach((day) => day.items.forEach((x) => x.id && inUse.add(x.id)));
        const nextId = item.alts.find((id) => !inUse.has(id) && plan.candById.has(id));
        if (!nextId) return;
        const old = item.id;
        const c = plan.candById.get(nextId);
        Object.assign(item, { id: c.id, name: c.name, lat: c.lat, lon: c.lon, tags: c.tags });
        item.alts = item.alts.filter((x) => x !== nextId).concat(old);
        await refreshAndRender(d);
    }

    async function removeItem(d, i) {
        const gone = plan.days[d].items[i];
        if (gone && gone.extraUid) {
            extras = extras.filter((x) => x.uid !== gone.extraUid);
            renderExtras();
        }
        plan.days[d].items.splice(i, 1);
        await refreshAndRender(d);
    }

    function planAsText() {
        const lines = ['Voyage trip plan'];
        plan.days.forEach((day, di) => {
            lines.push('', `Day ${di + 1}`);
            day.items.forEach((it, i) => {
                if (i > 0 && it.legBefore) lines.push(`   ↳ ${fmtDur(it.legBefore.min)} · ${fmtKm(it.legBefore.km)} drive`);
                const time = it.kind === 'start' ? it.depart : it.kind === 'end' ? it.arrive : it.begin;
                lines.push(`${fmtClock(time)}  ${it.emoji} ${it.name}${it.kind === 'stop' ? ` (${it.label})` : ''}`);
            });
        });
        return lines.join('\n');
    }

    async function copyPlan(btn) {
        const text = planAsText();
        try {
            await navigator.clipboard.writeText(text);
        } catch (e) {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (err) { /* ignore */ }
            ta.remove();
        }
        const old = btn.textContent;
        btn.textContent = '✅ Copied';
        setTimeout(() => { btn.textContent = old; }, 1500);
    }

    function onPlanClick(e) {
        const btn = e.target.closest('[data-plan-action]');
        if (!btn) return;
        const act = btn.dataset.planAction;
        const d = Number(btn.dataset.day);
        const i = Number(btn.dataset.idx);
        if (act === 'edit') return openModal();
        if (act === 'add') return openAddDialog({ kind: 'event', title: '' });
        if (act === 'retry') return startPlanning(loadPrefs());
        if (!plan) return;
        if (act === 'tab') { focusDay(d); renderPlan(); }
        else if (act === 'copy') copyPlan(btn);
        else if (act === 'swap') swapItem(d, i);
        else if (act === 'remove') removeItem(d, i);
        else if (act === 'fix-warnings') { plan.days.forEach(day=>{ day.items=day.items.filter(it=>it.kind!=='stop'||it.overnight||(!(it.status&&it.status.state==='closed') && (it.depart||0)<=23*60+30)); }); Promise.all(plan.days.map(day=>refreshDay(day,plan.prefs))).then(()=>{renderPlan();drawPlan();savePlanCache();}); }
        else if (act === 'focus') {
            const it = plan.days[d].items[i];
            state.map.flyTo([it.lat, it.lon], 16, { duration: 0.8 });
            if (it.marker && it.marker.openPopup) it.marker.openPopup();
        }
    }

    // ----------------------------------------------------------------------
    // Events, your own stops and specific places
    // ----------------------------------------------------------------------
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function isoOf(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function dayDate(i, iso) {
        const d = new Date(`${iso || tripStartISO}T12:00:00`);
        d.setDate(d.getDate() + i);
        return d;
    }

    function fmtDate(d) {
        return `${DAY_LONG[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    }

    function tripDayCount() {
        return plan ? plan.days.length : Math.min(Math.max(1, state.trip.days || 1), MAX_PLAN_DAYS);
    }

    function tripRangeText() {
        const ctx = eventsContext();
        const n = ctx ? ctx.days : tripDayCount();
        const a = dayDate(0, ctx ? ctx.startISO : undefined);
        const b = dayDate(n - 1, ctx ? ctx.startISO : undefined);
        const sa = `${a.getDate()} ${MONTHS[a.getMonth()]}`;
        const sb = `${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
        return n === 1 ? `${sa} ${a.getFullYear()}` : `${sa} – ${sb}`;
    }

    function eventsContext() {
        const meet = window.VoyageMeet && window.VoyageMeet.context
            ? window.VoyageMeet.context() : null;
        if (meet) {
            return {
                lat: meet.lat, lon: meet.lon, name: meet.name,
                startISO: meet.startISO || tripStartISO,
                days: Math.max(1, Math.min(30, meet.days || tripDayCount())),
                meetup: true
            };
        }
        const dest = destInfoRaw();
        return dest ? { ...dest, startISO: tripStartISO, days: tripDayCount(), meetup: false } : null;
    }

    function destInfo() {
        const meet = window.VoyageMeet && window.VoyageMeet.context
            ? window.VoyageMeet.context() : null;
        if (meet) return { lat: meet.lat, lon: meet.lon, name: meet.name };
        return destInfoRaw();
    }

    function destInfoRaw() {
        const a = getAnchors();
        // A lone origin stop is not a destination yet; destination-only
        // trips carry currentDestination, routed trips have 2+ anchors.
        const d = state.currentDestination
            ? (a.length ? a[a.length - 1] : state.currentDestination)
            : (a.length >= 2 ? a[a.length - 1] : null);
        if (!d) return null;
        let name = String(d.name || '').split(',')[0].trim();
        if (!name || /^(stop|starting point|unknown location)$/i.test(name)) {
            name = String((state.currentDestination && state.currentDestination.name) || '').split(',')[0].trim();
        }
        if (!name || /^(stop|starting point|unknown location)$/i.test(name)) {
            const input = $('destination-search');
            name = input ? input.value.trim() : '';
        }
        return { lat: d.lat, lon: d.lon, name: name || 'your destination' };
    }

    function anchorsSig() {
        return getAnchors().map((a) => `${a.lat.toFixed(3)},${a.lon.toFixed(3)}`).join('|');
    }

    function parseAnchorsSig(sig) {
        if (!sig) return [];
        return String(sig).split('|').map((part) => {
            const [lat, lon] = part.split(',').map(Number);
            return { lat, lon };
        }).filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lon));
    }

    function anchorsEndpointsMatch(a, b) {
        if (!a || !b || !a.length || !b.length) return false;
        const close = (x, y) => Math.abs(x.lat - y.lat) < 0.02 && Math.abs(x.lon - y.lon) < 0.02;
        return close(a[0], b[0]) && close(a[a.length - 1], b[b.length - 1]);
    }

    let evList = [];
    let venueList = [];
    let placeList = [];
    let evCache = new Map();
    let venueCache = new Map();
    let venuesLoaded = false;
    let festivalsLoaded = false;
    let eventsKey = '';
    let eventsRefreshTimer = null;
    let venuesSeq = 0;
    let festivalsSeq = 0;
    let listingList = [];
    let listingsLoaded = false;
    let listingsSeq = 0;
    function eventsDestKey() {
        const ctx = eventsContext();
        if (!ctx) return '';
        return `${ctx.lat.toFixed(2)},${ctx.lon.toFixed(2)}|${ctx.startISO}|${ctx.days}|${eventCat}`;
    }
    // Destination/dates changed: never leave the previous city's venues or
    // festivals on screen. Invalidate immediately, then (debounced, cached)
    // re-run only the blocks the user had actually loaded.
    function scheduleEventsRefresh() {
        const key = eventsDestKey();
        if (key === eventsKey) return;
        const hadKey = eventsKey;
        eventsKey = key;
        if (!hadKey && !venuesLoaded && !festivalsLoaded && !listingsLoaded) return;
        venuesSeq++; festivalsSeq++; listingsSeq++;
        evList = []; venueList = []; placeList = []; listingList = [];
        setBlock('place-results', '');
        setBlock('group-search-results', '');
        if (!key) {
            venuesLoaded = false; festivalsLoaded = false; listingsLoaded = false;
            setBlock('events-results', '');
            setBlock('venues-results', '');
            setBlock('listings-results', '');
            return;
        }
        const dest = destInfo();
        if (festivalsLoaded) setBlock('events-results', `<div class="craving-msg"><span class="spinner"></span> Checking what’s on in ${esc(dest.name)}…</div>`);
        if (venuesLoaded) setBlock('venues-results', `<div class="craving-msg"><span class="spinner"></span> Finding venues near ${esc(dest.name)}…</div>`);
        if (listingsLoaded) setBlock('listings-results', `<div class="craving-msg"><span class="spinner"></span> Finding real listings in ${esc(dest.name)}…</div>`);
        clearTimeout(eventsRefreshTimer);
        eventsRefreshTimer = setTimeout(() => {
            if (eventsDestKey() !== key) return;
            if (festivalsLoaded) findFestivals();
            if (venuesLoaded) findVenues();
            if (listingsLoaded) findListings();
        }, 600);
    }

    function setBlock(id, html) {
        const el = $(id);
        if (el) el.innerHTML = html;
    }

    function renderEventLinks() {
        const box = $('events-links');
        const intro = $('events-intro');
        if (!box || !intro) return;
        const dest = destInfo();
        if (!dest) {
            box.innerHTML = '';
            intro.textContent = 'Choose a destination and we’ll help you find concerts, exhibitions and festivals on your dates.';
            return;
        }
        const range = tripRangeText();
        intro.innerHTML = `Heading to <strong>${esc(dest.name)}</strong> on <strong>${esc(range)}</strong>? See what’s on:`;
        const url = (what) => `https://www.google.com/search?q=${encodeURIComponent(`${what} in ${dest.name} ${range}`)}`;
        const links = [
            ['🎵', 'Concerts', 'concerts'], ['🎨', 'Art & exhibitions', 'art exhibitions biennale'],
            ['🎪', 'Festivals & fairs', 'festivals fairs'], ['🎭', 'Theatre & comedy', 'theatre comedy shows'],
            ['🍴', 'Food festivals', 'food festival'], ['🎟️', 'BookMyShow', 'BookMyShow events'], ['⚽', 'Sports', 'sports matches']
        ];
        box.innerHTML = links.map(([e, l, w]) =>
            `<a class="events-link" href="${esc(url(w))}" target="_blank" rel="noopener noreferrer">${e} ${esc(l)}</a>`).join('');
    }

    function renderExtras() {
        const wrap = $('events-extras-wrap');
        const box = $('events-extras');
        if (!box || !wrap) return;
        wrap.style.display = extras.length ? '' : 'none';
        const iso = plan ? plan.prefs.startDate : tripStartISO;
        box.innerHTML = extras.map((ex) => `<div class="ev-row"><div class="ev-main">
        <div class="ev-name">${ex.emoji} ${esc(ex.title)}</div>
        <div class="ev-sub">Day ${ex.dayIndex + 1} · ${esc(fmtDate(dayDate(ex.dayIndex, iso)))} · ${fmtClock(ex.startMin)} · ${fmtDur(ex.dwell)}</div></div>
        <button type="button" class="craving-link" data-extra-remove="${ex.uid}">Remove</button></div>`).join('');
    }

    function refreshEventsCard() {
        const ctx = eventsContext();
        if (ctx && ctx.meetup && ctx.startISO) tripStartISO = ctx.startISO;
        const start = $('events-start');
        if (start && start.value !== tripStartISO) start.value = tripStartISO;
        renderEventLinks();
        renderExtras();
        scheduleEventsRefresh();
    }

    // ---- festivals & fairs (community data from Wikidata; best effort) ----
    async function fetchWikidataEvents(dest, startISO, endISO) {
        const key = `${dest.lat.toFixed(2)},${dest.lon.toFixed(2)},${startISO},${endISO}`;
        if (evCache.has(key)) return evCache.get(key);
        const query = `SELECT DISTINCT ?e ?eLabel ?start ?end ?placeLabel ?coord ?site WHERE {
  SERVICE wikibase:around {
    ?place wdt:P625 ?coord .
    bd:serviceParam wikibase:center "Point(${dest.lon} ${dest.lat})"^^geo:wktLiteral .
    bd:serviceParam wikibase:radius "40" .
  }
  ?e wdt:P276 ?place .
  ?e wdt:P580 ?start .
  OPTIONAL { ?e wdt:P582 ?end . }
  FILTER(?start <= "${endISO}T23:59:59Z"^^xsd:dateTime)
  FILTER(COALESCE(?end, ?start) >= "${startISO}T00:00:00Z"^^xsd:dateTime)
  OPTIONAL { ?e wdt:P856 ?site . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
} LIMIT 40`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        try {
            const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, {
                signal: ctrl.signal, headers: { Accept: 'application/sparql-results+json' }
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const seen = new Set();
            const list = [];
            ((data.results && data.results.bindings) || []).forEach((b) => {
                const id = b.e && b.e.value ? b.e.value.split('/').pop() : '';
                const name = b.eLabel && b.eLabel.value;
                if (!id || !name || /^Q\d+$/.test(name) || seen.has(id)) return;
                seen.add(id);
                const pt = b.coord && /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord.value);
                const startISO2 = b.start.value.slice(0, 10);
                list.push({
                    id, name, startISO: startISO2,
                    endISO: (b.end && b.end.value ? b.end.value : b.start.value).slice(0, 10),
                    place: b.placeLabel && !/^Q\d+$/.test(b.placeLabel.value) ? b.placeLabel.value : '',
                    lat: pt ? Number(pt[2]) : null, lon: pt ? Number(pt[1]) : null,
                    site: b.site ? safeUrl(b.site.value) : ''
                });
            });
            list.sort((a, b) => a.startISO.localeCompare(b.startISO));
            evCache.set(key, list);
            return list;
        } finally {
            clearTimeout(timer);
        }
    }

    function fmtDateRange(a, b) {
        const da = new Date(`${a}T12:00:00`);
        const db = new Date(`${b}T12:00:00`);
        const sa = `${da.getDate()} ${MONTHS[da.getMonth()]}`;
        return a === b ? sa : `${sa} – ${db.getDate()} ${MONTHS[db.getMonth()]}`;
    }

    async function findFestivals() {
        const dest = destInfo();
        if (!dest) { setBlock('events-results', '<div class="craving-msg">Choose a destination first.</div>'); return; }
        festivalsLoaded = true;
        eventsKey = eventsDestKey();
        const seq = ++festivalsSeq;
        const key = eventsKey;
        const ctx = eventsContext();
        const n = ctx ? ctx.days : tripDayCount();
        const startISO = ctx ? ctx.startISO : tripStartISO;
        setBlock('events-results', '<div class="craving-msg"><span class="spinner"></span> Checking community event data…</div>');
        try {
            const list = await fetchWikidataEvents(dest, startISO, isoOf(dayDate(n - 1, startISO)));
            if (seq !== festivalsSeq || eventsDestKey() !== key) return; // stale city/dates
            evList = list;
        } catch (e) {
            if (seq !== festivalsSeq || eventsDestKey() !== key) return;
            setBlock('events-results', '<div class="craving-msg">Couldn’t reach the event data just now. Use the search links above instead.</div>');
            return;
        }
        if (!evList.length) {
            setBlock('events-results', `<div class="craving-msg">No major festivals or fairs are listed for these dates. That doesn’t mean nothing is on: community data covers mostly big recurring events, so try the search links above.</div>`);
            return;
        }
        setBlock('events-results', evList.map((ev, i) => `<div class="ev-row"><div class="ev-main">
        <div class="ev-name">🎪 ${esc(ev.name)}</div>
        <div class="ev-sub">${esc(fmtDateRange(ev.startISO, ev.endISO))}${ev.place ? ' · ' + esc(ev.place) : ''}</div></div>
        <div class="ev-actions"><a href="${esc(ev.site || 'https://www.wikidata.org/wiki/' + ev.id)}" target="_blank" rel="noopener noreferrer" title="More info">ℹ️</a>
        <button type="button" data-ev-add="${i}">➕ Add to itinerary</button></div></div>`).join('') +
            '<div class="ev-foot">Source: Wikidata (community-edited, may be incomplete). Check dates and tickets before you go.</div>');
    }

    // ---- real event listings via optional backend (api/events.js) ----
    // No backend configured = honest fallback message, never fake listings.
    function eventsApiUrl() {
        let saved = '';
        try { saved = localStorage.getItem('voyage.eventsApiUrl') || ''; } catch (e) { /* ignore */ }
        const url = String(saved || window.VOYAGE_EVENTS_API_URL || '').trim();
        return /^https?:\/\//i.test(url) ? url.replace(/\/+$/, '') : '';
    }

    async function findListings(cat) {
        if (cat) eventCat = cat;
        const ctx = eventsContext();
        if (!ctx) { setBlock('listings-results', '<div class="craving-msg">Choose a destination or meeting city first.</div>'); return; }
        listingsLoaded = true;
        eventsKey = eventsDestKey();
        const seq = ++listingsSeq;
        const key = eventsKey;
        const stale = () => seq !== listingsSeq || eventsDestKey() !== key;
        const api = eventsApiUrl();
        if (!api) {
            setBlock('listings-results', '<div class="craving-msg">Real dated listings need the small events backend switched on (see “Events listings backend” below and EVENTS_BACKEND.md in the repo). Until then, use the real venues + date-aware search links — Voyage won’t invent listings.</div>');
            return;
        }
        setBlock('listings-results', `<div class="craving-msg"><span class="spinner"></span> Finding real listings in ${esc(ctx.name)}…</div>`);
        const endISO = isoOf(dayDate(ctx.days - 1, ctx.startISO));
        const params = new URLSearchParams({
            city: ctx.name, lat: String(ctx.lat), lon: String(ctx.lon),
            start: ctx.startISO, end: endISO, category: eventCat, limit: '20'
        });
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 15000);
            const res = await fetch(`${api}?${params}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
            clearTimeout(timer);
            const body = await res.json().catch(() => null);
            if (stale()) return;
            if (!res.ok || !body || !body.ok) {
                const msg = body && body.error === 'events_backend_not_configured'
                    ? 'The events backend is deployed but has no provider key yet. Add the key as an env var (EVENTS_BACKEND.md), then try again.'
                    : 'Couldn’t reach the events listings backend just now. Venues + search links below still work.';
                setBlock('listings-results', `<div class="craving-msg">${esc(msg)}</div>`);
                return;
            }
            listingList = Array.isArray(body.events) ? body.events : [];
        } catch (e) {
            if (stale()) return;
            setBlock('listings-results', '<div class="craving-msg">Couldn’t reach the events listings backend just now. Venues + search links below still work.</div>');
            return;
        }
        if (!listingList.length) {
            setBlock('listings-results', `<div class="craving-msg">No real listings found in ${esc(ctx.name)} for these dates from the configured source. That doesn’t mean nothing is on — try the venues and search links below.</div>`);
            return;
        }
        setBlock('listings-results', listingList.map((ev, i) => {
            const when = ev.display || (ev.start ? String(ev.start).slice(0, 16).replace('T', ' · ') : '');
            const img = safeUrl(ev.image) ? `<img class="listing-img" src="${esc(ev.image)}" alt="" loading="lazy">` : '';
            const ticket = safeUrl(ev.ticketUrl || ev.url);
            return `<div class="ev-row"><div class="ev-main">${img}
            <div class="ev-name">🎟️ ${esc(ev.title)}</div>
            <div class="ev-sub">${esc(when)}${ev.venue ? ' · ' + esc(ev.venue) : ''}${ev.priceLabel ? ' · ' + esc(ev.priceLabel) : ''} · via ${esc(ev.source || 'events backend')}</div></div>
            <div class="ev-actions">${ticket ? `<a href="${esc(ticket)}" target="_blank" rel="noopener noreferrer">🎟️ Tickets</a>` : ''}
            <button type="button" data-listing-add="${i}">➕ Add to itinerary</button></div></div>`;
        }).join('') + '<div class="ev-foot">Real listings from the configured events source. Check date, venue and tickets on the listing page before you go.</div>');
    }

    // ---- venues: theatres, concert halls, galleries, stadiums (OpenStreetMap) ----
    const VENUE_FILTERS = [
        ['amenity', /^(theatre|arts_centre|events_venue|concert_hall|music_venue)$/],
        ['tourism', /^(gallery|museum)$/],
        ['leisure', /^(stadium|sports_centre)$/]
    ];
    // Category chips -> real OSM venue filters + Nominatim fallback terms.
    // 'festivals' uses Wikidata listings; 'food' is search-links only (no
    // honest no-key food-event listings exist), so it shows venues to eat
    // near plus the date-aware links above.
    const EVENT_CATS = {
        all: { filters: VENUE_FILTERS, terms: ['theatre', 'art gallery', 'museum', 'stadium'], label: 'venues' },
        concerts: { filters: [['amenity', /^(concert_hall|events_venue|music_venue|theatre|arts_centre)$/]], terms: ['concert hall', 'theatre'], label: 'concert venues' },
        art: { filters: [['tourism', /^(gallery|museum)$/], ['amenity', /^arts_centre$/]], terms: ['art gallery', 'museum'], label: 'galleries & museums' },
        theatre: { filters: [['amenity', /^(theatre|arts_centre)$/]], terms: ['theatre'], label: 'theatres' },
        sports: { filters: [['leisure', /^(stadium|sports_centre)$/]], terms: ['stadium'], label: 'stadiums' },
        food: { filters: [['amenity', /^(marketplace|food_court)$/]], terms: ['food court', 'market'], label: 'food spots' }
    };
    let eventCat = 'all';

    function venueType(tags) {
        if (tags.amenity === 'theatre') return '🎭 Theatre';
        if (tags.amenity === 'arts_centre') return '🎨 Arts centre';
        if (['events_venue', 'concert_hall', 'music_venue'].includes(tags.amenity)) return '🎵 Venue';
        if (tags.tourism === 'gallery') return '🖼️ Gallery';
        if (tags.tourism === 'museum') return '🏛️ Museum';
        if (tags.leisure === 'stadium' || tags.leisure === 'sports_centre') return '🏟️ Stadium';
        if (tags.amenity === 'marketplace' || tags.amenity === 'food_court') return '🍴 Food spot';
        return '📍 Venue';
    }

    // Collapse near-duplicates like "Albert Hall" / "Albert Hall Museum"
    // (same place, two OSM entries): similar names within ~200m keep the
    // richer/longer-named entry. Distinct venues in one complex survive
    // because their names are not token-subsets of each other.
    function venueNameTokens(name) {
        return new Set(String(name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
            .split(/\s+/).filter((w) => w && !['the', 'of', 'and'].includes(w)));
    }
    function dedupeVenues(list) {
        const out = [];
        const score = (p) => Object.keys(p.tags || {}).length * 10 + String(p.name || '').length;
        for (const p of list || []) {
            const toks = venueNameTokens(p.name);
            const idx = out.findIndex((q) => {
                if (haversineDistance(p.lat, p.lon, q.lat, q.lon) > 0.2) return false;
                const qt = venueNameTokens(q.name);
                const subset = (a, b) => [...a].every((w) => b.has(w));
                return subset(toks, qt) || subset(qt, toks);
            });
            if (idx < 0) out.push(p);
            else if (score(p) > score(out[idx])) out[idx] = Object.assign({}, p, { dist: out[idx].dist });
        }
        return out;
    }
    // Round-robin by venue type so "All" is not 12 museums: nearest of each
    // type first, then next-nearest, until the limit.
    function balanceVenues(list, limit) {
        const byType = new Map();
        [...list].sort((a, b) => a.dist - b.dist).forEach((v) => {
            const t = venueType(v.tags || {});
            if (!byType.has(t)) byType.set(t, []);
            byType.get(t).push(v);
        });
        const queues = [...byType.values()];
        const out = [];
        while (out.length < limit && queues.some((q) => q.length)) {
            for (const q of queues) {
                if (q.length && out.length < limit) out.push(q.shift());
            }
        }
        return out;
    }

    async function findVenues(cat) {
        if (cat && EVENT_CATS[cat]) eventCat = cat;
        const spec = EVENT_CATS[eventCat] || EVENT_CATS.all;
        const dest = destInfo();
        if (!dest) { setBlock('venues-results', '<div class="craving-msg">Choose a destination first.</div>'); return; }
        venuesLoaded = true;
        eventsKey = eventsDestKey();
        const seq = ++venuesSeq;
        const key = eventsKey;
        const stale = () => seq !== venuesSeq || eventsDestKey() !== key;
        const cacheKey = `${dest.lat.toFixed(2)},${dest.lon.toFixed(2)}|${eventCat}`;
        const finish = (list) => balanceVenues(dedupeVenues(dedupePlaces(list)
            .map((p) => Object.assign({}, p, { dist: haversineDistance(dest.lat, dest.lon, p.lat, p.lon) }))
            .filter((p) => p.dist <= 20)), 12);
        if (venueCache.has(cacheKey)) {
            venueList = venueCache.get(cacheKey);
        } else {
            setBlock('venues-results', `<div class="craving-msg"><span class="spinner"></span> Finding ${esc(spec.label)} near ${esc(dest.name)}…</div>`);
            let list = null;
            try {
                const data = await overpassQuery(buildAroundQuery([{
                    lat: dest.lat, lon: dest.lon, radius: 15000, filters: spec.filters, limit: 80
                }]));
                list = finish(normalizeElements(data));
                if (!list.length) throw new Error('empty');
            } catch (e) {
                // Nominatim fallback, term by term (cached, ~1 req/sec queue).
                try {
                    // Per-term, no early break: first term "theatre" alone
                    // filled all 12 slots in Delhi before galleries/museums
                    // or stadiums were ever searched.
                    const fbAll = [];
                    for (const term of spec.terms) {
                        try { fbAll.push(...await searchPlacesNear(term, dest, 15000, 25)); }
                        catch (e3) { /* next term */ }
                    }
                    list = finish(fbAll);
                    if (!list.length) throw e;
                } catch (e2) {
                    if (stale()) return;
                    setBlock('venues-results', '<div class="craving-msg">The map servers are busy right now. Please try again in a moment, or use the search links above.</div>');
                    return;
                }
            }
            if (stale()) return; // destination changed mid-flight
            venueList = list;
            venueCache.set(cacheKey, list);
        }
        if (!venueList.length) {
            setBlock('venues-results', `<div class="craving-msg">No ${esc(spec.label)} found nearby in the map data. That doesn't mean nothing is on — try the date-aware search links above.</div>`);
            return;
        }
        const range = tripRangeText();
        setBlock('venues-results', venueList.map((v, i) => `<div class="ev-row"><div class="ev-main">
        <div class="ev-name">${esc(v.name)}</div>
        <div class="ev-sub">${esc(venueType(v.tags))} · ${fmtDist(v.dist)} from centre</div></div>
        <div class="ev-actions"><a href="https://www.google.com/search?q=${encodeURIComponent(`${v.name} ${dest.name} events ${range}`)}" target="_blank" rel="noopener noreferrer" title="Date-aware search link (not a listing)">🔎 What’s on</a>
        <button type="button" data-venue-add="${i}">➕ Add to itinerary</button></div></div>`).join(''));
    }

    // ---- search for any specific restaurant / place by name (OpenStreetMap Nominatim) ----
    async function searchPlaceByName(term, dest) {
        const t = String(term || '').trim().slice(0, 60);
        if (t.length < 2) return [];
        const d = 0.5;
        const viewbox = `${dest.lon - d},${dest.lat + d},${dest.lon + d},${dest.lat - d}`;
        const res = await fetch(`${CONFIG.search.nominatimUrl}?format=jsonv2&q=${encodeURIComponent(t)}&limit=6&extratags=1&viewbox=${viewbox}&bounded=0`);
        const data = await res.json();
        if (!Array.isArray(data)) return [];
        return dedupePlaces(data.map((it) => ({
            id: `n/${it.osm_type}${it.osm_id}`,
            name: it.name || String(it.display_name || '').split(',')[0],
            addr: String(it.display_name || ''),
            lat: Number(it.lat), lon: Number(it.lon),
            tags: Object.assign({}, it.extratags || {})
        })).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon)));
    }

    function placeRows(list, attr) {
        return list.map((p, i) => `<div class="ev-row"><div class="ev-main">
        <div class="ev-name">${esc(p.name)}</div>
        <div class="ev-sub">${esc(p.addr.split(',').slice(1, 4).join(',').trim())}</div></div>
        <div class="ev-actions"><button type="button" ${attr}="${i}">➕ ${attr === 'data-venue-pick' ? 'Use' : 'Add'}</button></div></div>`).join('');
    }

    async function runPlaceSearch() {
        const dest = destInfo();
        const term = ($('place-search-input') || {}).value;
        if (!dest) { setBlock('place-results', '<div class="craving-msg">Choose a destination first.</div>'); return; }
        if (!term || term.trim().length < 2) { setBlock('place-results', '<div class="craving-msg">Type at least 2 letters, e.g. “Karim’s” or “Humayun’s Tomb”.</div>'); return; }
        setBlock('place-results', '<div class="craving-msg"><span class="spinner"></span> Searching…</div>');
        try {
            placeList = await searchPlaceByName(term, dest);
        } catch (e) {
            setBlock('place-results', '<div class="craving-msg">Search is busy right now. Please try again.</div>');
            return;
        }
        setBlock('place-results', placeList.length
            ? placeRows(placeList, 'data-place-add')
            : '<div class="craving-msg">Nothing found. Try the full name, or add it as an event with a venue.</div>');
    }

    // ---- the "add to my plan" dialog ----
    let addSpec = null;
    let addVenueList = [];

    function closeAddDialog() {
        const o = $('add-overlay');
        if (o) o.remove();
        document.removeEventListener('keydown', onAddKey);
    }

    function onAddKey(e) {
        if (e.key === 'Escape') closeAddDialog();
    }

    function dayIndexFor(spec, iso, n) {
        if (Number.isInteger(spec.dayIndex)) return clamp(spec.dayIndex, 0, n - 1);
        if (spec.rangeStart) {
            for (let i = 0; i < n; i++) {
                const key = isoOf(dayDate(i, iso));
                if (key >= spec.rangeStart && key <= (spec.rangeEnd || spec.rangeStart)) return i;
            }
        }
        return plan ? clamp(plan.active, 0, n - 1) : 0;
    }

    function addLocationHTML() {
        if (addSpec.lat == null) return '📍 No location yet. Search the venue below so we can work out travel time.';
        return `📍 ${esc(addSpec.venueName || 'Location set')}${addSpec.approx ? ' <em>(approximate, search to set the exact venue)</em>' : ''}`;
    }

    function openAddDialog(spec) {
        if (!destInfo()) { alert('Please select a destination first'); return; }
        closeAddDialog();
        const isEvent = spec.kind !== 'place';
        addSpec = Object.assign({
            kind: isEvent ? 'event' : 'place', title: '', time: isEvent ? '19:00' : '13:00',
            dwell: isEvent ? 120 : 60, emoji: isEvent ? '🎫' : '📌', tags: {}, approx: false
        }, spec);
        const iso = plan ? plan.prefs.startDate : tripStartISO;
        const n = tripDayCount();
        const day = dayIndexFor(addSpec, iso, n);
        const dwellOpts = [30, 45, 60, 90, 120, 180, 240, 300];
        const overlay = document.createElement('div');
        overlay.className = 'plan-overlay';
        overlay.id = 'add-overlay';
        overlay.innerHTML = `
      <div class="plan-modal" role="dialog" aria-modal="true" aria-labelledby="add-title-h">
        <button type="button" class="plan-modal-close" data-add="close" aria-label="Close">✕</button>
        <h2 id="add-title-h">Add to your plan</h2>
        <p class="plan-modal-sub">Pick the day and time. We’ll fit travel and meals around it.</p>
        <div class="plan-row">
          <label>Type<select id="add-kind"><option value="event"${isEvent ? ' selected' : ''}>🎫 Event (concert, show…)</option>
            <option value="place"${isEvent ? '' : ' selected'}>📌 Restaurant or place</option></select></label>
        </div>
        <div class="plan-row"><label style="flex-basis:100%">What
          <input type="text" id="add-title" maxlength="80" value="${esc(addSpec.title)}" placeholder="e.g. Jazz night, India Art Fair, Karim’s"></label></div>
        <div class="plan-row">
          <label class="add-day-label">Day<select id="add-day">${Array.from({ length: n }, (_, i) =>
              `<option value="${i}"${i === day ? ' selected' : ''}>Day ${i + 1} · ${esc(fmtDate(dayDate(i, iso)))}</option>`).join('')}</select></label>
          <label>Starts at<input type="time" id="add-time" value="${esc(addSpec.time)}"></label>
          <label>How long<select id="add-dwell">${dwellOpts.map((m) =>
              `<option value="${m}"${m === addSpec.dwell ? ' selected' : ''}>${fmtDur(m)}</option>`).join('')}</select></label>
        </div>
        <div class="add-loc"><div id="add-loc-text" class="plan-hint">${addLocationHTML()}</div>
          <div class="craving-search"><input type="text" id="add-venue-input" maxlength="60" placeholder="Search venue or address" aria-label="Search venue or address">
            <button type="button" class="craving-go" data-add="venue-go">Search</button></div>
          <div id="add-venue-results" class="events-results"></div></div>
        <div class="plan-error" id="add-error" role="alert"></div>
        <div class="plan-modal-actions"><button type="button" class="btn btn-gradient" data-add="go"><span>➕</span> Add to my plan</button></div>
      </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', onAddClick);
        document.addEventListener('keydown', onAddKey);
        const t = $('add-title');
        if (t) t.focus();
    }

    async function onAddClick(e) {
        if (e.target.id === 'add-overlay') return closeAddDialog();
        const pick = e.target.closest('[data-venue-pick]');
        if (pick) {
            const v = addVenueList[Number(pick.dataset.venuePick)];
            Object.assign(addSpec, { lat: v.lat, lon: v.lon, venueName: v.name, approx: false });
            if (v.tags && Object.keys(v.tags).length) addSpec.tags = v.tags;
            setBlock('add-loc-text', addLocationHTML());
            setBlock('add-venue-results', '');
            return;
        }
        const b = e.target.closest('[data-add]');
        if (!b) return;
        const act = b.dataset.add;
        if (act === 'close') return closeAddDialog();
        if (act === 'venue-go') {
            const dest = destInfo();
            const term = $('add-venue-input').value;
            setBlock('add-venue-results', '<div class="craving-msg"><span class="spinner"></span> Searching…</div>');
            try {
                addVenueList = await searchPlaceByName(term, dest);
            } catch (err) {
                setBlock('add-venue-results', '<div class="craving-msg">Search is busy right now. Please try again.</div>');
                return;
            }
            setBlock('add-venue-results', addVenueList.length
                ? placeRows(addVenueList, 'data-venue-pick')
                : '<div class="craving-msg">Nothing found. Try a different spelling or the area name.</div>');
            return;
        }
        if (act === 'go') {
            const title = $('add-title').value.trim().slice(0, 80);
            const time = $('add-time').value;
            const err = $('add-error');
            if (!title) { err.textContent = 'Give it a name first.'; return; }
            if (!time) { err.textContent = 'Choose a start time.'; return; }
            if (addSpec.lat == null) { err.textContent = 'Search and pick the venue so we can work out travel time.'; return; }
            const kind = $('add-kind').value;
            const ex = {
                uid: ++extraSeq, kind, title, lat: addSpec.lat, lon: addSpec.lon, tags: addSpec.tags || {},
                venue: addSpec.venueName && addSpec.venueName !== title ? addSpec.venueName : '',
                dayIndex: Number($('add-day').value), startMin: timeToMin(time), dwell: Number($('add-dwell').value),
                emoji: kind === 'event' ? '🎫' : (addSpec.emoji && addSpec.emoji !== '🎫' ? addSpec.emoji : '📌'),
                approx: !!addSpec.approx
            };
            closeAddDialog();
            await addExtra(ex);
        }
    }

    function insertExtra(day, ex) {
        const item = {
            kind: 'stop', slotKey: 'extra', label: ex.kind === 'event' ? 'Event' : 'Your pick', emoji: ex.emoji,
            id: `x:${ex.uid}`, name: ex.title, venue: ex.venue, lat: ex.lat, lon: ex.lon, tags: ex.tags || {},
            dwell: ex.dwell, earliest: ex.startMin, fixed: true, extraUid: ex.uid, extraKind: ex.kind,
            alts: [], overnight: false
        };
        let pos = day.items.length;
        for (let i = 1; i < day.items.length; i++) {
            const it = day.items[i];
            if (it.kind === 'end' || it.overnight) { pos = i; break; }
            const t = it.fixed ? it.earliest : (it.slot ? it.slot.time : it.begin);
            if (t > ex.startMin) { pos = i; break; }
        }
        day.items.splice(pos, 0, item);
    }

    async function addExtra(ex) {
        const sig = anchorsSig();
        if (extrasSig && extrasSig !== sig) extras = [];
        extrasSig = sig;
        extras.push(ex);
        saveExtras();
        renderExtras();
        if (plan && plan.days.length) {
            const di = Math.min(ex.dayIndex, plan.days.length - 1);
            ex.dayIndex = di;
            insertExtra(plan.days[di], ex);
            plan.active = di;
            renderExtras();
            await refreshAndRender(di);
            const box = planBox();
            if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            setBlock('events-status', 'Saved. It will be added when you plan your trip (click Explore Places).');
        }
    }

    async function removeExtraByUid(uid) {
        extras = extras.filter((x) => x.uid !== uid);
        saveExtras();
        renderExtras();
        if (!plan) return;
        for (let d = 0; d < plan.days.length; d++) {
            const i = plan.days[d].items.findIndex((x) => x.extraUid === uid);
            if (i >= 0) {
                plan.days[d].items.splice(i, 1);
                await refreshAndRender(d);
                return;
            }
        }
    }

    function onEventsClick(e) {
        const btn = e.target.closest('button');
        if (!btn) return;
        const ds = btn.dataset;
        if (ds.evCat) {
            document.querySelectorAll('#events-cats .craving-chip').forEach((el) =>
                el.classList.toggle('active', el === btn));
            eventCat = ds.evCat;
            if (listingsLoaded) findListings(ds.evCat);
            if (ds.evCat === 'festivals') { findFestivals(); return; }
            findVenues(ds.evCat);
            return;
        }
        if (btn.id === 'listings-find') { findListings(); return; }
        if (btn.id === 'events-api-save') {
            const input = $('events-api-url');
            const url = input ? input.value.trim() : '';
            try {
                if (url) localStorage.setItem('voyage.eventsApiUrl', url);
                else localStorage.removeItem('voyage.eventsApiUrl');
            } catch (e) { /* ignore */ }
            listingsLoaded = false;
            setBlock('listings-results', `<div class="craving-msg">${url ? 'Events backend URL saved for this browser. Tap “Find real listings”.' : 'Events backend URL cleared. Listings are off; venues + search links remain.'}</div>`);
            return;
        }
        if (ds.listingAdd != null) {
            const ev = listingList[Number(ds.listingAdd)];
            if (!ev) return;
            const startISO = ev.start ? String(ev.start).slice(0, 10) : null;
            const time = ev.start && String(ev.start).length >= 16 ? String(ev.start).slice(11, 16) : '19:00';
            openAddDialog({
                kind: 'event', title: ev.title,
                lat: Number.isFinite(ev.lat) ? ev.lat : undefined,
                lon: Number.isFinite(ev.lon) ? ev.lon : undefined,
                venueName: ev.venue || '', approx: ev.lat == null,
                rangeStart: startISO, rangeEnd: startISO, time, dwell: 120
            });
            return;
        }
        if (ds.evAdd != null) {
            const ev = evList[Number(ds.evAdd)];
            openAddDialog({
                kind: 'event', title: ev.name, lat: ev.lat, lon: ev.lon, venueName: ev.place, approx: ev.lat != null,
                rangeStart: ev.startISO, rangeEnd: ev.endISO, time: '18:00', dwell: 120
            });
        } else if (ds.venueAdd != null) {
            const v = venueList[Number(ds.venueAdd)];
            openAddDialog({ kind: 'place', title: v.name, lat: v.lat, lon: v.lon, tags: v.tags, venueName: v.name, time: '11:00', dwell: 90, emoji: venueType(v.tags).split(' ')[0] });
        } else if (ds.placeAdd != null) {
            const p = placeList[Number(ds.placeAdd)];
            openAddDialog({ kind: 'place', title: p.name, lat: p.lat, lon: p.lon, tags: p.tags, venueName: p.name, time: '13:00', dwell: 60 });
        } else if (ds.extraRemove != null) {
            removeExtraByUid(Number(ds.extraRemove));
        } else if (btn.id === 'events-find') {
            findFestivals();
        } else if (btn.id === 'venues-find') {
            findVenues();
        } else if (btn.id === 'place-search-go') {
            runPlaceSearch();
        } else if (btn.id === 'events-add-own') {
            openAddDialog({ kind: 'event', title: '' });
        }
    }

    // ----------------------------------------------------------------------
    // Start-up and public surface
    // ----------------------------------------------------------------------
    function init() {
        const chips = $('craving-card');
        if (chips) {
            chips.addEventListener('click', onCravingClick);
            const go = $('craving-go');
            if (go) go.addEventListener('click', runCravingFromText);
            const input = $('craving-input');
            if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') runCravingFromText(); });
            const clear = $('craving-clear');
            if (clear) clear.addEventListener('click', clearCraving);
        }
        const box = planBox();
        if (box) box.addEventListener('click', onPlanClick);
        // Route edits (select city, add Ajmer, remove stop, clear) keep the
        // events card and saved plan in sync immediately, not on hover.
        window.onVoyageRouteChanged = () => {
            refreshEventsCard();
            if (plan && anchorsEndpointsMatch(plan.anchors || [], getAnchors())) savePlanCache();
        };
        setTimeout(restorePlanCache, 400);
        setTimeout(restorePlanCache, 1500);
        window.clearVoyagePlan = () => {
            plan = null;
            try { localStorage.removeItem(PLAN_CACHE_KEY); } catch (e) { /* ignore */ }
            clearPlanLayer();
            const b = planBox(); if (b) b.innerHTML = '';
        };

        window.clearVoyageExtras = () => {
            extras = []; extrasSig = ''; plan = null;
            try { localStorage.removeItem(EXTRAS_KEY); } catch (e) { /* ignore */ }
            clearPlanLayer(); renderExtras();
            const box = planBox(); if (box) box.innerHTML = '';
        };
        const card = $('events-card');
        if (card) {
            card.addEventListener('click', onEventsClick);
            // keep the search links in step with the chosen destination and dates
            ['mouseenter', 'focusin', 'touchstart'].forEach((ev) => card.addEventListener(ev, refreshEventsCard, { passive: true }));
            const start = $('events-start');
            if (start) {
                start.addEventListener('change', () => {
                    if (start.value) { tripStartISO = start.value; saveExtras(); }
                    refreshEventsCard();
                });
            }
            const input = $('place-search-input');
            if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') runPlaceSearch(); });
            const apiInput = $('events-api-url');
            if (apiInput) apiInput.value = eventsApiUrl();
            refreshEventsCard();
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.openTripPlanner = openTripPlanner;
    window.VoyagePlanner = {
        parseOpeningHours, isOpenAt, nextChange, openStatus, liveStatus, statusHTML,
        matchesCategory, buildSlotTemplate, buildAroundQuery, normalizeElements,
        buildContext, planSlots, assignPlan, refreshDay, computeTimeline, pointAt, buildPath,
        runPlan, startPlanning, swapItem, removeItem, planAsText, filtersForTerm, fmtClock, fmtDur,
        getPlan: () => plan, setDraft: (d) => { draft = d; },
        addExtra, openAddDialog, insertExtra, fetchWikidataEvents, searchPlaceByName, getExtras: () => extras,
        setExtras: (list, startISO) => {
            extras = Array.isArray(list) ? list.slice(0, 40) : [];
            if (startISO) tripStartISO = startISO;
            extraSeq = extras.reduce((m, x) => Math.max(m, x.uid || 0), 0);
            extrasSig = anchorsSig();
            saveExtras(); renderExtras(); refreshEventsCard();
        },
        getTripStart: () => tripStartISO, destInfo, eventsContext, findVenues, findFestivals, findListings, eventsApiUrl, dedupeVenues, balanceVenues, venueType,
        setTripStart: (iso) => { tripStartISO = iso; refreshEventsCard(); }, refreshEventsCard
    };
})();
