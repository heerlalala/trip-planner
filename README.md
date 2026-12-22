# Voyage — Smart Trip Planner

Plan the entire trip together: what's happening on your dates, places you're craving, routes and timings, group wishlist, convergence meet-up trips with per-person budgets, and shared itinerary.

Live: https://heerlalala.github.io/trip-planner/
Author: Heer Shah (https://github.com/heerlalala)

## What works today
- Map-first route planning (Leaflet + OpenStreetMap, Nominatim, OSRM, Overpass — no API keys)
- Explore Places timed itinerary, cravings near destination, add specific places/events
- Group share-link wishlist merge with votes; convergence trips (multi-origin, meeting city, per-person budgets, onward leg)
- Events venues + honest search links on your dates; backend-ready events API (undeployed)
- localStorage persistence, clear trip, copy plan as text
- Hotels/transport: labelled estimates + deep links only — no transactions, no invented live fares

## Honesty rules
Never invent places, fares, ratings or events. Every price/rating/event carries source + freshness + live/cached/estimated label.

## Roadmap
Firebase Spark (Auth/Firestore/FCM, ₹0 no card) + Cloudflare Workers free gateway for live collaborators, notifications, events/places/flights/hotels/AI coach. Google Places deferred until billing approval. AI auto-book later, after trust.

## Licence
All rights reserved — see LICENSE. Built by Heer Shah.


## Voyage Plus (23 Dec 2026)
Compare stays/transport via honest provider search links (no transactions, no invented fares), personalisation from travel styles/budget, community highlights saved locally, and MapLibre vector-map preview. Live collaborators/notifications await Firebase approval — see BACKEND-SPINE.md.
