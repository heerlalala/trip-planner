/* Voyage events backend (serverless, no dependencies).
 *
 * Deploy this one function (Vercel / Cloudflare-compatible handler shape is
 * documented in EVENTS_BACKEND.md) and keep provider keys ONLY in env vars:
 *   ALLEVENTS_API_KEY     - primary, real India coverage (allevents.in)
 *   TICKETMASTER_API_KEY  - optional, no India coverage; non-India trips
 *   EVENTS_PROVIDER       - optional: "allevents" (default) | "ticketmaster"
 *   ALLOWED_ORIGIN        - optional CORS origin, default the GitHub Pages site
 *
 * GET /api/events?city=Delhi&lat=28.61&lon=77.20&start=2026-12-22&end=2026-12-25
 *                 &category=concerts&limit=20
 * -> { ok, provider, city, start, end, category, count, events: [...] }
 * Events are normalized: {id,title,start,end,display,venue,city,lat,lon,
 * url,ticketUrl,category,categories,source,image,priceLabel}
 * No key configured -> 503 {ok:false,error:"events_backend_not_configured"}
 * so the static site falls back honestly to venues + search links.
 */
'use strict';

const CATEGORY_MAP = {
    all: { allevents: '', ticketmaster: '' },
    concerts: { allevents: 'music', ticketmaster: 'music' },
    art: { allevents: 'exhibitions', ticketmaster: 'arts & theatre' },
    theatre: { allevents: 'theatre', ticketmaster: 'arts & theatre' },
    festivals: { allevents: 'festivals', ticketmaster: 'miscellaneous' },
    food: { allevents: 'food-drinks', ticketmaster: 'miscellaneous' },
    sports: { allevents: 'sports', ticketmaster: 'sports' }
};
// AllEvents wants city+state+country; without state many cities 400.
const INDIA_STATES = {
    delhi: 'Delhi', 'new delhi': 'Delhi', jaipur: 'Rajasthan', mumbai: 'Maharashtra',
    bengaluru: 'Karnataka', bangalore: 'Karnataka', hyderabad: 'Telangana',
    goa: 'Goa', panaji: 'Goa', pune: 'Maharashtra', udaipur: 'Rajasthan',
    chennai: 'Tamil Nadu', kolkata: 'West Bengal', ahmedabad: 'Gujarat',
    kochi: 'Kerala', lucknow: 'Uttar Pradesh', indore: 'Madhya Pradesh',
    chandigarh: 'Chandigarh', manali: 'Himachal Pradesh', shimla: 'Himachal Pradesh'
};

function isoDate(v) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
}
function addDays(iso, days) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

function validateQuery(q) {
    q = q || {};
    const city = String(q.city || '').trim().slice(0, 80);
    if (!city) return { error: 'city is required' };
    const lat = q.lat == null || q.lat === '' ? null : Number(q.lat);
    const lon = q.lon == null || q.lon === '' ? null : Number(q.lon);
    if ((lat == null) !== (lon == null)) return { error: 'lat and lon must be sent together' };
    if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90
        || !Number.isFinite(lon) || lon < -180 || lon > 180)) {
        return { error: 'lat/lon out of range' };
    }
    const today = new Date().toISOString().slice(0, 10);
    const start = isoDate(q.start) || today;
    let end = isoDate(q.end) || addDays(start, 6);
    if (end < start) return { error: 'end must be on or after start' };
    if (end > addDays(start, 62)) end = addDays(start, 62); // cap range/credits
    const category = CATEGORY_MAP[String(q.category || 'all').toLowerCase()]
        ? String(q.category || 'all').toLowerCase() : 'all';
    const limit = Math.max(1, Math.min(30, Number(q.limit) || 20));
    const country = String(q.country || 'India').trim().slice(0, 60) || 'India';
    return { city, lat, lon, start, end, category, limit, country };
}

function normalizeAllEventsEvent(ev) {
    if (!ev || !ev.eventname) return null;
    const venue = ev.venue || {};
    return {
        id: String(ev.event_id || ''),
        title: String(ev.eventname),
        start: ev.start_at || null,
        end: ev.end_at || null,
        display: (ev.display && (ev.display.short || ev.display.full)) || null,
        venue: venue.name || null,
        city: venue.city || null,
        lat: Number.isFinite(venue.latitude) ? venue.latitude : null,
        lon: Number.isFinite(venue.longitude) ? venue.longitude : null,
        url: ev.event_url || null,
        ticketUrl: (ev.tickets && ev.tickets.ticket_url) || ev.event_url || null,
        category: (ev.categories && ev.categories[0]) || null,
        categories: Array.isArray(ev.categories) ? ev.categories : [],
        source: 'AllEvents',
        image: ev.thumb_url || ev.banner_url || null,
        priceLabel: (ev.price && ev.price.label) || null
    };
}

function normalizeTicketmasterEvent(ev) {
    if (!ev || !ev.name) return null;
    const venue = ev._embedded && ev._embedded.venues && ev._embedded.venues[0];
    const start = ev.dates && ev.dates.start;
    const image = Array.isArray(ev.images) && ev.images.length
        ? (ev.images.find((i) => i.ratio === '16_9') || ev.images[0]).url : null;
    return {
        id: String(ev.id || ''),
        title: String(ev.name),
        start: start ? (start.dateTime || (start.localDate ? start.localDate + 'T' + (start.localTime || '19:00:00') : null)) : null,
        end: null,
        display: null,
        venue: venue ? venue.name : null,
        city: venue && venue.city ? venue.city.name : null,
        lat: venue && venue.location ? Number(venue.location.latitude) : null,
        lon: venue && venue.location ? Number(venue.location.longitude) : null,
        url: ev.url || null,
        ticketUrl: ev.url || null,
        category: ev.classifications && ev.classifications[0] && ev.classifications[0].segment
            ? ev.classifications[0].segment.name : null,
        categories: [],
        source: 'Ticketmaster',
        image,
        priceLabel: null
    };
}

