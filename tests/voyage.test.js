/* Voyage unit tests — run: node tests/voyage.test.js
   Mock event fixtures below are TEST DATA ONLY, never shipped in the UI. */
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const meet = require('../meet.js');
const events = require('../api/events.js')._test;

let passed = 0;
function check(name, fn) {
    return Promise.resolve().then(fn).then(() => { passed++; console.log('ok -', name); });
}

async function main() {
    // --- Convergence: Heer's example -------------------------------------
    const example = {
        enabled: true,
        meeting: { name: 'Delhi', lat: 28.6139, lon: 77.2090 },
        startISO: '2026-12-22', days: 3, sharedBudget: 30000,
        onward: { name: 'Manali', lat: 32.2396, lon: 77.1887 }, onwardDays: 3,
        travellers: [
            { id: 'heer', name: 'Heer', origin: { name: 'Mumbai', lat: 19.076, lon: 72.8777 }, transport: 'flight', budget: 25000, updatedAt: 100 },
            { id: 'blr', name: 'Asha', origin: { name: 'Bengaluru', lat: 12.9716, lon: 77.5946 }, transport: 'flight', budget: 20000, updatedAt: 100 },
            { id: 'hyd', name: 'Ravi', origin: { name: 'Hyderabad', lat: 17.385, lon: 78.4867 }, transport: 'any', budget: 18000, updatedAt: 100 }
        ],
        updatedAt: 100
    };

    await check('sanitizeMeet keeps example, clamps junk', () => {
        const m = meet.sanitizeMeet({ ...example, days: 99, travellers: [...example.travellers, { name: '' }] });
        assert.strictEqual(m.days, 30);
        assert.strictEqual(m.travellers.length, 3);
        assert.strictEqual(meet.sanitizeMeet(null), null);
        assert.strictEqual(meet.sanitizeMeet({ enabled: false }), null);
    });

    await check('budget math: travel + equal shared share vs personal budget', () => {
        const rows = meet.budgetSummary(example);
        assert.strictEqual(rows.length, 3);
        rows.forEach((r) => {
            assert.strictEqual(r.share, 10000);
            assert.strictEqual(r.total, r.travel + 10000);
            assert.strictEqual(r.diff, r.budget - r.total);
            assert.ok(r.travel > 0 && r.leg.roadKm > 500);
        });
        // Mumbai->Delhi flight estimate is in a sane advance-economy band.
        assert.ok(rows[0].travel > 5000 && rows[0].travel < 12000, rows[0].travel);
    });

    await check('estimateLeg: short hop never picks flight, any picks sensible', () => {
        const jaipur = { name: 'Jaipur', lat: 26.9124, lon: 75.7873 };
        const delhi = example.meeting;
        assert.notStrictEqual(meet.estimateLeg(jaipur, delhi, 'flight').mode, 'flight');
        assert.strictEqual(meet.estimateLeg(example.travellers[0].origin, delhi, 'any').mode, 'flight');
        assert.strictEqual(meet.estimateLeg(null, delhi, 'any'), null);
    });

    await check('mergeMeet: friend joins, newer leg wins, no duplicates', () => {
        const incoming = JSON.parse(JSON.stringify(example));
        incoming.updatedAt = 200;
        incoming.travellers[0].budget = 30000;
        incoming.travellers[0].updatedAt = 200;
        incoming.travellers.push({
            id: 'goa', name: 'Meera', origin: { name: 'Goa', lat: 15.2993, lon: 74.124 },
            transport: 'flight', budget: 22000, updatedAt: 200
        });
        const { meet: merged, changes } = meet.mergeMeet(example, incoming);
        assert.strictEqual(merged.travellers.length, 4);
        assert.strictEqual(merged.travellers.find((t) => t.id === 'heer').budget, 30000);
        assert.ok(changes.some((c) => /Meera joined/.test(c)));
        assert.ok(changes.some((c) => /Heer updated/.test(c)));
        // Same-name, different id (friend re-added themselves) merges by name.
        const again = JSON.parse(JSON.stringify(example));
        again.travellers = [{ id: 'new-id', name: 'heer', origin: example.travellers[0].origin, budget: 99999, updatedAt: 50 }];
        const r2 = meet.mergeMeet(example, again);
        assert.strictEqual(r2.meet.travellers.length, 3);
        assert.strictEqual(r2.meet.travellers[0].budget, 25000); // older update loses
        assert.ok(meet.sameMeeting(example, incoming));
        assert.ok(!meet.sameMeeting(example, { ...example, meeting: { name: 'Jaipur', lat: 26.91, lon: 75.78 } }));
    });


    await check('mergeMeet: edited budget merges back, older loses, idempotent', () => {
        const local = JSON.parse(JSON.stringify(example));
        local.travellers[1].budget = 20000; local.travellers[1].updatedAt = 1000;
        const incoming = JSON.parse(JSON.stringify(local));
        incoming.travellers[1].budget = 22000; incoming.travellers[1].updatedAt = 2000;
        incoming.updatedAt = 2000;
        const r = meet.mergeMeet(local, incoming);
        assert.strictEqual(r.meet.travellers.find((t) => t.name === 'Asha').budget, 22000);
        assert.ok(r.changes.some((c) => /Asha updated their budget ₹20,000 → ₹22,000/.test(c)), r.changes);
        assert.strictEqual(r.meet.travellers.length, 3);
        // Idempotent: merging the same link again changes nothing.
        const r2 = meet.mergeMeet(r.meet, incoming);
        assert.strictEqual(r2.meet.travellers.find((t) => t.name === 'Asha').budget, 22000);
        assert.ok(!r2.changes.some((c) => /Asha/.test(c)), r2.changes);
        // Older incoming never overwrites newer local.
        const older = JSON.parse(JSON.stringify(local));
        older.travellers[1].budget = 15000; older.travellers[1].updatedAt = 500;
        const r3 = meet.mergeMeet(r.meet, older);
        assert.strictEqual(r3.meet.travellers.find((t) => t.name === 'Asha').budget, 22000);
    });

    await check('typed budget 22000 is authoritative through payload + merge', () => {
        assert.strictEqual(meet.parseBudgetInput('22000'), 22000);
        assert.strictEqual(meet.parseBudgetInput('22,000'), 22000);
        assert.strictEqual(meet.parseBudgetInput('₹22000'), 22000);
        assert.strictEqual(meet.parseBudgetInput(''), null);
        assert.strictEqual(meet.parseBudgetInput(22000), 22000);
        // Simulate Asha typing 22000 over 20000 then immediate Copy:
        // field edit replaces, stamps newer, id preserved.
        const asha = { ...example.travellers[1], budget: 20000, updatedAt: 1000 };
        meet.applyTravellerEdit(asha, 'budget', '22000', 2000);
        assert.strictEqual(asha.budget, 22000);
        assert.strictEqual(asha.id, 'blr');
        assert.ok(asha.updatedAt >= 2000);
        // Share payload sanitize carries exact typed budget + updatedAt.
        const payload = meet.sanitizeMeet({ ...example, travellers: [example.travellers[0], asha, example.travellers[2]], updatedAt: 2000 });
        assert.strictEqual(payload.travellers[1].budget, 22000);
        assert.strictEqual(payload.travellers[1].updatedAt, asha.updatedAt);
        // Organizer merge: newer wins, banner lists change, idempotent.
        const r = meet.mergeMeet(example, payload);
        assert.strictEqual(r.meet.travellers.find((t) => t.id === 'blr').budget, 22000);
        assert.ok(r.changes.some((c) => /Asha updated their budget ₹20,000 → ₹22,000/.test(c)), r.changes);
        const r2 = meet.mergeMeet(r.meet, payload);
        assert.ok(!r2.changes.some((c) => /Asha/.test(c)), r2.changes);
        // Rename Heer -> Asha-style: stable id survives, no duplicate.
        const renamed = JSON.parse(JSON.stringify(example));
        renamed.travellers[0] = { ...renamed.travellers[0], name: 'Asha Heer', budget: 26000, updatedAt: 3000 };
        const r3 = meet.mergeMeet(example, renamed);
        assert.strictEqual(r3.meet.travellers.length, 3);
        assert.strictEqual(r3.meet.travellers[0].id, 'heer');
        assert.strictEqual(r3.meet.travellers[0].name, 'Asha Heer');
        assert.strictEqual(r3.meet.travellers[0].budget, 26000);
        // Renamed + regenerated id still matches by unique origin.
        const regen = JSON.parse(JSON.stringify(example));
        regen.travellers[1] = { ...regen.travellers[1], id: 'brand-new', name: 'Asha K', budget: 22000, updatedAt: 4000 };
        const r4 = meet.mergeMeet(example, regen);
        assert.strictEqual(r4.meet.travellers.length, 3);
        assert.strictEqual(r4.meet.travellers[1].id, 'blr');
        assert.strictEqual(r4.meet.travellers[1].budget, 22000);
    });

    await check('spot quality: exit/odd entries dropped, strict nearest-first', () => {
        const delhi = { lat: 28.6139, lon: 77.2090 };
        const food = meet.rankSpots('food', [
            { name: 'Exit from PM Museum', category: 'amenity', type: 'cafe', lat: 28.614, lon: 77.209 },
            { name: 'Far Famous', category: 'amenity', type: 'restaurant', lat: 28.65, lon: 77.25, tags: { cuisine: 'indian', website: 'x', opening_hours: 'Mo-Su' } },
            { name: 'Near Plain', category: 'amenity', type: 'restaurant', lat: 28.62, lon: 77.215 }
        ], delhi);
        assert.deepStrictEqual(food.map((x) => x.name), ['Near Plain', 'Far Famous']);
        assert.ok(food[0].dist < food[1].dist);
    });

    await check('blank/draft traveller does not change shared split or phases data', () => {
        const withBlank = JSON.parse(JSON.stringify(example));
        withBlank.travellers.push({ id: 'blank', name: '', origin: null, draft: true, updatedAt: 300 });
        withBlank.travellers.push({ id: 'half', name: 'Half', origin: null, draft: true, updatedAt: 300 });
        const rows = meet.budgetSummary(withBlank);
        assert.strictEqual(rows.length, 5); // draft cards stay editable, aligned
        assert.deepStrictEqual(rows.slice(0, 3).map((r) => r.share), [10000, 10000, 10000]);
        assert.strictEqual(rows[3].complete, false);
        assert.strictEqual(rows[3].share, null);
        assert.strictEqual(rows[4].complete, false);
        // Share payload sanitize drops incomplete travellers entirely.
        assert.strictEqual(meet.sanitizeMeet(withBlank).travellers.length, 3);
        assert.strictEqual(meet.sanitizeMeet(withBlank, { keepIncomplete: true }).travellers.length, 5);
        // Merge ignores incoming incomplete travellers.
        const merged = meet.mergeMeet(example, withBlank);
        assert.strictEqual(merged.meet.travellers.length, 3);
    });

    await check('unified road distance: OSRM km used in leg + budget', () => {
        const rows = meet.budgetSummary(example, { heer: { km: 1323, hours: 23.5, real: true } });
        assert.strictEqual(rows[0].leg.roadKm, 1323);
        assert.strictEqual(rows[0].leg.roadReal, true);
        assert.strictEqual(rows[0].leg.drivingHours, 23.5);
        assert.strictEqual(rows[0].leg.mode, 'flight'); // transport estimate stays separate
        assert.ok(rows[0].leg.hours < 5, 'flight hours, not driving hours');
        const est = meet.estimateLeg(example.travellers[0].origin, example.meeting, 'flight');
        assert.ok(est.roadKm > 1400 && !est.roadReal); // labelled estimate until OSRM lands
    });

    await check('spot quality: generic/non-retail dropped, central markets kept', () => {
        const delhi = { lat: 28.6139, lon: 77.2090 };
        const shopping = meet.rankSpots('shopping', [
            { name: 'Nebula Infotech', category: 'office', type: 'it', lat: 28.55, lon: 77.25 },
            { name: 'Market', category: 'landuse', type: 'retail', lat: 28.60, lon: 77.20 },
            { name: 'the shopping mall', category: 'shop', type: 'mall', lat: 28.50, lon: 77.30 },
            { name: 'Janpath Old Mini Market', category: 'amenity', type: 'marketplace', lat: 28.628, lon: 77.219 },
            { name: 'Delhi Emporium', category: 'shop', type: 'department_store', lat: 28.628, lon: 77.219 },
            { name: 'Raju Handicrafts', category: 'shop', type: 'gift', lat: 28.630, lon: 77.220 }
        ], delhi);
        assert.deepStrictEqual(shopping.map((x) => x.name).sort(),
            ['Delhi Emporium', 'Janpath Old Mini Market', 'Raju Handicrafts']);
        assert.ok(shopping.every((x) => x.dist < 3));
        const food = meet.rankSpots('food', [
            { name: 'Some Road', category: 'highway', type: 'residential', lat: 28.614, lon: 77.209 },
            { name: 'Saravana Bhavan', category: 'amenity', type: 'restaurant', lat: 28.627, lon: 77.219, tags: { cuisine: 'indian' } }
        ], delhi);
        assert.deepStrictEqual(food.map((x) => x.name), ['Saravana Bhavan']);
    });

    // --- Share payload v2 + v1 backward compat (group.js in a VM) --------
    await check('group payload v2 carries meet; v1 links still decode', async () => {
        const store = new Map();
        const sandbox = {
            console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Blob, Response,
            CompressionStream: typeof CompressionStream !== 'undefined' ? CompressionStream : undefined,
            DecompressionStream: typeof DecompressionStream !== 'undefined' ? DecompressionStream : undefined,
            btoa, atob,
            localStorage: {
                getItem: (k) => (store.has(k) ? store.get(k) : null),
                setItem: (k, v) => store.set(k, String(v)),
                removeItem: (k) => store.delete(k)
            },
            document: {
                readyState: 'complete',
                getElementById: () => null,
                addEventListener: () => {}
            },
            location: { origin: 'https://heerlalala.github.io', pathname: '/trip-planner/', hash: '' },
            history: { replaceState: () => {} },
            navigator: {}
        };
        sandbox.window = sandbox;
        sandbox.window.addEventListener = () => {};
        vm.createContext(sandbox);
        const root = path.join(__dirname, '..');
        vm.runInContext(fs.readFileSync(path.join(root, 'meet.js'), 'utf8'), sandbox);
        // meet.js init needs DOM elements; getElementById null -> card null -> returns.
        vm.runInContext(fs.readFileSync(path.join(root, 'group.js'), 'utf8'), sandbox);
        const G = sandbox.window.VoyageGroup;
        assert.ok(G, 'VoyageGroup exposed');

        const bundle = {
            by: 'Heer', m: example,
            t: {
                stops: [{ name: 'Mumbai', lat: 19.076, lon: 72.8777 }, { name: 'Delhi', lat: 28.6139, lon: 77.209 }],
                origin: { name: 'Mumbai', lat: 19.076, lon: 72.8777 },
                destination: { name: 'Delhi', lat: 28.6139, lon: 77.209 },
                days: 6, budget: 25000, styles: [], categories: []
            },
            s: '2026-12-22', x: [],
            w: [{ title: 'Karim’s', lat: 28.65, lon: 77.23, priority: 'must', by: 'Heer', votes: ['Heer'] }]
        };
        const encoded = await G.encodePayload(bundle);
        const decoded = await G.decodePayload(encoded);
        assert.strictEqual(decoded.v, 2);
        assert.strictEqual(decoded.m.meeting.name, 'Delhi');
        assert.strictEqual(decoded.m.travellers.length, 3);
        assert.strictEqual(decoded.m.onward.name, 'Manali');
        assert.strictEqual(decoded.m.travellers[1].budget, 20000);
        assert.strictEqual(decoded.m.travellers[1].updatedAt, 100);
        assert.strictEqual(decoded.w[0].title, 'Karim’s');
        console.log('   share link length:', ('https://heerlalala.github.io/trip-planner/#trip=' + encoded).length);

        // Hand-built v1 payload (pre-meet-up format) must still open.
        const v1 = { v: 1, by: 'Heer', t: bundle.t, s: '2026-12-22', x: [], w: bundle.w };
        const v1Encoded = 'u' + Buffer.from(JSON.stringify(v1), 'utf8').toString('base64url');
        const v1Decoded = await G.decodePayload(v1Encoded);
        assert.strictEqual(v1Decoded.t.destination.name, 'Delhi');
        assert.strictEqual(v1Decoded.m, null);
    });


    await check('meetFitView frames full markers at India scale, not Arabia-China', () => {
        const pts = [[28.6139, 77.209], [19.076, 72.8777], [12.9716, 77.5946],
            [17.385, 78.4867], [32.2396, 77.1887]];
        const proj = (lat, lon, zoom) => {
            const r = lat * Math.PI / 180, w = 256 * 2 ** zoom;
            return [(lon + 180) / 360 * w,
                (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * w];
        };
        // Full marker bbox (34px pin + border/shadow, half-extent 22px),
        // not just centres: Bengaluru/Manali icons clipped at zoom 6.0.
        const assertMarkersInside = (view, size) => {
            const [cx, cy] = proj(view.center.lat, view.center.lon, view.zoom);
            for (const [lat, lon] of pts) {
                const [x, y] = proj(lat, lon, view.zoom);
                assert.ok(Math.abs(x - cx) + 22 <= size.x / 2 + 0.5, 'marker bbox x inside');
                assert.ok(Math.abs(y - cy) + 22 <= size.y / 2 + 0.5, 'marker bbox y inside');
            }
        };
        // Desktop 1520x959, 20x44px padding: exact fit ~5.866 snaps to
        // zoom 5.9, ~35.8deg span, full markers inside.
        const v = meet.meetFitView(pts, { x: 1520, y: 959 });
        assert.ok(v, 'view computed');
        assert.ok(v.zoom >= 5.8 && v.zoom <= 5.9, 'desktop zoom ' + v.zoom);
        const lngSpan = 1520 / (256 * 2 ** v.zoom) * 360;
        assert.ok(lngSpan >= 34 && lngSpan <= 36, 'visible longitude span ' + lngSpan);
        assert.ok(v.center.lat > 20 && v.center.lat < 25, v.center);
        assert.ok(v.center.lon > 73 && v.center.lon < 78, v.center);
        assert.deepStrictEqual(
            [v.bounds.south, v.bounds.north, v.bounds.west, v.bounds.east],
            [12.9716, 32.2396, 72.8777, 78.4867]);
        assertMarkersInside(v, { x: 1520, y: 959 });
        // Phone 390x700: full markers inside at India scale.
        const m = meet.meetFitView(pts, { x: 390, y: 700 });
        assert.ok(m.zoom >= 5.2 && m.zoom <= 5.5, 'mobile zoom ' + m.zoom);
        assertMarkersInside(m, { x: 390, y: 700 });
        // Explicit 20x44 padding matches the default.
        assert.strictEqual(meet.meetFitView(pts, { x: 1520, y: 959 },
            { paddingX: 20, paddingY: 44, markerHalf: 22 }).zoom, v.zoom);
        // Junk/stray points are rejected, never widen the frame.
        const junk = meet.meetFitView([...pts, [999, 999], [NaN, 0]], { x: 1520, y: 959 });
        assert.strictEqual(junk.zoom, v.zoom);
        assert.strictEqual(meet.meetFitView([], { x: 800, y: 600 }), null);
        // Leaflet must allow the fractional zooms meetFitView returns.
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
        assert.ok(/zoomSnap:\s*0\.1\b/.test(appJs), 'Leaflet zoomSnap 0.1');
    });

    await check('CSS regression: final header wrap rules come after older nowrap', () => {
        const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
        const marker = 'Final header-clipping fix (must stay last)';
        const finalAt = css.lastIndexOf(marker);
        assert.ok(finalAt > 0, 'final header block present');
        assert.ok(finalAt > css.lastIndexOf('.plan-meta-chunk { white-space: nowrap; }'),
            'final rules after older nowrap chunk rule');
        assert.ok(finalAt > css.lastIndexOf('.plan-title-main { white-space: nowrap; }'),
            'final rules after older nowrap title rule');
        const tail = css.slice(finalAt);
        for (const needle of [
            '.trip-plan, .plan-header, .plan-header > div:first-child',
            'width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box;',
            '.plan-meta, .plan-day-summary',
            'flex-wrap: wrap',
            '.plan-meta-chunk, .plan-day-summary .plan-meta-chunk',
            'white-space: normal; overflow-wrap: anywhere;',
            '.plan-header-actions',
            'flex: 1 1 100%; width: 100%;'
        ]) assert.ok(tail.includes(needle), 'final CSS missing: ' + needle);
    });

    // --- Events backend ----------------------------------------------------
    await check('validateQuery: defaults, caps, rejects junk', () => {
        assert.ok(events.validateQuery({}).error);
        assert.ok(events.validateQuery({ city: 'Delhi', lat: 999, lon: 0 }).error);
        assert.ok(events.validateQuery({ city: 'Delhi', start: '2026-12-25', end: '2026-12-22' }).error);
        const ok = events.validateQuery({ city: 'Delhi', start: '2026-12-22', category: 'concerts', limit: 99 });
        assert.strictEqual(ok.end, '2026-12-28');
        assert.strictEqual(ok.limit, 30);
        assert.strictEqual(events.validateQuery({ city: 'Delhi', category: 'nope' }).category, 'all');
    });

    await check('no key configured -> honest 503, no listings', async () => {
        const r = await events.handleEvents({ city: 'Delhi' }, {});
        assert.strictEqual(r.status, 503);
        assert.strictEqual(r.body.error, 'events_backend_not_configured');
        assert.ok(!r.body.events);
    });

    await check('AllEvents adapter: params, state mapping, normalization (mock)', async () => {
        const seen = [];
        const mockFetch = async (url, opts) => {
            seen.push({ url: String(url), key: opts.headers['X-API-Key'] });
            return {
                status: 200,
                json: async () => ({
                    error: 0, credits_used: 1, data: [{
                        event_id: '123', eventname: 'Mock Concert (test fixture)',
                        event_url: 'https://allevents.in/delhi/mock/123?utm_source=ae_api',
                        start_at: '2026-12-23T19:00:00+05:30', end_at: '2026-12-23T22:00:00+05:30',
                        display: { short: 'Wed, 23 Dec • 7:00PM' },
                        venue: { name: 'Mock Hall', city: 'Delhi', latitude: 28.6, longitude: 77.2 },
                        categories: ['music'], thumb_url: 'https://example.com/t.jpg',
                        price: { label: 'INR 1,500' },
                        tickets: { ticket_url: 'https://allevents.in/tickets/123?utm_source=ae_api' }
                    }]
                })
            };
        };
        const r = await events.handleEvents(
            { city: 'Delhi', start: '2026-12-22', end: '2026-12-25', category: 'concerts', limit: 10 },
            { ALLEVENTS_API_KEY: 'test-key-not-real' }, mockFetch);
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.body.count, 1);
        assert.strictEqual(r.body.events[0].title, 'Mock Concert (test fixture)');
        assert.strictEqual(r.body.events[0].venue, 'Mock Hall');
        assert.strictEqual(r.body.events[0].source, 'AllEvents');
        assert.ok(seen[0].url.includes('state=Delhi'));
        assert.ok(seen[0].url.includes('category=music'));
        assert.ok(seen[0].url.includes('sdate=2026-12-22'));
        assert.strictEqual(seen[0].key, 'test-key-not-real');
    });

    await check('AllEvents no-events + upstream errors are graceful', async () => {
        const empty = async () => ({ status: 200, json: async () => ({ error: 1, code: 'no_events_found', data: [] }) });
        const r1 = await events.handleEvents({ city: 'Jaipur', start: '2026-12-22' },
            { ALLEVENTS_API_KEY: 'k' }, empty);
        assert.strictEqual(r1.status, 200);
        assert.strictEqual(r1.body.count, 0);
        const boom = async () => ({ status: 402, json: async () => ({ error: 1, code: 'credits_exhausted', message: 'no credits' }) });
        const r2 = await events.handleEvents({ city: 'Mumbai', start: '2026-12-22' },
            { ALLEVENTS_API_KEY: 'k' }, boom);
        assert.strictEqual(r2.status, 402);
        assert.strictEqual(r2.body.error, 'credits_exhausted');
    });

    await check('Ticketmaster adapter normalization (mock)', async () => {
        const mockFetch = async () => ({
            status: 200,
            json: async () => ({
                _embedded: {
                    events: [{
                        id: 'tm1', name: 'Mock Gig (test fixture)', url: 'https://ticketmaster.example/e/1',
                        dates: { start: { dateTime: '2026-12-23T14:00:00Z' } },
                        images: [{ ratio: '16_9', url: 'https://example.com/i.jpg' }],
                        classifications: [{ segment: { name: 'Music' } }],
                        _embedded: { venues: [{ name: 'Mock Arena', city: { name: 'Dubai' }, location: { latitude: '25.2', longitude: '55.27' } }] }
                    }]
                }
            })
        });
        const r = await events.handleEvents(
            { city: 'Dubai', lat: 25.2, lon: 55.27, start: '2026-12-22', category: 'concerts' },
            { EVENTS_PROVIDER: 'ticketmaster', TICKETMASTER_API_KEY: 'k' }, mockFetch);
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.body.events[0].venue, 'Mock Arena');
        assert.strictEqual(r.body.events[0].source, 'Ticketmaster');
    });

    console.log(`\nAll ${passed} tests passed.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
