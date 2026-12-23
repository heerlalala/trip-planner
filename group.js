/* ==========================================================================
   Voyage — Plan with friends (group planning v1, no backend/accounts)
   The whole trip travels inside the share link (#trip=...), compressed when
   the browser supports it. Friends add must-dos / heart ideas and send the
   updated link back; opening it merges the wishlist (deduped) into the
   organiser's trip. Anyone with the link can see the trip — said in the UI.
   ========================================================================== */
(function () {
    'use strict';

    const NAME_KEY = 'voyage.group.name.v1';
    const WISH_KEY = 'voyage.group.wishlist.v1';
    const STASH_KEY = 'voyage.group.stash.v1';
    const MAX_WISH = 50;
    const MAX_LINK = 8000;

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
    const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const round5 = (n) => Math.round(Number(n) * 1e5) / 1e5;
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

    // ------------------------------------------------------------------
    // Pure helpers (unit-tested)
    // ------------------------------------------------------------------
    function wishlistKey(item) {
        if (item && Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
            return `${norm(item.title)}|${Number(item.lat).toFixed(3)}|${Number(item.lon).toFixed(3)}`;
        }
        return `idea|${norm(item && item.title)}`;
    }

    function mergeWishlist(existing, incoming) {
        const list = (existing || []).map((x) => ({ ...x, votes: [...(x.votes || [])] }));
        const byKey = new Map(list.map((x) => [wishlistKey(x), x]));
        const added = [];
        for (const raw of incoming || []) {
            if (!raw || !String(raw.title || '').trim()) continue;
            const item = sanitizeWish(raw);
            const key = wishlistKey(item);
            const found = byKey.get(key);
            if (found) {
                // Same place/idea: union hearts, must-do wins, keep first adder.
                (item.votes || []).forEach((v) => { if (!found.votes.includes(v)) found.votes.push(v); });
                if (item.priority === 'must') found.priority = 'must';
            } else if (list.length < MAX_WISH) {
                list.push(item);
                byKey.set(key, item);
                added.push(item);
            }
        }
        return { list, added };
    }

    function toggleVote(item, name) {
        const votes = [...(item.votes || [])];
        const i = votes.indexOf(name);
        if (i >= 0) votes.splice(i, 1); else votes.push(name);
        return { ...item, votes };
    }

    function sanitizeWish(raw) {
        const hasCoords = Number.isFinite(raw.lat) && Number.isFinite(raw.lon);
        return {
            id: String(raw.id || uid()).slice(0, 40),
            title: String(raw.title || '').trim().slice(0, 80),
            kind: hasCoords ? 'place' : 'idea',
            lat: hasCoords ? round5(raw.lat) : null,
            lon: hasCoords ? round5(raw.lon) : null,
            addr: String(raw.addr || '').slice(0, 120),
            priority: raw.priority === 'nice' ? 'nice' : 'must',
            by: String(raw.by || 'Friend').trim().slice(0, 30) || 'Friend',
            votes: Array.isArray(raw.votes)
                ? [...new Set(raw.votes.map((v) => String(v).trim().slice(0, 30)).filter(Boolean))].slice(0, 30)
                : [],
            at: Number(raw.at) || Date.now()
        };
    }

    function slimPlace(p) {
        if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;
        return { lat: round5(p.lat), lon: round5(p.lon), name: String(p.name || 'Stop').slice(0, 80) };
    }

    function slimBundle(bundle) {
        const t = bundle.t || {};
        const meet = window.VoyageMeet && window.VoyageMeet.sanitizeMeet
            ? window.VoyageMeet.sanitizeMeet(bundle.m) : null;
        return {
            v: 2,
            m: meet,
            by: String(bundle.by || '').slice(0, 30),
            t: {
                stops: (t.stops || []).map(slimPlace).filter(Boolean).slice(0, 12),
                origin: slimPlace(t.origin),
                destination: slimPlace(t.destination),
                days: Math.max(1, Math.min(30, Number(t.days) || 3)),
                budget: Number.isFinite(t.budget) ? t.budget : null,
                budgetUnlimited: !!t.budgetUnlimited,
                styles: (t.styles || []).slice(0, 8),
                categories: (t.categories || []).slice(0, 10)
            },
            s: /^\d{4}-\d{2}-\d{2}$/.test(bundle.s || '') ? bundle.s : null,
            x: (bundle.x || []).slice(0, 30).map((ex) => ({
                uid: Number(ex.uid) || 0, kind: ex.kind === 'event' ? 'event' : 'place',
                title: String(ex.title || '').slice(0, 80),
                lat: Number.isFinite(ex.lat) ? round5(ex.lat) : null,
                lon: Number.isFinite(ex.lon) ? round5(ex.lon) : null,
                venue: String(ex.venue || '').slice(0, 80),
                dayIndex: Math.max(0, Math.min(29, Number(ex.dayIndex) || 0)),
                startMin: Math.max(0, Math.min(1439, Number(ex.startMin) || 780)),
                dwell: Math.max(15, Math.min(600, Number(ex.dwell) || 60)),
                emoji: String(ex.emoji || '📌').slice(0, 4), approx: !!ex.approx, tags: {}
            })).filter((ex) => ex.title && ex.lat != null),
            w: (bundle.w || []).slice(0, MAX_WISH).map(sanitizeWish).filter((x) => x.title)
        };
    }

    function bytesToB64url(bytes) {
        let bin = '';
        bytes.forEach((b) => { bin += String.fromCharCode(b); });
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function b64urlToBytes(text) {
        const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
        const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
        return Uint8Array.from(bin, (c) => c.charCodeAt(0));
    }

    async function encodePayload(bundle) {
        const json = JSON.stringify(slimBundle(bundle));
        const bytes = new TextEncoder().encode(json);
        if (typeof CompressionStream !== 'undefined') {
            try {
                const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
                const packed = new Uint8Array(await new Response(stream).arrayBuffer());
                if (packed.length < bytes.length) return 'g' + bytesToB64url(packed);
            } catch (e) { /* fall through to plain */ }
        }
        return 'u' + bytesToB64url(bytes);
    }

    async function decodePayload(text) {
        if (!text || text.length > 30000) throw new Error('Link is too large or incomplete.');
        const kind = text[0];
        const bytes = b64urlToBytes(text.slice(1));
        let json;
        if (kind === 'g') {
            if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed trip links. Try Chrome/Safari updated.');
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
            const reader=stream.getReader();let total=0;const chunks=[];while(true){const{done,value}=await reader.read();if(done)break;total+=value.length;if(total>262144)throw new Error('Link is too large.');chunks.push(value)}json=new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
        } else if (kind === 'u') {
            json = new TextDecoder().decode(bytes);
        } else {
            throw new Error('This does not look like a Voyage trip link.');
        }
        const bundle = JSON.parse(json);
        if (!bundle || (bundle.v !== 1 && bundle.v !== 2) || !bundle.t) throw new Error('This trip link is not supported.');
        return slimBundle(bundle);
    }

    function endpointsOf(trip) {
        const stops = (trip && trip.stops) || [];
        return {
            first: (trip && trip.origin) || stops[0] || null,
            last: (trip && trip.destination) || stops[stops.length - 1] || null
        };
    }
    function sameTrip(a, b) {
        const ea = endpointsOf(a); const eb = endpointsOf(b);
        if (!ea.last || !eb.last) return false;
        const close = (x, y) => x && y && Math.abs(x.lat - y.lat) < 0.05 && Math.abs(x.lon - y.lon) < 0.05;
        // Same destination is the group-trip identity; origin may differ per friend.
        return close(ea.last, eb.last);
    }

    // Destination for group search/share. Prefer explicit destination;
    // otherwise the last stop only when there are 2+ stops (a lone stop is
    // the origin, not a destination yet). Destination-only trips carry an
    // explicit destination, so they still resolve.
    function resolveDestination(trip) {
        if (!trip) return null;
        const valid = (x) => x && Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lon));
        if (valid(trip.destination)) return slimPlace(trip.destination);
        const stops = Array.isArray(trip.stops) ? trip.stops.filter(valid) : [];
        return stops.length >= 2 ? slimPlace(stops[stops.length - 1]) : null;
    }
    // Fallback if app.js/planner.js are an older cached copy without the
    // VoyageTrip/VoyagePlanner group surface (mixed-cache deploy): the trip
    // is still saved to localStorage on every selection, fresh or restored.
    // A cleared trip saves empty stops, so this never resurrects one.
    function savedTripFallback() {
        try {
            const saved = JSON.parse(localStorage.getItem('voyage.trip.v1'));
            if (saved && (resolveDestination(saved) || (saved.stops || []).length)) return saved;
        } catch (e) { /* ignore */ }
        return null;
    }

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------
    let myName = '';
    let wishlist = [];
    let priority = 'must';
    let searchResults = [];
    let processedHash = '';
    try {
        myName = localStorage.getItem(NAME_KEY) || '';
        const saved = JSON.parse(localStorage.getItem(WISH_KEY));
        if (Array.isArray(saved)) wishlist = saved.map(sanitizeWish).filter((x) => x.title);
    } catch (e) { /* ignore */ }

    function persist() {
        try {
            localStorage.setItem(NAME_KEY, myName);
            localStorage.setItem(WISH_KEY, JSON.stringify(wishlist));
        } catch (e) { /* ignore */ }
    }
    function status(msg) { const el = $('group-status'); if (el) el.textContent = msg || ''; }
    function requireName() {
        const input = $('group-name');
        myName = (input ? input.value : myName).trim().slice(0, 30);
        if (!myName) {
            status('Add your name first, so friends know whose must-do this is. 👆');
            if (input) input.focus();
            return '';
        }
        persist();
        return myName;
    }

    function snapshotBundle() {
        const planner = window.VoyagePlanner || {};
        let trip = {};
        try { trip = window.VoyageTrip ? window.VoyageTrip.snapshot() : {}; } catch (e) { trip = {}; }
        if (!resolveDestination(trip) && !(trip.stops || []).length) {
            trip = savedTripFallback() || trip;
        }
        return slimBundle({
            by: myName,
            m: window.VoyageMeet ? window.VoyageMeet.getState() : null,
            t: trip,
            s: planner.getTripStart ? planner.getTripStart() : null,
            x: planner.getExtras ? planner.getExtras() : [],
            w: wishlist
        });
    }

    function bundleDestination(bundle) {
        if (bundle.m && bundle.m.enabled && bundle.m.meeting) return bundle.m.meeting;
        return resolveDestination(bundle.t);
    }
    async function buildShareUrl() {
        const bundle = snapshotBundle();
        if (!bundleDestination(bundle)) {
            throw new Error('Pick a destination or a meeting city first, then share the trip.');
        }
        const encoded = await encodePayload(bundle);
        const url = `${location.origin}${location.pathname}#trip=${encoded}`;
        if (url.length > MAX_LINK) {
            throw new Error('This trip link is too long to share reliably. Remove a few wishlist items or additions and try again.');
        }
        return url;
    }

    // ------------------------------------------------------------------
    // Wishlist UI
    // ------------------------------------------------------------------
    function sortedWish() {
        return [...wishlist].sort((a, b) =>
            (a.priority === b.priority ? 0 : a.priority === 'must' ? -1 : 1)
            || (b.votes.length - a.votes.length) || (a.at - b.at));
    }

    function renderWishlist() {
        const box = $('group-wishlist');
        if (!box) return;
        if (!wishlist.length) {
            box.innerHTML = '<div class="craving-msg">No must-dos yet. Search a place above, or add an idea like “ice cream after dinner”.</div>';
            return;
        }
        box.innerHTML = sortedWish().map((item) => {
            const hearted = myName && item.votes.includes(myName);
            const voters = item.votes.length ? ` · ❤️ ${esc(item.votes.join(', '))}` : '';
            return `<div class="ev-row group-wish-row"><div class="ev-main">
              <div class="ev-name">${item.priority === 'must' ? '⭐' : '💡'} ${esc(item.title)}</div>
              <div class="ev-sub">${item.kind === 'place' ? '📍 Place' : '💭 Idea'} · added by ${esc(item.by)}${voters}</div></div>
              <div class="ev-actions">
                <button type="button" data-wish-heart="${esc(item.id)}" aria-label="Heart ${esc(item.title)}" title="${hearted ? 'Remove your heart' : 'Heart this'}">${hearted ? '❤️' : '🤍'} ${item.votes.length || ''}</button>
                <button type="button" data-wish-accept="${esc(item.id)}">➕ Add to itinerary</button>
                <button type="button" data-wish-remove="${esc(item.id)}" aria-label="Remove ${esc(item.title)}">✕</button>
              </div></div>`;
        }).join('');
    }

    function addWish(item) {
        const merged = mergeWishlist(wishlist, [item]);
        wishlist = merged.list;
        persist(); renderWishlist();
        status(merged.added.length
            ? `Added “${item.title}”. Copy the share link to send it back to your group.`
            : `“${item.title}” is already on the wishlist — heart it instead!`);
    }

    async function runGroupSearch() {
        const input = $('group-search-input');
        const term = input ? input.value.trim() : '';
        const box = $('group-search-results');
        if (term.length < 2) { if (box) box.innerHTML = '<div class="craving-msg">Type at least 2 letters.</div>'; return; }
        const planner = window.VoyagePlanner || {};
        // Resolve from the trip snapshot first (works immediately after a
        // fresh selection, and even with older cached app/planner code);
        // planner.destInfo is only a secondary source.
        const dest = bundleDestination(snapshotBundle())
            || (planner.destInfo ? planner.destInfo() : null);
        if (!dest) { if (box) box.innerHTML = '<div class="craving-msg">Choose a destination first, then search places there.</div>'; return; }
        if (box) box.innerHTML = '<div class="craving-msg"><span class="spinner"></span> Searching real places…</div>';
        try {
            searchResults = await planner.searchPlaceByName(term, dest);
        } catch (e) {
            if (box) box.innerHTML = '<div class="craving-msg">Search is busy right now. Try again, or add it as an idea.</div>';
            return;
        }
        if (box) {
            box.innerHTML = searchResults.length ? searchResults.map((p, i) =>
                `<div class="ev-row"><div class="ev-main"><div class="ev-name">${esc(p.name)}</div>
                 <div class="ev-sub">${esc(String(p.addr || '').split(',').slice(1, 4).join(',').trim())}</div></div>
                 <div class="ev-actions"><button type="button" data-group-pick="${i}">➕ Wishlist</button></div></div>`).join('')
                : '<div class="craving-msg">No place found with that name. Add it as an idea instead.</div>';
        }
    }

    // ------------------------------------------------------------------
    // Shared-link handling
    // ------------------------------------------------------------------
    function showBanner(html) {
        const banner = $('shared-banner');
        if (!banner) return;
        banner.innerHTML = html;
        banner.style.display = html ? '' : 'none';
    }
    function stashBundle() {
        try { return JSON.parse(localStorage.getItem(STASH_KEY)); } catch (e) { return null; }
    }
    function restoreStash() {
        const stash = stashBundle();
        if (!stash || !stash.bundle) return;
        applyBundle(stash.bundle, { wishlistMode: 'replace' });
        try { localStorage.removeItem(STASH_KEY); } catch (e) { /* ignore */ }
        history.replaceState(null, '', location.pathname);
        processedHash = '';
        showBanner('↩️ <strong>Your trip is back.</strong> The shared trip was put away; open its link again any time to revisit it.');
        status('');
    }

    function mergeExtras(incoming) {
        const planner = window.VoyagePlanner || {};
        if (!planner.getExtras || !planner.setExtras) return 0;
        const current = planner.getExtras();
        const key = (ex) => `${norm(ex.title)}|${ex.dayIndex}|${ex.startMin}|${Number(ex.lat).toFixed(3)}|${Number(ex.lon).toFixed(3)}`;
        const seen = new Set(current.map(key));
        let seq = current.reduce((m, x) => Math.max(m, x.uid || 0), 0);
        const fresh = (incoming || []).filter((ex) => !seen.has(key(ex)))
            .map((ex) => ({ ...ex, uid: ++seq }));
        if (fresh.length) planner.setExtras([...current, ...fresh], planner.getTripStart());
        return fresh.length;
    }

    function applyBundle(bundle, opts) {
        const planner = window.VoyagePlanner || {};
        if (window.clearVoyagePlan) window.clearVoyagePlan();
        if (window.VoyageTrip) window.VoyageTrip.apply(bundle.t);
        if (window.VoyageMeet) window.VoyageMeet.setState(bundle.m || null);
        if (planner.setExtras) planner.setExtras(bundle.x || [], bundle.s || undefined);
        if (opts && opts.wishlistMode === 'replace') wishlist = (bundle.w || []).map(sanitizeWish);
        persist(); renderWishlist();
    }

    async function handleSharedHash() {
        const match = /(?:^#|&)trip=([^&]+)/.exec(location.hash || '');
        if (!match || match[1] === processedHash) return;
        processedHash = match[1];
        let bundle;
        try {
            bundle = await decodePayload(decodeURIComponent(match[1]));
        } catch (e) {
            showBanner(`⚠️ <strong>Couldn’t open that shared trip.</strong> ${esc(e.message || 'The link may be incomplete — ask your friend to copy it again.')}`);
            return;
        }
        const local = snapshotBundle();
        const hasLocal = !!(local.t.destination || local.t.stops.length
            || (local.m && local.m.enabled && local.m.meeting));
        const destName = (bundle.m && bundle.m.meeting && bundle.m.meeting.name)
            || (bundle.t.destination && bundle.t.destination.name)
            || (bundle.t.stops.length && bundle.t.stops[bundle.t.stops.length - 1].name) || 'your trip';
        const from = bundle.by ? ` from <strong>${esc(bundle.by)}</strong>` : '';

        const sameMeet = window.VoyageMeet && window.VoyageMeet.sameMeeting
            && window.VoyageMeet.sameMeeting(local.m, bundle.m);
        if (hasLocal && (sameTrip(local.t, bundle.t) || sameMeet)) {
            // Send-back from a friend: merge, never overwrite the organiser.
            const merged = mergeWishlist(wishlist, bundle.w || []);
            wishlist = merged.list;
            const meetChanges = window.VoyageMeet && bundle.m
                ? window.VoyageMeet.mergeIncoming(bundle.m) : [];
            const extrasAdded = mergeExtras(bundle.x || []);
            persist(); renderWishlist();
            const bits = [];
            if (merged.added.length) bits.push(`${merged.added.length} new must-do${merged.added.length > 1 ? 's' : ''}: ${merged.added.map((x) => esc(x.title)).join(', ')}`);
            if (extrasAdded) bits.push(`${extrasAdded} itinerary addition${extrasAdded > 1 ? 's' : ''}`);
            meetChanges.forEach((c) => bits.push(esc(c)));
            showBanner(`👥 <strong>Shared trip${from} merged.</strong> ${bits.length ? bits.join(' · ') + '.' : 'No new must-dos — you already had everything.'} Heart ideas below, then copy the link to send it on.`);
            return;
        }

        if (hasLocal) {
            // Different trip: stash the viewer's own trip for a way back.
            try { localStorage.setItem(STASH_KEY, JSON.stringify({ bundle: local, at: Date.now() })); } catch (e) { /* ignore */ }
        }
        applyBundle(bundle, { wishlistMode: 'replace' });
        const stashBtn = hasLocal ? ' <button type="button" class="craving-link" id="shared-restore">↩️ Restore my trip</button>' : '';
        showBanner(`👥 <strong>You’re viewing a shared trip${from} to ${esc(destName)}.</strong> ${bundle.m && bundle.m.enabled ? 'Add yourself in “Meet-up trip” with your city and budget, add must-dos, then copy the updated link and send it back.' : 'Add your must-dos in “Plan with friends”, heart ideas, then copy the updated link and send it back.'}${stashBtn}`);
        const restore = $('shared-restore');
        if (restore) restore.addEventListener('click', restoreStash);
        const card = (bundle.m && bundle.m.enabled && $('meet-card')) || $('group-card');
        if (card && card.scrollIntoView) setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'start' }), 600);
    }

    // ------------------------------------------------------------------
    // Init
    // ------------------------------------------------------------------
    function init() {
        const card = $('group-card');
        if (!card) return;
        const nameInput = $('group-name');
        if (nameInput) {
            nameInput.value = myName;
            nameInput.addEventListener('change', () => { myName = nameInput.value.trim().slice(0, 30); persist(); renderWishlist(); });
        }
        if (navigator.share) { const b = $('group-native'); if (b) b.style.display = ''; }

        $('group-copy').addEventListener('click', async () => {
            try {
                const url = await buildShareUrl();
                try { await navigator.clipboard.writeText(url); status('🔗 Link copied! Send it to your group — they can add must-dos and send it back.'); }
                catch (e) { window.prompt('Copy your trip link:', url); }
            } catch (e) { status(e.message); }
        });
        $('group-whatsapp').addEventListener('click', async () => {
            try {
                const url = await buildShareUrl();
                const dest = bundleDestination(snapshotBundle());
                const text = `Plan our trip${dest ? ' to ' + dest.name : ''} with me on Voyage! Add your must-dos and send the link back: ${url}`;
                window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
            } catch (e) { status(e.message); }
        });
        const nativeBtn = $('group-native');
        if (nativeBtn) nativeBtn.addEventListener('click', async () => {
            try {
                const url = await buildShareUrl();
                await navigator.share({ title: 'Voyage trip', text: 'Add your must-dos to our trip!', url });
            } catch (e) { if (e.name !== 'AbortError') status(e.message || 'Sharing was cancelled.'); }
        });

        card.addEventListener('click', (e) => {
            const prio = e.target.closest('[data-group-priority]');
            if (prio) {
                priority = prio.dataset.groupPriority;
                card.querySelectorAll('[data-group-priority]').forEach((el) => el.classList.toggle('active', el === prio));
                return;
            }
            const pick = e.target.closest('[data-group-pick]');
            if (pick) {
                const name = requireName(); if (!name) return;
                const p = searchResults[Number(pick.dataset.groupPick)];
                if (p) addWish({ id: uid(), title: p.name, lat: p.lat, lon: p.lon, addr: p.addr, priority, by: name, votes: [name], at: Date.now() });
                return;
            }
            const heart = e.target.closest('[data-wish-heart]');
            if (heart) {
                const name = requireName(); if (!name) return;
                wishlist = wishlist.map((x) => x.id === heart.dataset.wishHeart ? toggleVote(x, name) : x);
                persist(); renderWishlist();
                return;
            }
            const accept = e.target.closest('[data-wish-accept]');
            if (accept) {
                const item = wishlist.find((x) => x.id === accept.dataset.wishAccept);
                const planner = window.VoyagePlanner || {};
                if (item && planner.openAddDialog) {
                    planner.openAddDialog(item.kind === 'place'
                        ? { kind: 'place', title: item.title, lat: item.lat, lon: item.lon, venueName: item.title, time: '13:00', dwell: 60 }
                        : { kind: 'event', title: item.title, time: '19:00', dwell: 90 });
                }
                return;
            }
            const remove = e.target.closest('[data-wish-remove]');
            if (remove) {
                wishlist = wishlist.filter((x) => x.id !== remove.dataset.wishRemove);
                persist(); renderWishlist();
            }
        });
        $('group-search-go').addEventListener('click', runGroupSearch);
        $('group-search-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') runGroupSearch(); });
        $('group-add-idea').addEventListener('click', () => {
            const name = requireName(); if (!name) return;
            const input = $('group-search-input');
            const title = input.value.trim().slice(0, 80);
            if (title.length < 2) { status('Type your idea first, e.g. “ice cream after dinner”.'); input.focus(); return; }
            addWish({ id: uid(), title, kind: 'idea', priority, by: name, votes: [name], at: Date.now() });
            input.value = '';
        });

        renderWishlist();
        // Let app.js restore the local trip + planner extras first.
        setTimeout(handleSharedHash, 350);
        window.addEventListener('hashchange', handleSharedHash);
    }

    window.clearVoyageGroup = () => {
        if (window.VoyageMeet) window.VoyageMeet.clear();
        wishlist = [];
        persist(); renderWishlist(); status('');
        if (/(?:^#|&)trip=/.test(location.hash || '')) history.replaceState(null, '', location.pathname);
        processedHash = '';
        // Keep the banner if a stashed trip can still be restored.
        if (!stashBundle()) showBanner('');
    };
    window.VoyageGroup = {
        encodePayload, decodePayload, mergeWishlist, toggleVote, wishlistKey,
        sanitizeWish, slimBundle, sameTrip, resolveDestination, bundleDestination, snapshotBundle, buildShareUrl,
        getWishlist: () => wishlist,
        getName: () => { const el = $('group-name'); return ((el && el.value) || myName || '').trim().slice(0, 30); },
        addWishItem: (item) => addWish({ id: uid(), ...item })
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