async function fetchJson(url, options, fetchImpl) {
    const doFetch = fetchImpl || fetch;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    try {
        const res = await doFetch(url, { ...(options || {}), signal: ctrl ? ctrl.signal : undefined });
        const body = await res.json().catch(() => null);
        return { status: res.status, body };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchAllEvents(input, apiKey, fetchImpl) {
    const pages = Math.ceil(input.limit / 10); // AllEvents page size max 10
    const events = [];
    let creditsUsed = 0;
    for (let page = 0; page < pages; page++) {
        const params = new URLSearchParams({
            city: input.city,
            country: input.country,
            sdate: input.start,
            edate: input.end,
            sort: 'date',
            page: String(page),
            reqRows: '10'
        });
        const state = INDIA_STATES[input.city.trim().toLowerCase()];
        if (state && /^india$/i.test(input.country)) params.set('state', state);
        const cat = CATEGORY_MAP[input.category].allevents;
        if (cat) params.set('category', cat);
        const { status, body } = await fetchJson(
            `https://developer.allevents.in/v1/events/list_es?${params}`,
            { headers: { 'X-API-Key': apiKey, Accept: 'application/json' } },
            fetchImpl
        );
        if (!body || (body.error && body.error > 0)) {
            const code = body && body.code;
            if (code === 'no_events_found' || code === 'not_in_coverage' || code === 'end_of_results') break;
            const err = new Error((body && body.message) || `AllEvents upstream error (${status})`);
            err.status = status >= 400 && status < 600 ? status : 502;
            err.code = code || 'upstream_error';
            throw err;
        }
        creditsUsed += Number(body.credits_used) || 0;
        const rows = Array.isArray(body.data) ? body.data : [];
        events.push(...rows.map(normalizeAllEventsEvent).filter(Boolean));
        if (rows.length < 10 || events.length >= input.limit) break;
    }
    return { events: events.slice(0, input.limit), creditsUsed };
}

async function fetchTicketmaster(input, apiKey, fetchImpl) {
    const params = new URLSearchParams({
        apikey: apiKey,
        size: String(input.limit),
        sort: 'date,asc',
        startDateTime: input.start + 'T00:00:00Z',
        endDateTime: input.end + 'T23:59:59Z'
    });
    if (input.lat != null) {
        params.set('latlong', `${input.lat},${input.lon}`);
        params.set('radius', '50');
        params.set('unit', 'km');
    } else {
        params.set('city', input.city);
    }
    const cat = CATEGORY_MAP[input.category].ticketmaster;
    if (cat) params.set('classificationName', cat);
    const { status, body } = await fetchJson(
        `https://app.ticketmaster.com/discovery/v2/events.json?${params}`,
        { headers: { Accept: 'application/json' } },
        fetchImpl
    );
    if (status !== 200 || !body) {
        const err = new Error(`Ticketmaster upstream error (${status})`);
        err.status = status >= 400 && status < 600 ? status : 502;
        err.code = 'upstream_error';
        throw err;
    }
    const rows = (body._embedded && body._embedded.events) || [];
    return { events: rows.map(normalizeTicketmasterEvent).filter(Boolean), creditsUsed: null };
}

// Small in-instance cache: AllEvents credits are the scarce resource.
const cache = new Map();
const CACHE_MS = 6 * 60 * 60 * 1000;

async function handleEvents(query, env, fetchImpl) {
    env = env || {};
    const input = validateQuery(query);
    if (input.error) return { status: 400, body: { ok: false, error: input.error } };
    const provider = String(env.EVENTS_PROVIDER || 'allevents').toLowerCase();
    const key = provider === 'ticketmaster' ? env.TICKETMASTER_API_KEY : env.ALLEVENTS_API_KEY;
    if (!key) {
        return {
            status: 503,
            body: {
                ok: false,
                error: 'events_backend_not_configured',
                message: 'Real event listings are not switched on yet. See EVENTS_BACKEND.md.'
            }
        };
    }
    const cacheKey = [provider, input.city.toLowerCase(), input.start, input.end,
        input.category, input.limit].join('|');
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) {
        return { status: 200, body: { ...hit.body, cached: true } };
    }
    try {
        const result = provider === 'ticketmaster'
            ? await fetchTicketmaster(input, key, fetchImpl)
            : await fetchAllEvents(input, key, fetchImpl);
        const body = {
            ok: true,
            provider,
            city: input.city,
            start: input.start,
            end: input.end,
            category: input.category,
            count: result.events.length,
            creditsUsed: result.creditsUsed,
            events: result.events
        };
        cache.set(cacheKey, { at: Date.now(), body });
        return { status: 200, body };
    } catch (e) {
        return {
            status: e.status || 502,
            body: { ok: false, error: e.code || 'upstream_error', message: e.message }
        };
    }
}

// Vercel-style Node handler (also works on other Node serverless hosts).
async function handler(req, res) {
    const origin = process.env.ALLOWED_ORIGIN || 'https://heerlalala.github.io';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
    if (req.method !== 'GET') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'method_not_allowed' }));
        return;
    }
    const url = new URL(req.url, 'http://localhost');
    const query = Object.fromEntries(url.searchParams.entries());
    const { status, body } = await handleEvents(query, process.env);
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    if (status === 200) {
        res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
    }
    res.end(JSON.stringify(body));
}

module.exports = handler;
module.exports._test = {
    validateQuery, normalizeAllEventsEvent, normalizeTicketmasterEvent,
    fetchAllEvents, fetchTicketmaster, handleEvents, CATEGORY_MAP, INDIA_STATES
};
