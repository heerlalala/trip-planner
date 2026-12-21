# Voyage real event listings — backend guide

Voyage is a static site, so real dated event listings need one tiny backend
function that holds the provider API key. That function is
[`api/events.js`](api/events.js) (no dependencies). **No key ever goes in this
repo, in chat, or in the browser.** Until a backend is deployed and configured,
Voyage honestly shows real venues + date-aware search links and invents nothing.

## What the research found (Dec 2026)

| Source | India listings? | Cost | Verdict |
|---|---|---|---|
| **AllEvents** (allevents.in) | Yes — Delhi/Jaipur/Mumbai/Goa/Bengaluru/Hyderabad city pages with concerts, comedy, theatre | 100 free trial credits (no card, does not renew); paid prices only visible after signup | **Primary adapter.** Only credible India source with date + city + category search, venue, start time and ticket URL |
| Ticketmaster Discovery | No — 25 markets, India not among them | Free, 5,000 calls/day | Optional adapter for non-India trips only |
| Eventbrite | No public search since Dec 2019 (org-scoped only) | — | Not usable for discovery |
| PredictHQ | Yes, but demand intelligence, no ticket URL, sales pricing | Trial, then sales | Not a listings source for Voyage |
| BookMyShow / District / Paytm Insider / Skillbox / Townscript | Best catalogues, no public discovery API found | — | Partnership outreach only, later |
| Explara Publisher API | Possibly, docs stale (2016), token access unclear | Said to be free | Worth one test email later; not built on |

Sources: AllEvents docs https://developer.allevents.in/docs.md ·
Ticketmaster FAQ https://developer.ticketmaster.com/support/faq ·
Eventbrite API terms https://support.eventbrite.com/hc/en-us/articles/34860283116434-API-Terms-of-Use ·
PredictHQ pricing https://www.predicthq.com/pricing

AllEvents credit notes: page size max 10, example calls cost 1 credit,
cached repeats (8h) / empty results / errors cost 0. The backend therefore
caches 6 hours in-instance plus CDN `s-maxage`, fetches at most 3 pages
(30 listings), and the frontend only calls it when the user taps
“Find real listings” or changes category after loading listings.
Treat the 100-credit trial as validation, not a launch budget.

## Deploy (needs Heer's approval — accounts, keys, any payment)

Recommended host: **Cloudflare Workers** (100k requests/day free, no
commercial-use ban, no project pausing). Vercel Functions also work with the
handler as-is (Hobby plan is personal/non-commercial). Supabase Edge
Functions work too but free projects pause after ~1 week idle.

### Option A — Vercel (fastest with this repo shape)
1. Heer approves + signs in to Vercel, imports this repo (or a copy) as a project.
2. Project → Settings → Environment Variables, add:
   - `ALLEVENTS_API_KEY` = the AllEvents key (pasted by Heer, never in chat)
   - `ALLOWED_ORIGIN` = `https://heerlalala.github.io`
   - optional `EVENTS_PROVIDER` = `allevents` (default) or `ticketmaster`
     (+ `TICKETMASTER_API_KEY` if using Ticketmaster for non-India trips)
3. Deploy. The function is served at `https://<project>.vercel.app/api/events`.
4. Test: `curl "https://<project>.vercel.app/api/events?city=Delhi&start=2026-12-22&end=2026-12-25&category=concerts"`
   Expect `{"ok":true,"provider":"allevents",...}` or a clear upstream error.

### Option B — Cloudflare Workers
1. Heer approves + creates a free Cloudflare account.
2. Wrap `handleEvents` from `api/events.js` in a Worker `fetch` handler
   (same query params, JSON response, CORS headers), or ask Muse to add
   `worker.js` + `wrangler.toml` at deploy time.
3. Set the secret: `wrangler secret put ALLEVENTS_API_KEY` (Heer pastes it).
4. Deploy, test the same curl against the Worker URL.

### Option C — Supabase Edge Functions
1. Heer approves; create project, deploy a Deno function calling the same
   provider logic, `supabase secrets set ALLEVENTS_API_KEY=...`,
   deploy with `--no-verify-jwt` for a public read-only proxy.
2. Mind the free-project pausing behaviour for a public site.

## Switch listings on in Voyage
- Per browser (testing): “Happening on your dates” → “Events listings
  backend” → paste the deployed API URL (not a key) → Save →
  “Find real listings”.
- For everyone: set `window.VOYAGE_EVENTS_API_URL` in `index.html` to the
  deployed URL and push. That URL is public and safe; the key stays server-side.

## Before paying for anything, check in the AllEvents portal
Basic/Growth prices, India coverage scope (few cities vs whole country),
per-call credit cost, rate limits, API terms/display rules, and validate
category slugs (`music`, `exhibitions`, `theatre`, `festivals`,
`food-drinks`, `sports` are the adapter's current mapping) plus
Delhi/New Delhi and Goa/Panaji city naming with the trial credits.
Report back to Heer before any payment decision.
