# Voyage backend spine — ready to deploy after Heer approval

Stack ₹0: Firebase Spark (Auth Google, Firestore, FCM; no card, no Blaze/Functions) + Cloudflare Workers free gateway (secrets, rate limits, events/places/flights/hotels/AI proxies).
Blocked only on: Heer creates/approves Firebase project + Cloudflare account (she owns them, MFA on). No paid account/card.
Data model, rules, invites (hashed token, expiry/revoke, viewer default), presence heartbeat, activity feed, notifications batching: see workspace voyage-architecture-data-plan.md.
Worker endpoints: /events /places /flights /hotels /ai-coach — auth verify Firebase ID token + trip membership, schema validation, per-user/IP/trip caps, kill switches, source+freshness labels, never invent inventory.
Frontend modules ready to integrate: MapLibre/OpenFreeMap visual map with Leaflet fallback; personalisation profile + explainable ranking; community highlights (tried/rating/review/photos, moderated, consented); hotels/transport compare cards (estimates + deep links, cached affiliate later).
