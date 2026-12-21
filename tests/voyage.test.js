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
        assert.strictEqual(decoded.w[0].title, 'Karim’s');
        console.log('   share link length:', ('https://heerlalala.github.io/trip-planner/#trip=' + encoded).length);

        // Hand-built v1 payload (pre-meet-up format) must still open.
        const v1 = { v: 1, by: 'Heer', t: bundle.t, s: '2026-12-22', x: [], w: bundle.w };
        const v1Encoded = 'u' + Buffer.from(JSON.stringify(v1), 'utf8').toString('base64url');
        const v1Decoded = await G.decodePayload(v1Encoded);
        assert.strictEqual(v1Decoded.t.destination.name, 'Delhi');
        assert.strictEqual(v1Decoded.m, null);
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
