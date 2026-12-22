
// ========================================
// CONFIGURATION
// ========================================

const CONFIG = {
    map: {
        defaultCenter: [20.5937, 78.9629], // India center
        defaultZoom: 5,
        // OpenStreetMap standard tiles: free, no API key. Subdomains are
        // ONLY a/b/c — there is no 'd' host, and requesting it left black
        // checkerboard holes. (CARTO basemaps now serve an API-key watermark.)
        tileLayer: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    },
    search: {
        debounceMs: 700,  // Restored to 700ms to comply with Nominatim usage policy and prevent IP blocks
        nominatimUrl: 'https://nominatim.openstreetmap.org/search'
    },
    overpass: {
        url: 'https://overpass-api.de/api/interpreter'
    },
    poi: {
        searchRadius: 3000, // 3km: lighter Overpass queries that actually return
        maxResults: 50
    }
};

// POI type mappings with Overpass tags
const POI_TYPES = {
    food: {
        icon: '🍽️',
        color: '#ef4444',
        tags: ['amenity=restaurant', 'amenity=fast_food', 'amenity=food_court'],
        name: 'Restaurant'
    },
    cafe: {
        icon: '☕',
        color: '#f59e0b',
        tags: ['amenity=cafe', 'shop=coffee'],
        name: 'Cafe'
    },
    dessert: {
        icon: '🍦',
        color: '#fb7185',
        tags: ['amenity=ice_cream', 'shop=ice_cream', 'shop=confectionery', 'shop=pastry', 'shop=chocolate'],
        name: 'Ice cream & Dessert'
    },
    shop: {
        icon: '🛍️',
        color: '#3b82f6',
        tags: ['shop=mall', 'shop=department_store', 'shop=supermarket', 'shop=clothes'],
        name: 'Shop'
    },
    luxury: {
        icon: '💎',
        color: '#a855f7',
        tags: ['shop=jewelry', 'shop=boutique', 'shop=watches', 'amenity=spa'],
        name: 'Luxury'
    },
    landmark: {
        icon: '🏛️',
        color: '#06b6d4',
        tags: ['tourism=attraction', 'tourism=museum', 'historic=monument', 'tourism=viewpoint'],
        name: 'Landmark'
    },
    hotel: {
        icon: '🏨',
        color: '#22c55e',
        tags: ['tourism=hotel', 'tourism=guest_house', 'tourism=hostel'],
        name: 'Hotel'
    },
    nature: {
        icon: '🌳',
        color: '#10b981',
        tags: ['leisure=park', 'tourism=camp_site', 'tourism=picnic_site', 'natural=beach'],
        name: 'Nature & Parks'
    },
    nightlife: {
        icon: '🍺',
        color: '#f43f5e',
        tags: ['amenity=pub', 'amenity=bar', 'amenity=nightclub'],
        name: 'Nightlife'
    },
    adventure: {
        icon: '🎡',
        color: '#ec4899',
        tags: ['leisure=theme_park', 'tourism=zoo', 'leisure=playground'],
        name: 'Adventure'
    }
};

const BUDGET_LEVELS = {
    1: { name: 'Economy', class: 'economy', symbol: '₹' },
    2: { name: 'Moderate', class: 'moderate', symbol: '₹₹' },
    3: { name: 'Premium', class: 'premium', symbol: '₹₹₹' },
    4: { name: 'Luxury', class: 'luxury', symbol: '₹₹₹₹' }
};

// ========================================
// APPLICATION STATE
// ========================================

const state = {
    map: null,
    markers: {
        stops: [],
        pois: []
    },
    route: {
        polyline: null,
        stops: []
    },
    trip: {
        days: 3,
        budget: 25000
    },
    search: {
        timeout: null,
        originResults: [],
        destinationResults: []
    },
    selectedCategories: new Set(['food', 'cafe', 'landmark', 'nature']),
    selectedStyles: new Set(['adventure']),
    isAddingStop: false,
    currentOrigin: null,
    currentDestination: null
};

// ========================================
// TRAVEL STYLES (multi-select)
// ========================================

// POI categories that make sense for each style (auto-enabled in Explore when a style is switched on)
const STYLE_CATEGORIES = {
    adventure: ['adventure', 'nature'],
    relaxed: ['nature', 'cafe'],
    cultural: ['landmark'],
    foodie: ['food', 'cafe', 'dessert'],
    nature: ['nature'],
    nightlife: ['nightlife'],
    shopping: ['shop'],
    luxury: ['luxury', 'hotel']
};

// Curated itinerary trail per style
const TRAIL_THEMES = {
    foodie: {
        title: "Signature Gourmet Trail",
        desc: "A curated culinary trail linking the finest local eateries and cozy cafés found along your route.",
        color: '#f43f5e',
        labels: ["Morning Break", "Signature Lunch", "Dinner Specialty"],
        categories: ['food', 'cafe']
    },
    adventure: {
        title: "Wild Quest Trail",
        desc: "An active, outdoor-focused trail traversing scenic nature spots and high-energy local attractions.",
        color: '#ec4899',
        labels: ["Morning Trek", "Afternoon Action", "Sunset View"],
        categories: ['adventure', 'nature']
    },
    cultural: {
        title: "Chronicles Heritage Walk",
        desc: "Immerse yourself in local history, heritage architecture, and monuments along your route.",
        color: '#6366f1',
        labels: ["Historical Highlight", "Architectural Wonder", "Local Landmark"],
        categories: ['landmark']
    },
    relaxed: {
        title: "Mindful Slow Escape",
        desc: "A peaceful route designed to avoid crowds, focusing on tranquil parks, wellness, and quiet breaks.",
        color: '#10b981',
        labels: ["Serene Escape", "Cozy Retreat", "Sunset View"],
        categories: ['luxury', 'cafe', 'nature']
    },
    nature: {
        title: "Green Escape Trail",
        desc: "A refreshing route through parks, beaches, and open green spaces along your journey.",
        color: '#22c55e',
        labels: ["Fresh Air Start", "Picnic Pause", "Golden Hour"],
        categories: ['nature']
    },
    nightlife: {
        title: "After Dark Trail",
        desc: "Pubs, bars, and late-night hangouts to keep the evening alive.",
        color: '#a855f7',
        labels: ["Sundowner", "Night Out", "Last Call"],
        categories: ['nightlife']
    },
    shopping: {
        title: "Market & Mall Trail",
        desc: "Malls, supermarkets, and shopping stops worth a detour along your route.",
        color: '#3b82f6',
        labels: ["Window Shopping", "Bargain Hunt", "Last-Minute Finds"],
        categories: ['shop']
    },
    luxury: {
        title: "Indulgence Trail",
        desc: "Spas, boutiques, and upscale stays for a pampered journey.",
        color: '#eab308',
        labels: ["Spa Moment", "Boutique Browse", "Elegant Evening"],
        categories: ['luxury', 'hotel']
    }
};

// Generic (non-city-specific) route advice per style
const STYLE_ROUTE_ADVICE = {
    adventure: "Adventure routes often feature rugged terrain. Ensure your vehicle has decent ground clearance, keep offline maps downloaded, and carry an emergency tire inflator.",
    relaxed: "Plan a relaxed pace with structured 20-minute rest breaks for every 2 hours of driving. Look for scenic bypasses instead of busy expressways.",
    cultural: "Look out for historic transit links, such as local passenger ferries or vintage toy trains, which offer an authentic cultural introduction to the region.",
    foodie: "Map your itinerary around iconic highway dhabas and historical street vendors. Avoid generic highway food courts to get the real local flavor.",
    nature: "Start early to catch the best light and cooler temperatures, carry water and a basic first-aid kit, and check park timings and entry rules before heading out.",
    nightlife: "Plan your return before the evening starts: book a cab in advance, avoid driving after drinking, and check closing times for venues along the way.",
    shopping: "Visit markets early to beat the crowds and get better bargains, carry some cash for small vendors, and leave boot space for purchases.",
    luxury: "Pre-book private transfers or chauffeured cars, confirm hotel check-in times in advance, and choose scenic expressway stretches over congested shortcuts."
};

// Spotlight tips for styles that have no city-specific text
const EXTRA_STYLE_SPOTLIGHTS = {
    nature: {
        title: "🌲 Nature Spotlight: Parks & Open Skies",
        advice: "Look for national parks, lakes, and sunrise viewpoints near your stops. Carry reusable water bottles, wear sturdy footwear, and respect wildlife and trail rules."
    },
    nightlife: {
        title: "🍺 Nightlife Spotlight: Evenings Out",
        advice: "Check reviews for rooftop bars, live-music venues, and lively night markets. Go in a group, keep a ride booked for the way back, and carry ID."
    },
    shopping: {
        title: "🛍️ Shopping Spotlight: Markets & Malls",
        advice: "Mix a big mall for comfort with a local bazaar for handicrafts, textiles, and street finds. Bargain politely at markets and compare prices before buying."
    },
    luxury: {
        title: "💎 Luxury Spotlight: Pampered Stays",
        advice: "Book a heritage hotel or spa resort in advance, ask about airport pick-ups and chef's-table dinners, and look for sunrise or sunset experiences included in the stay."
    }
};

function getSelectedStyles() {
    const styles = Array.from(state.selectedStyles);
    return styles.length > 0 ? styles : ['adventure'];
}

// Switch on the POI categories that belong to a style (additive only, never turns anything off)
function enableCategoriesForStyle(style) {
    (STYLE_CATEGORIES[style] || []).forEach(category => {
        if (state.selectedCategories.has(category)) return;
        const el = document.querySelector(`.poi-category[data-category="${category}"]`);
        if (!el) return;
        const input = el.querySelector('input');
        if (input) input.checked = true;
        el.classList.add('active');
        state.selectedCategories.add(category);
    });
}

// ========================================
// INITIALIZATION
// ========================================

document.addEventListener('DOMContentLoaded', () => {
    initMap();
    initEventListeners();
    restoreTripState();
    requestAnimationFrame(() => state.map && state.map.invalidateSize());
    console.log('🧭 Voyage Trip Planner initialized');
});

function initMap() {
    // Initialize Leaflet map
    state.map = L.map('map', {
        center: CONFIG.map.defaultCenter,
        zoom: CONFIG.map.defaultZoom,
        zoomControl: true,
        // Fractional zoom: integer snapping made tall India-wide fits
        // (Bengaluru->Manali) drop a whole zoom level to Arabia-China.
        // 0.1 matches meetFitView's exact-fit snapping (zoom 5.9 desktop).
        zoomSnap: 0.1,
        zoomDelta: 0.5
    });

    // Create tile layers
    state.streetLayer = L.tileLayer(CONFIG.map.tileLayer, {
        attribution: CONFIG.map.attribution,
        maxZoom: 19,
        subdomains: 'abc',
        keepBuffer: 4,
        updateWhenZooming: false,
        updateWhenIdle: false
    });
    // Retry a failed tile once (cache-busted) instead of leaving a hole
    state.streetLayer.on('tileerror', (e) => {
        const img = e.tile;
        if (img && !img.dataset.retried) {
            img.dataset.retried = '1';
            const src = img.src;
            setTimeout(() => { img.src = src + (src.includes('?') ? '&' : '?') + 'retry=1'; }, 600);
        }
    });

    // Satellite layer (using ESRI World Imagery - free for non-commercial use)
    state.satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: '&copy; Esri &mdash; Source: Esri, DigitalGlobe, GeoEye, Earthstar Geographics',
        maxZoom: 19,
        keepBuffer: 2,
        updateWhenZooming: false
    });
    state.satelliteLayer.on('tileerror', (e) => {
        const img = e.tile;
        if (img && !img.dataset.retried) {
            img.dataset.retried = '1';
            const src = img.src;
            setTimeout(() => { img.src = src + (src.includes('?') ? '&' : '?') + 'retry=1'; }, 600);
        }
    });

    // Add street layer by default
    state.streetLayer.addTo(state.map);
    state.currentLayer = 'street';

    // Map click handler for adding stops
    state.map.on('click', handleMapClick);

    // Try to get user's location (only when there is no saved trip to restore)
    let hasSavedTrip = false;
    try { hasSavedTrip = !!localStorage.getItem(TRIP_STORAGE_KEY) || /(?:^#|&)trip=/.test(location.hash || ''); } catch (e) { /* ignore */ }
    if (!hasSavedTrip && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                // A late geolocation answer must never override a trip the
                // user has already started selecting.
                if (state.currentOrigin || state.currentDestination || state.route.stops.length) return;
                const { latitude, longitude } = position.coords;
                state.map.setView([latitude, longitude], 12);
            },
            () => {
                console.log('Geolocation not available, using default center');
            },
            { timeout: 5000, maximumAge: 600000 }
        );
    }
}

// Function to switch map view
function switchToSatelliteView() {
    if (state.currentLayer !== 'satellite') {
        state.map.removeLayer(state.streetLayer);
        state.satelliteLayer.addTo(state.map);
        state.currentLayer = 'satellite';
    }
}

function switchToStreetView() {
    if (state.currentLayer !== 'street') {
        state.map.removeLayer(state.satelliteLayer);
        state.streetLayer.addTo(state.map);
        state.currentLayer = 'street';
    }
}

function initEventListeners() {
    // Mobile menu toggle
    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const sidebar = document.querySelector('.sidebar');

    if (mobileMenuToggle) {
        mobileMenuToggle.addEventListener('click', () => {
            mobileMenuToggle.classList.toggle('active');
            sidebar.classList.toggle('expanded');
        });

        // Close sidebar when clicking on map (mobile)
        document.getElementById('map').addEventListener('click', () => {
            if (window.innerWidth <= 768) {
                mobileMenuToggle.classList.remove('active');
                sidebar.classList.remove('expanded');
            }
        });

        // Close sidebar after selecting a destination
        const originalSelectDestination = selectDestination;
        window.selectDestination = function (result) {
            originalSelectDestination(result);
            if (window.innerWidth <= 768) {
                mobileMenuToggle.classList.remove('active');
                sidebar.classList.remove('expanded');
            }
        };
    }

    // Origin search
    const originInput = document.getElementById('origin-search');
    const debouncedOriginSearch = debounce((e) => handleSearch(e, 'origin'), CONFIG.search.debounceMs);
    originInput.addEventListener('input', (e) => debouncedOriginSearch(e));
    originInput.addEventListener('focus', () => showSearchResults('origin'));
    originInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeImmediateSearch(originInput, 'origin');
        }
    });
    originInput.addEventListener('blur', () => {
        setTimeout(() => {
            hideSearchResults('origin');
            if (originInput.value.trim() && (!state.currentOrigin || state.currentOrigin.name !== originInput.value.trim())) {
                executeImmediateSearch(originInput, 'origin', false);
            }
        }, 300);
    });

    // Destination search
    const destinationInput = document.getElementById('destination-search');
    const debouncedDestinationSearch = debounce((e) => handleSearch(e, 'destination'), CONFIG.search.debounceMs);
    destinationInput.addEventListener('input', (e) => debouncedDestinationSearch(e));
    destinationInput.addEventListener('focus', () => showSearchResults('destination'));
    destinationInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeImmediateSearch(destinationInput, 'destination');
        }
    });
    destinationInput.addEventListener('blur', () => {
        setTimeout(() => {
            hideSearchResults('destination');
            if (destinationInput.value.trim() && (!state.currentDestination || state.currentDestination.name !== destinationInput.value.trim())) {
                executeImmediateSearch(destinationInput, 'destination', false);
            }
        }, 300);
    });

    // Close dropdowns when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-input-wrapper') && !e.target.closest('.search-results')) {
            hideSearchResults('origin');
            hideSearchResults('destination');
        }
    });

    // Travel style selectors (multi-select: any number of styles, at least one stays on)
    document.querySelectorAll('.style-option').forEach(option => {
        option.addEventListener('click', (e) => {
            e.preventDefault(); // we manage checked state ourselves; avoids the label double-toggle
            const input = option.querySelector('input[type="checkbox"]');
            const style = input.value;
            const turningOn = !state.selectedStyles.has(style);

            if (!turningOn && state.selectedStyles.size === 1) return; // keep at least one style

            if (turningOn) {
                state.selectedStyles.add(style);
                enableCategoriesForStyle(style);
            } else {
                state.selectedStyles.delete(style);
            }
            input.checked = turningOn;
            option.classList.toggle('active', turningOn);
            saveTripState();

            // Refresh itinerary trails, travel costs and AI advice if they are showing
            if (document.getElementById('itinerary-panel').style.display !== 'none') {
                generateItinerary();
                renderTravelCostsAndAIAdvice();
            }
        });
    });

    // Duration controls
    document.getElementById('days-decrease').addEventListener('click', () => adjustDays(-1));
    document.getElementById('days-increase').addEventListener('click', () => adjustDays(1));

    // Budget slider
    // Budget: free-form amount, quick-pick chips, and a "no limit" switch
    let budgetFrame = null;
    const scheduleBudgetUpdate = () => {
        if (budgetFrame) return;
        budgetFrame = requestAnimationFrame(() => {
            budgetFrame = null;
            handleBudgetChange();
        });
    };
    document.getElementById('budget-input').addEventListener('input', scheduleBudgetUpdate);
    document.getElementById('budget-unlimited').addEventListener('change', handleBudgetChange);
    document.querySelectorAll('.budget-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            document.getElementById('budget-unlimited').checked = false;
            document.getElementById('budget-input').value = chip.dataset.budget;
            handleBudgetChange();
        });
    });

    // Add stop button
    document.getElementById('add-stop-btn').addEventListener('click', enableAddStopMode);
    // Add a stop by name (e.g. type "Ajmer" instead of clicking near it)
    const stopInput = document.getElementById('stop-search-input');
    const stopResults = document.getElementById('stop-search-results');
    if (stopInput && stopResults) {
        let stopSearchSeq = 0;
        const runStopSearch = debounce(async () => {
            const q = stopInput.value.trim();
            const seq = ++stopSearchSeq;
            if (q.length < 3) { stopResults.style.display = 'none'; return; }
            try {
                const results = await geocode(q, 'stop');
                if (seq !== stopSearchSeq) return;
                if (!results.length) {
                    stopResults.innerHTML = '<div class="search-result-item">No results found</div>';
                } else {
                    stopResults.innerHTML = results.map((r, i) => `
                    <div class="search-result-item" data-stop-index="${i}">
                      <span class="search-result-icon">🛑</span>
                      <div class="search-result-info">
                        <div class="search-result-name">${escapeHTML(r.display_name.split(',')[0])}</div>
                        <div class="search-result-address">${escapeHTML(r.display_name)}</div>
                      </div>
                    </div>`).join('');
                    stopResults.querySelectorAll('[data-stop-index]').forEach(item => {
                        item.addEventListener('click', () => {
                            const r = results[Number(item.dataset.stopIndex)];
                            addStop(parseFloat(r.lat), parseFloat(r.lon), r.display_name.split(',')[0], 'stop');
                            stopInput.value = '';
                            stopResults.style.display = 'none';
                        });
                    });
                }
                stopResults.style.display = 'block';
            } catch (e) { if (e.name !== 'AbortError') console.error('Stop search error:', e); }
        }, CONFIG.search.debounceMs);
        stopInput.addEventListener('input', runStopSearch);
        // Suggestions are in-flow (they expand the card), so always collapse
        // them again on outside click / Escape, not just on selection.
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.stop-search')) stopResults.style.display = 'none';
        });
        stopInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') stopResults.style.display = 'none';
        });
    }
    const clearTripBtn = document.getElementById('clear-trip-btn');
    if (clearTripBtn) clearTripBtn.addEventListener('click', clearTrip);

    // POI categories
    document.querySelectorAll('.poi-category').forEach(cat => {
        cat.addEventListener('click', () => toggleCategory(cat));
    });

    // Explore button
    document.getElementById('explore-btn').addEventListener('click', () => {
        if (window.openTripPlanner) window.openTripPlanner();
        else explorePlaces();
    });

    // Sidebar toggle (collapse/expand)
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const sidebarExpand = document.getElementById('sidebar-expand');

    if (sidebarToggle) {
        sidebarToggle.addEventListener('click', () => {
            sidebar.classList.add('collapsed');
            sidebarExpand?.classList.add('visible');
            // Refresh map size after sidebar collapse
            setTimeout(() => {
                if (state.map) state.map.invalidateSize();
            }, 350);
        });
    }

    if (sidebarExpand) {
        sidebarExpand.addEventListener('click', () => {
            sidebar.classList.remove('collapsed');
            sidebarExpand.classList.remove('visible');
            // Refresh map size after sidebar expand
            setTimeout(() => {
                if (state.map) state.map.invalidateSize();
            }, 350);
        });
    }

    // Handle window resize
    window.addEventListener('resize', () => {
        if (window.innerWidth > 768) {
            sidebar.classList.remove('expanded');
            mobileMenuToggle?.classList.remove('active');
        }
        // Invalidate map size on resize (debounced)
        debouncedInvalidateSize();
    });

    // POI Filter Widget - Close button
    const widgetClose = document.getElementById('widget-close');
    if (widgetClose) {
        widgetClose.addEventListener('click', () => {
            document.getElementById('poi-filter-widget').style.display = 'none';
        });
    }

    // POI Filter Widget - Checkbox toggles
    document.querySelectorAll('.widget-checkbox').forEach(checkbox => {
        checkbox.addEventListener('click', (e) => {
            const category = checkbox.dataset.category;
            const input = checkbox.querySelector('input');

            // Toggle visibility of markers for this category
            toggleCategoryMarkers(category, input.checked);
        });
    });
}


// ========================================
// TRIP PERSISTENCE + ROUTE SUMMARY
// ========================================
const TRIP_STORAGE_KEY = 'voyage.trip.v1';
let restoringTrip = false;

const GENERIC_STOP_NAMES = new Set(['', 'stop', 'starting point', 'unknown location']);
function isGenericStopName(name) {
    return GENERIC_STOP_NAMES.has(String(name || '').trim().toLowerCase());
}
// A/C rows must always show Mumbai/Jaipur, never a generic placeholder.
// Heal ONLY generic first/last names, and only from an origin/destination
// whose coordinates actually match that stop. Never overwrite a real name:
// during restore, Ajmer is briefly the "last" stop before Jaipur is added,
// and the old code renamed it to the destination (Mumbai/Jaipur/Jaipur bug).
function syncStopNames() {
    const stops = state.route.stops;
    if (!stops.length) return;
    const close = (a, b) => a && b && Number.isFinite(a.lat) && Number.isFinite(b.lat)
        && Math.abs(a.lat - b.lat) < 0.02 && Math.abs(a.lon - b.lon) < 0.02;
    const heal = (stop, candidate) => {
        if (!stop || !isGenericStopName(stop.name)) return;
        if (candidate && !isGenericStopName(candidate.name) && close(stop, candidate)) {
            stop.name = candidate.name;
        }
    };
    const first = stops[0];
    const last = stops[stops.length - 1];
    heal(first, state.currentOrigin);
    if (stops.length === 1) heal(first, state.currentDestination);
    else heal(last, state.currentDestination);
    // Keep endpoint state names in step only when they are the same place.
    if (state.currentOrigin && close(first, state.currentOrigin) && !isGenericStopName(first.name)) {
        state.currentOrigin.name = first.name;
    }
    if (stops.length > 1 && state.currentDestination && close(last, state.currentDestination)
        && !isGenericStopName(last.name)) {
        state.currentDestination.name = last.name;
    }
}
function notifyRouteChanged() {
    if (window.onVoyageRouteChanged) {
        try { window.onVoyageRouteChanged(); } catch (e) { /* ignore */ }
    }
}

function collectTripData() {
    syncStopNames();
    const stops = state.route.stops.map((s, i, arr) => ({
            lat: s.lat, lon: s.lon,
            name: (!isGenericStopName(s.name) ? s.name : null)
                || (i === 0 && state.currentOrigin && state.currentOrigin.name)
                || (i === arr.length - 1 && arr.length > 1 && state.currentDestination && state.currentDestination.name)
                || 'Stop'
        }));
    return {
            stops,
            origin: state.currentOrigin
                ? { ...state.currentOrigin, name: (stops[0] && !isGenericStopName(stops[0].name) && stops[0].name) || state.currentOrigin.name }
                : (stops[0] ? { lat: stops[0].lat, lon: stops[0].lon, name: stops[0].name } : null),
            destination: state.currentDestination
                ? { ...state.currentDestination, name: (stops.length > 1 && !isGenericStopName(stops[stops.length - 1].name) && stops[stops.length - 1].name) || state.currentDestination.name }
                : (stops.length > 1 ? { lat: stops[stops.length - 1].lat, lon: stops[stops.length - 1].lon, name: stops[stops.length - 1].name } : null),
            days: state.trip.days,
            budget: Number.isFinite(state.trip.budget) ? state.trip.budget : null,
            budgetUnlimited: !Number.isFinite(state.trip.budget),
            styles: Array.from(state.selectedStyles),
            categories: Array.from(state.selectedCategories)
    };
}

function saveTripState() {
    if (restoringTrip) return;
    try {
        localStorage.setItem(TRIP_STORAGE_KEY, JSON.stringify(collectTripData()));
    } catch (e) { /* storage unavailable */ }
}

function restoreTripState(dataOverride) {
    let data = dataOverride || null;
    if (!data) { try { data = JSON.parse(localStorage.getItem(TRIP_STORAGE_KEY)); } catch (e) { /* ignore */ } }
    if (!data || typeof data !== 'object') return;
    restoringTrip = true;
    try {
        if (data.days) { state.trip.days = Math.max(1, Math.min(30, data.days)); document.getElementById('days-value').textContent = state.trip.days; }
        if (Array.isArray(data.styles) && data.styles.length) {
            state.selectedStyles = new Set(data.styles);
            document.querySelectorAll('.style-option').forEach(el => {
                const input = el.querySelector('input'); const on = state.selectedStyles.has(input.value);
                input.checked = on; el.classList.toggle('active', on);
            });
        }
        if (Array.isArray(data.categories) && data.categories.length) {
            state.selectedCategories = new Set(data.categories);
            document.querySelectorAll('.poi-category').forEach(el => {
                const on = state.selectedCategories.has(el.dataset.category);
                el.classList.toggle('active', on);
                const input = el.querySelector('input'); if (input) input.checked = on;
            });
        }
        if (data.budgetUnlimited || data.budget) {
            document.getElementById('budget-unlimited').checked = !!data.budgetUnlimited;
            if (data.budget) document.getElementById('budget-input').value = data.budget;
            handleBudgetChange();
        }
        state.currentOrigin = data.origin || null;
        state.currentDestination = data.destination || null;
        if (state.currentOrigin) document.getElementById('origin-search').value = state.currentOrigin.name || '';
        if (state.currentDestination) document.getElementById('destination-search').value = state.currentDestination.name || '';
        const stops = Array.isArray(data.stops) ? data.stops.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon)) : [];
        stops.forEach((s, i) => {
            const fallbackName = i === 0 && state.currentOrigin ? state.currentOrigin.name
                : i === stops.length - 1 && state.currentDestination ? state.currentDestination.name : 'Stop';
            addStop(s.lat, s.lon, !isGenericStopName(s.name) ? s.name : fallbackName, i === 0 ? 'start' : i === stops.length - 1 ? 'end' : 'stop', true);
        });
        if (stops.length) {
            const fitRoute = () => {
                if (!state.map) return;
                state.map.invalidateSize();
                const b = L.latLngBounds(stops.map(s => [s.lat, s.lon]));
                state.map.fitBounds(b.pad(0.15), { animate: false });
            };
            requestAnimationFrame(fitRoute);
            setTimeout(fitRoute, 350);
        }
        if (state.currentDestination) prefetchDestinationPlaces(state.currentDestination);
    } catch (e) { console.warn('Could not restore saved trip', e); }
    restoringTrip = false;
    updateStopsList();
}

function clearTrip() {
    try { localStorage.removeItem(TRIP_STORAGE_KEY); } catch (e) { /* ignore */ }
    state.route.stops.forEach(s => state.map.removeLayer(s.marker));
    state.route.stops = []; state.markers.stops = [];
    if (state.route.polyline) { state.map.removeLayer(state.route.polyline); state.route.polyline = null; }
    state.route.actualDistance = null; state.route.actualDuration = null;
    state.currentOrigin = null; state.currentDestination = null;
    clearPOIMarkers();
    document.getElementById('origin-search').value = '';
    document.getElementById('destination-search').value = '';
    ['itinerary-panel', 'cost-panel', 'ai-recommendation-card'].forEach(id => {
        const el = document.getElementById(id); if (el) el.style.display = 'none';
    });
    const tp = document.getElementById('trip-plan'); if (tp) tp.innerHTML = '';
    const ic = document.getElementById('itinerary-content'); if (ic) ic.innerHTML = '';
    if (window.clearVoyageExtras) window.clearVoyageExtras();
    if (window.clearVoyagePlan) window.clearVoyagePlan();
    if (window.clearVoyageGroup) window.clearVoyageGroup();
    prefetchKey = '';
    updateStopsList();
    updateRouteSummary();
}

function fmtRouteDuration(sec) {
    const min = Math.round(sec / 60);
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}

function updateRouteSummary() {
    const el = document.getElementById('route-summary');
    if (!el) return;
    if (state.route.stops.length < 2) { el.textContent = ''; return; }
    const km = state.route.actualDistance;
    const sec = state.route.actualDuration;
    if (km && sec) el.textContent = `🚗 ${Math.round(km).toLocaleString('en-IN')} km · about ${fmtRouteDuration(sec)} driving`;
    else if (km) el.textContent = `📏 about ${Math.round(km).toLocaleString('en-IN')} km (straight-line estimate)`;
    else el.textContent = 'Calculating route…';
}

// ========================================
// SEARCH FUNCTIONALITY
// ========================================

const geocodeCache = new Map();
const geocodeControllers = {};

function cleanGeocodeResults(results, query) {
    if (!Array.isArray(results)) return [];
    const q = String(query || '').trim().toLowerCase();
    const typeRank = { city: 0, town: 1, village: 2, suburb: 3, county: 4, state_district: 5, state: 6, administrative: 7 };
    const seen = new Set();
    const cleaned = [];
    for (const r of results) {
        const lat = parseFloat(r.lat), lon = parseFloat(r.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const first = String(r.display_name || '').split(',')[0].trim().toLowerCase();
        const idKey = `${r.osm_type || ''}/${r.osm_id || ''}`;
        const placeKey = `${first}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
        if (seen.has(idKey) || seen.has(placeKey)) continue;
        seen.add(idKey); seen.add(placeKey);
        cleaned.push(r);
    }
    // Drop an administrative-area centroid (e.g. Jaipur district near Niwaru) when a
    // same-named city/town result exists: the city node is the real centre.
    const cities = cleaned.filter(r => ['city', 'town'].includes(r.type));
    const filtered = cleaned.filter(r => !(r.type === 'administrative' && cities.some(c =>
        String(c.display_name || '').split(',')[0].trim().toLowerCase() ===
        String(r.display_name || '').split(',')[0].trim().toLowerCase() &&
        Math.abs(parseFloat(c.lat) - parseFloat(r.lat)) < 1 &&
        Math.abs(parseFloat(c.lon) - parseFloat(r.lon)) < 1)));
    return filtered.sort((a, b) => {
        const score = (r) => {
            const first = String(r.display_name || '').split(',')[0].trim().toLowerCase();
            return (first === q ? 0 : 100) + (typeRank[r.type] != null ? typeRank[r.type] * 10 : 50) - (Number(r.importance) || 0);
        };
        return score(a) - score(b);
    }).slice(0, 5);
}

async function geocode(query, type) {
    const key = query.toLowerCase();
    if (geocodeCache.has(key)) return geocodeCache.get(key);
    if (geocodeControllers[type]) geocodeControllers[type].abort();
    const controller = new AbortController();
    geocodeControllers[type] = controller;
    const response = await fetch(
        `${CONFIG.search.nominatimUrl}?format=jsonv2&q=${encodeURIComponent(query)}&limit=8&addressdetails=1`,
        { signal: controller.signal }
    );
    const results = cleanGeocodeResults(await response.json(), query);
    geocodeCache.set(key, results);
    return results;
}

async function handleSearch(e, type = 'destination') {
    const query = e.target.value.trim();

    if (query.length < 3) {
        hideSearchResults(type);
        return;
    }

    // Show loading indicator
    const wrapper = e.target.closest('.search-input-wrapper');
    const icon = wrapper ? wrapper.querySelector('.search-icon') : null;
    const originalEmoji = type === 'origin' ? '🟢' : '🔴';
    if (icon) icon.textContent = '⏳';
    let aborted = false;

    try {
        const results = await geocode(query, type);

        if (type === 'origin') {
            state.search.originResults = results;
        } else {
            state.search.destinationResults = results;
        }
        displaySearchResults(results, type);
    } catch (error) {
        if (error.name === 'AbortError') aborted = true;
        else console.error('Search error:', error);
    } finally {
        if (icon && !aborted) icon.textContent = originalEmoji;
    }
}

async function executeImmediateSearch(inputElement, type, shouldFly = true) {
    const query = inputElement.value.trim();
    if (query.length < 3) return;

    // Show loading indicator
    const wrapper = inputElement.closest('.search-input-wrapper');
    const icon = wrapper ? wrapper.querySelector('.search-icon') : null;
    const originalEmoji = type === 'origin' ? '🟢' : '🔴';
    if (icon) icon.textContent = '⏳';
    let aborted = false;

    try {
        const results = await geocode(query, type);

        if (type === 'origin') {
            state.search.originResults = results;
        } else {
            state.search.destinationResults = results;
        }

        displaySearchResults(results, type);

        // Auto-select first result
        if (results.length > 0) {
            selectLocation(results[0], type, shouldFly);
        }
    } catch (error) {
        if (error.name === 'AbortError') aborted = true;
        else console.error('Search error:', error);
    } finally {
        if (icon && !aborted) icon.textContent = originalEmoji;
    }
}

function displaySearchResults(results, type = 'destination') {
    const containerId = type === 'origin' ? 'origin-search-results' : 'destination-search-results';
    const container = document.getElementById(containerId);

    if (results.length === 0) {
        container.innerHTML = '<div class="search-result-item">No results found</div>';
        container.style.display = 'block';
        return;
    }

    container.innerHTML = results.map((result, index) => `
    <div class="search-result-item" data-index="${index}" data-type="${type}">
      <span class="search-result-icon">${type === 'origin' ? '🟢' : '🔴'}</span>
      <div class="search-result-info">
        <div class="search-result-name">${escapeHTML(result.display_name.split(',')[0])}</div>
        <div class="search-result-address">${escapeHTML(result.display_name)}</div>
      </div>
    </div>
  `).join('');

    container.style.display = 'block';

    // Add click handlers
    container.querySelectorAll('.search-result-item').forEach(item => {
        item.addEventListener('click', () => {
            const index = parseInt(item.dataset.index);
            const itemType = item.dataset.type;
            const results = itemType === 'origin' ? state.search.originResults : state.search.destinationResults;
            selectLocation(results[index], itemType);
        });
    });
}

function showSearchResults(type = 'destination') {
    const containerId = type === 'origin' ? 'origin-search-results' : 'destination-search-results';
    const container = document.getElementById(containerId);
    const results = type === 'origin' ? state.search.originResults : state.search.destinationResults;
    if (results.length > 0) {
        container.style.display = 'block';
    }
}

function hideSearchResults(type = 'destination') {
    const containerId = type === 'origin' ? 'origin-search-results' : 'destination-search-results';
    document.getElementById(containerId).style.display = 'none';
}

// Once both ends of the trip are set, frame the whole A-B route instead of
// staying zoomed on whichever city was picked last. Only called from a fresh
// origin/destination selection, so it never fights later user pan/zoom.
//
// Why not a plain animated fitBounds? On a fresh selection it races the
// origin flyTo (1.5s) and the animated fitBounds inside updateRoute():
// Leaflet silently drops a setView while a zoom animation is running
// (_tryAnimatedZoom returns true without moving), and a still-running
// fly/pan frame can land after the fit — so the map ended up zoomed on
// the destination with A off-screen. Framing therefore has to be
// authoritative: stop any in-flight animation, fit instantly, then
// re-fit once layout/OSRM settle (same trick restoreTripState uses,
// which framed correctly). The deferred re-fits are cancelled the
// moment the user drags/scrolls/touches the map.
let routeFitToken = 0;
function frameRouteBoundsNow() {
    if (!state.map || state.route.stops.length < 2) return false;
    state.map.stop(); // kill any flyTo/pan still in flight
    state.map.invalidateSize({ pan: false });
    const b = L.latLngBounds(state.route.stops.map(s => [s.lat, s.lon]));
    state.map.fitBounds(b.pad(0.15), { animate: false, padding: [30, 30] });
    return true;
}
function fitRouteBoundsIfComplete() {
    if (!state.currentOrigin || !state.currentDestination || state.route.stops.length < 2) return false;
    if (!frameRouteBoundsNow()) return false;
    const token = ++routeFitToken;
    const container = state.map.getContainer();
    const cancel = () => { if (routeFitToken === token) routeFitToken++; cleanup(); };
    const cleanup = () => {
        state.map.off('dragstart', cancel);
        container.removeEventListener('wheel', cancel);
        container.removeEventListener('touchstart', cancel);
    };
    state.map.on('dragstart', cancel);
    container.addEventListener('wheel', cancel, { passive: true });
    container.addEventListener('touchstart', cancel, { passive: true });
    const refit = () => { if (routeFitToken === token) frameRouteBoundsNow(); };
    requestAnimationFrame(refit);
    setTimeout(() => { refit(); cleanup(); }, 400);
    return true;
}

function selectLocation(result, type = 'destination', shouldFly = true) {
    const lat = parseFloat(result.lat);
    const lon = parseFloat(result.lon);
    const name = result.display_name.split(',')[0];

    // Update appropriate search input
    const inputId = type === 'origin' ? 'origin-search' : 'destination-search';
    document.getElementById(inputId).value = name;
    hideSearchResults(type);

    if (type === 'origin') {
        // Handle origin selection - add as first stop
        state.currentOrigin = { lat, lon, name };

        if (state.route.stops.length === 0) {
            addStop(lat, lon, name, 'start');
        } else {
            updateStop(0, lat, lon, name);
        }

        updateStopsList(); // names show immediately on selection
        // Frame the full route if destination is already set, else pan to origin
        if (shouldFly && !fitRouteBoundsIfComplete()) {
            state.map.flyTo([lat, lon], 13, { duration: 1.5 });
        }
    } else {
        // Handle destination selection
        state.currentDestination = { lat, lon, name };

        // Add as the last stop (or second stop if only origin exists)
        if (state.route.stops.length === 0) {
            // No origin set, add destination as first stop
            addStop(lat, lon, name, 'start');
        } else if (state.route.stops.length === 1) {
            // Origin set, add destination as end
            addStop(lat, lon, name, 'end');
        } else {
            // Update the last stop with new destination
            const lastIndex = state.route.stops.length - 1;
            updateStop(lastIndex, lat, lon, name);
        }

        updateStopsList(); // names show immediately on selection
        // Frame the full route if origin is already set, else pan to destination
        if (shouldFly && !fitRouteBoundsIfComplete()) {
            state.map.flyTo([lat, lon], 13, { duration: 1.5 });
        }
        // Warm the place cache now so Explore feels instant later
        prefetchDestinationPlaces(state.currentDestination);
    }
}

// Keep selectDestination for backward compatibility
function selectDestination(result) {
    selectLocation(result, 'destination');
}

// ========================================
// TRIP DURATION
// ========================================

function adjustDays(delta) {
    const newDays = Math.max(1, Math.min(30, state.trip.days + delta));
    state.trip.days = newDays;

    const display = document.getElementById('days-value');
    display.textContent = newDays;

    // Add animation
    saveTripState();
    notifyRouteChanged(); // events dates/range depend on day count
    display.style.transform = 'scale(1.2)';
    setTimeout(() => {
        display.style.transform = 'scale(1)';
    }, 150);
}

// ========================================
// BUDGET FILTER
// ========================================

// Returns a number (any size), Infinity for "no limit", or null if the box is empty/invalid
function readBudgetFromUI() {
    if (document.getElementById('budget-unlimited').checked) return Infinity;
    const raw = parseFloat(document.getElementById('budget-input').value);
    if (!Number.isFinite(raw)) return null;
    return Math.max(1, Math.floor(raw));
}

function handleBudgetChange() {
    const value = readBudgetFromUI();
    if (value === null) return; // keep the previous budget while the box is empty or mid-edit

    state.trip.budget = value;
    const unlimited = !Number.isFinite(value);

    // Update displayed budget value
    const budgetDisplay = document.getElementById('budget-value');
    if (budgetDisplay) {
        budgetDisplay.textContent = unlimited ? 'No limit ♾️' : '₹' + value.toLocaleString('en-IN');
    }
    document.getElementById('budget-input').disabled = unlimited;
    document.querySelectorAll('.budget-chip').forEach(chip => {
        chip.classList.toggle('active', !unlimited && Number(chip.dataset.budget) === value);
    });

    saveTripState();
    // Filter visible POIs
    filterPOIsByBudget();

    // Auto-update travel costs and AI advice if visible
    const itineraryPanel = document.getElementById('itinerary-panel');
    if (itineraryPanel && itineraryPanel.style.display !== 'none') {
        debouncedRenderCosts();
    }
}

function filterPOIsByBudget() {
    state.markers.pois.forEach(marker => {
        const markerBudget = marker.options.budget || 2;
        const visible = markerBudget <= state.trip.budget;

        if (visible) {
            marker.setOpacity(1);
        } else {
            marker.setOpacity(0.2);
        }
    });
}

// ========================================
// ROUTE STOPS
// ========================================

function handleMapClick(e) {
    if (state.isAddingStop) {
        const { lat, lng } = e.latlng;

        // Reverse geocode to get location name
        reverseGeocode(lat, lng).then(name => {
            addStop(lat, lng, name);
        });

        disableAddStopMode();
    }
}

async function reverseGeocode(lat, lon) {
    try {
        // zoom=10 asks for city-level naming, so a click near Ajmer says
        // "Ajmer" instead of whichever village is closest to the click.
        const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&addressdetails=1`
        );
        const result = await response.json();
        const a = result.address || {};
        return a.city || a.town || a.municipality || a.county || a.state_district
            || result.name || result.display_name?.split(',')[0] || 'Unknown location';
    } catch (error) {
        return 'Unknown location';
    }
}

function stopMarkerIcon(index, total) {
    const label = String.fromCharCode(65 + index);
    const type = index === 0 ? 'start' : index === total - 1 && total > 1 ? 'end' : 'stop';
    return L.divIcon({
        className: 'stop-marker-icon',
        html: `<div class="stop-marker ${type}" style="width:36px;height:36px;background:${type === 'start' ? '#34d399' : type === 'end' ? '#f472b6' : '#6366f1'};border-radius:50%;display:flex;align-items:center;justify-content:center;color:white;font-weight:600;font-size:14px;box-shadow:0 4px 12px rgba(0,0,0,0.3);border:3px solid white;">${label}</div>`,
        iconSize: [36, 36], iconAnchor: [18, 18]
    });
}

function relabelStops() {
    const total = state.route.stops.length;
    state.route.stops.forEach((stop, i) => {
        stop.marker.setIcon(stopMarkerIcon(i, total));
        stop.marker.setPopupContent(`<div class="poi-popup"><div class="poi-popup-header"><div class="poi-popup-icon landmark">📍</div><div class="poi-popup-info"><h4>${escapeHTML(stop.name)}</h4><div class="poi-popup-type">Stop ${String.fromCharCode(65 + i)}</div></div></div></div>`);
    });
    state.markers.stops = state.route.stops.map(s => s.marker);
}

// Insert a middle stop where it adds the least detour, so Ajmer lands
// between Mumbai and Jaipur instead of after the destination.
function insertionIndexFor(lat, lon) {
    const stops = state.route.stops;
    if (stops.length < 2) return stops.length;
    let best = stops.length - 1, bestDetour = Infinity;
    for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i], b = stops[i + 1];
        const detour = haversineDistance(a.lat, a.lon, lat, lon) +
            haversineDistance(lat, lon, b.lat, b.lon) -
            haversineDistance(a.lat, a.lon, b.lat, b.lon);
        if (detour < bestDetour) { bestDetour = detour; best = i + 1; }
    }
    return best;
}

function addStop(lat, lon, name, type = 'stop', appendOnly = false) {
    const marker = L.marker([lat, lon], { icon: stopMarkerIcon(0, 1), zIndexOffset: 1000 }).addTo(state.map);
    marker.bindPopup('');
    const stop = { lat, lon, name, marker };
    const idx = (!appendOnly && type === 'stop') ? insertionIndexFor(lat, lon) : state.route.stops.length;
    state.route.stops.splice(idx, 0, stop);
    relabelStops();
    updateStopsList();
    updateRoute();
}

function updateStop(index, lat, lon, name) {
    const stop = state.route.stops[index];
    if (!stop) return;

    // Update marker position
    stop.marker.setLatLng([lat, lon]);

    // Update stop data
    stop.lat = lat;
    stop.lon = lon;
    stop.name = name;

    // Update UI
    updateStopsList();
    updateRoute();
}

function removeStop(index) {
    if (index < 0 || index >= state.route.stops.length) return;
    const stop = state.route.stops[index];
    state.map.removeLayer(stop.marker);
    state.route.stops.splice(index, 1);
    if (state.route.stops.length) {
        const first = state.route.stops[0], last = state.route.stops[state.route.stops.length - 1];
        state.currentOrigin = { lat: first.lat, lon: first.lon, name: first.name };
        state.currentDestination = state.route.stops.length > 1 ? { lat: last.lat, lon: last.lon, name: last.name } : null;
        document.getElementById('origin-search').value = first.name || '';
        document.getElementById('destination-search').value = state.currentDestination ? last.name || '' : '';
    } else {
        state.currentOrigin = null; state.currentDestination = null;
    }
    relabelStops();
    updateStopsList();
    updateRoute();
}

function updateStopsList() {
    syncStopNames();
    const list = document.getElementById('stops-list');

    if (state.route.stops.length === 0) {
        list.innerHTML = `
      <li class="stop-item">
        <div class="stop-marker start">A</div>
        <div class="stop-info">
          <div class="stop-name">Starting Point</div>
          <div class="stop-details">Click on map to set</div>
        </div>
      </li>
    `;
        updateRouteSummary();
        saveTripState();
        notifyRouteChanged();
        return;
    }

    list.innerHTML = state.route.stops.map((stop, index) => {
        const label = String.fromCharCode(65 + index);
        const type = index === 0 ? 'start' : index === state.route.stops.length - 1 && state.route.stops.length > 1 ? 'end' : '';

        const endpointName = index === 0
            ? ((state.currentOrigin && state.currentOrigin.name)
                || (state.route.stops.length === 1 && state.currentDestination && state.currentDestination.name))
            : index === state.route.stops.length - 1
                ? (state.currentDestination && state.currentDestination.name) : null;
        const displayName = !isGenericStopName(stop.name) ? stop.name
            : (!isGenericStopName(endpointName) ? endpointName : 'Stop');
        return `
      <li class="stop-item" data-index="${index}">
        <div class="stop-marker ${type}">${label}</div>
        <div class="stop-info">
          <div class="stop-name">${escapeHTML(displayName)}</div>
          <div class="stop-details">Stop ${index + 1} of ${state.route.stops.length}</div>
        </div>
        <button class="stop-remove" onclick="removeStop(${index})">✕</button>
      </li>
    `;
    }).join('');
    updateRouteSummary();
    saveTripState();
    notifyRouteChanged();
}

const osrmCache = new Map();

async function getOSRMRoute(coordinates, signal) {
    if (coordinates.length < 2) return null;
    const coordsString = coordinates.map(c => `${c[1]},${c[0]}`).join(';');
    if (osrmCache.has(coordsString)) return osrmCache.get(coordsString);
    const url = `https://router.project-osrm.org/route/v1/driving/${coordsString}?overview=full&geometries=geojson`;

    try {
        const response = await fetch(url, { signal });
        const data = await response.json();
        if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
            const route = data.routes[0];
            const distanceKm = route.distance / 1000;
            const durationSec = route.duration;
            const geojson = route.geometry;
            const result = {
                coordinates: geojson.coordinates.map(c => [c[1], c[0]]),
                distance: distanceKm,
                duration: durationSec
            };
            osrmCache.set(coordsString, result);
            return result;
        }
    } catch (e) {
        if (e.name !== 'AbortError') {
            console.error("OSRM routing failed, falling back to straight lines:", e);
        }
    }
    return null;
}

async function updateRoute() {
    // Cancel any routing request still in flight; only the newest one may draw
    if (state.route.controller) state.route.controller.abort();
    const controller = new AbortController();
    state.route.controller = controller;

    // Remove existing polyline
    if (state.route.polyline) {
        state.map.removeLayer(state.route.polyline);
    }

    if (state.route.stops.length < 2) {
        state.route.actualDistance = null; state.route.actualDuration = null;
        updateRouteSummary();
        return;
    }

    // Create baseline straight polyline from stops as loading fallback
    const latlngs = state.route.stops.map(stop => [stop.lat, stop.lon]);

    state.route.polyline = L.polyline(latlngs, {
        color: '#6366f1',
        weight: 4,
        opacity: 0.5,
        dashArray: '5, 10',
        className: 'route-line-animated'
    }).addTo(state.map);

    // Fit map to show entire route. Instant + stop() first: an animated
    // fit here races the origin flyTo and the selection fit, and Leaflet
    // drops setView calls made while a zoom animation is running.
    state.map.stop();
    state.map.fitBounds(state.route.polyline.getBounds().pad(0.1), { animate: false, padding: [30, 30] });

    // Try OSRM routing
    const osrmData = await getOSRMRoute(latlngs, controller.signal);
    if (controller.signal.aborted) return; // superseded by a newer updateRoute()
    if (osrmData) {
        state.map.removeLayer(state.route.polyline);
        state.route.polyline = L.polyline(osrmData.coordinates, {
            color: '#6366f1',
            weight: 5,
            opacity: 0.9,
            className: 'route-line-animated'
        }).addTo(state.map);

        // Store real distance and duration
        state.route.actualDistance = osrmData.distance;
        state.route.actualDuration = osrmData.duration;
    } else {
        // Fallback
        state.route.actualDistance = calculateRouteDistance();
        state.route.actualDuration = null;
    }

    updateRouteSummary();
    requestAnimationFrame(() => state.map && state.map.invalidateSize());
    // Auto-update itinerary cost calculator if it's already visible
    const itineraryPanel = document.getElementById('itinerary-panel');
    if (itineraryPanel && itineraryPanel.style.display !== 'none') {
        renderTravelCostsAndAIAdvice();
        // Keep the summary card in sync with Your Route (stops + real km)
        const ic = document.getElementById('itinerary-content');
        if (ic && ic.innerHTML && lastSearchPoints) generateItinerary(lastSearchPoints);
    }
}

function enableAddStopMode() {
    state.isAddingStop = true;
    document.body.style.cursor = 'crosshair';

    const btn = document.getElementById('add-stop-btn');
    btn.innerHTML = '<span>📍</span> Click on map...';
    btn.classList.add('active');
}

function disableAddStopMode() {
    state.isAddingStop = false;
    document.body.style.cursor = '';

    const btn = document.getElementById('add-stop-btn');
    btn.innerHTML = '<span>+</span> Add a stop on the map';
    btn.classList.remove('active');
}

// ========================================
// POI CATEGORIES
// ========================================

function toggleCategory(element) {
    const category = element.dataset.category;
    const checkbox = element.querySelector('input');

    checkbox.checked = !checkbox.checked;
    element.classList.toggle('active', checkbox.checked);

    if (checkbox.checked) {
        state.selectedCategories.add(category);
    } else {
        state.selectedCategories.delete(category);
    }
    saveTripState();
}

// ========================================
// EXPLORE POIs
// ========================================

function showExploreError() {
    const panel = document.getElementById('itinerary-panel');
    const content = document.getElementById('itinerary-content');
    if (panel) panel.style.display = 'block';
    if (!content) return;
    content.innerHTML = `<div class="itinerary-empty">⚠️ We couldn't reach the live map data just now, so we're showing no places rather than made-up ones.
        <button type="button" class="craving-link" id="explore-retry">Try again</button></div>`;
    const retry = document.getElementById('explore-retry');
    if (retry) retry.addEventListener('click', explorePlaces);
}

let exploreToken = 0;
let lastSearchPoints = null;
let exploreRunning = false;
async function explorePlaces() {
    if (exploreRunning) return;
    exploreRunning = true;
    const myToken = ++exploreToken;
    try { return await explorePlacesInner(myToken); }
    finally { if (myToken === exploreToken) exploreRunning = false; }
}

async function explorePlacesInner(myToken) {
    // Meet-up mode: Explore follows the meeting city (+ onward) even when
    // From/To are empty. Never a silent no-op.
    const meetCtx = window.VoyageMeet && window.VoyageMeet.context ? window.VoyageMeet.context() : null;
    if (state.route.stops.length === 0 && !state.currentDestination && !meetCtx) {
        alert('Please select a destination first, or turn on Meet-up mode and pick a meeting city.');
        const destInput = document.getElementById('destination-search');
        if (destInput) destInput.focus();
        return;
    }

    const btn = document.getElementById('explore-btn');
    const spinnerHTML = '<span class="spinner" style="width:18px;height:18px;border-width:2px;"></span> ';
    btn.innerHTML = spinnerHTML + 'Searching...';
    btn.disabled = true;
    // Keep the user informed if the public map servers are slow
    const progressTimers = [
        setTimeout(() => { btn.innerHTML = spinnerHTML + 'Almost there...'; }, 2500),
        setTimeout(() => { btn.innerHTML = spinnerHTML + 'Finding real places...'; }, 5000)
    ];

    // Clear existing POI markers and any old error card (never stack errors)
    clearPOIMarkers();
    const oldContent = document.getElementById('itinerary-content');
    if (oldContent) oldContent.innerHTML = '';

    // Get all search points (stops + intermediate points along the route)
    let searchPoints = [];

    if (state.route.stops.length > 0) {
        // Add all stops
        searchPoints = [...state.route.stops];

        // Add intermediate points along the route between each stop
        for (let i = 0; i < state.route.stops.length - 1; i++) {
            const from = state.route.stops[i];
            const to = state.route.stops[i + 1];
            const intermediates = getIntermediatePoints(from, to, 3); // 3 points between each stop
            searchPoints.push(...intermediates);
        }
    } else if (state.currentDestination) {
        searchPoints = [state.currentDestination];
    } else if (meetCtx) {
        // Explore plans the together days in the meeting city only. The
        // onward leg (e.g. Manali) is a later phase — including it here
        // scattered POI pins and framed the map on the onward cluster.
        searchPoints = [{ lat: meetCtx.lat, lon: meetCtx.lon, name: meetCtx.name }];
        if (window.prefetchDestinationPlaces) prefetchDestinationPlaces(searchPoints[0]);
    }

    try {
        // Sync widget checkboxes with sidebar selections before fetching
        syncWidgetWithSidebar();

        // Fetch POIs in bulk using a single optimized request (up to 15x faster and avoids rate limits!)
        const categoriesArray = Array.from(state.selectedCategories);
        try {
            await fetchPOIsInBulk(searchPoints, categoriesArray);
        } catch (apiError) {
            console.warn('Place data failed:', apiError);
            if (myToken === exploreToken) showExploreError();
            return;
        }
        if (myToken !== exploreToken) return;

        console.log(`Found ${state.markers.pois.length} POIs at ${searchPoints.length} locations`);

        // Show message if no POIs found
        if (state.markers.pois.length === 0) {
            alert('No places found in this area. This region may have limited data in OpenStreetMap. Try searching in a major city.');
        }

        // Show POI filter widget
        document.getElementById('poi-filter-widget').style.display = 'block';

        // Filter by budget
        filterPOIsByBudget();

        // Zoom to fit all POI markers
        zoomToFitPOIs(searchPoints[0]);


        // Generate and display itinerary
        lastSearchPoints = searchPoints;
        generateItinerary(searchPoints);

        // Render travel costs and AI advice
        renderTravelCostsAndAIAdvice();

    } catch (error) {
        console.error('Error fetching POIs:', error);
        alert('Error: ' + error.message + '\n' + (error.stack ? error.stack.split('\n').slice(0, 3).join('\n') : ''));
    } finally {
        progressTimers.forEach(clearTimeout);
        btn.innerHTML = '<span>✨</span> Explore Places';
        btn.disabled = false;
    }
}

const overpassCache = new Map();
const OVERPASS_STORAGE_KEY = 'voyage.overpass.v1';
const OVERPASS_SERVERS = [
    CONFIG.overpass.url,
    'https://lz4.overpass-api.de/api/interpreter',
    'https://z.overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
];
const OVERPASS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour (open/closed status is always computed live)
const OVERPASS_CACHE_MAX_ENTRIES = 8;

// Small string hash so cache keys stay short (cyrb53)
function hashString(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + '-' + str.length;
}

function readPersistentOverpassCache() {
    try {
        return JSON.parse(localStorage.getItem(OVERPASS_STORAGE_KEY)) || {};
    } catch (e) {
        return {};
    }
}

// Memory first, then localStorage (survives page reloads); stale entries are ignored
function getCachedOverpass(query) {
    if (overpassCache.has(query)) return overpassCache.get(query);
    const entry = readPersistentOverpassCache()[hashString(query)];
    if (entry && Date.now() - entry.t < OVERPASS_CACHE_TTL_MS) {
        overpassCache.set(query, entry.d);
        return entry.d;
    }
    return null;
}

function setCachedOverpass(query, json) {
    if (overpassCache.size >= 20) overpassCache.delete(overpassCache.keys().next().value);
    overpassCache.set(query, json);
    try {
        const store = readPersistentOverpassCache();
        store[hashString(query)] = { t: Date.now(), d: json };
        // keep only the newest few entries to stay well inside the storage quota
        Object.entries(store)
            .sort((a, b) => b[1].t - a[1].t)
            .slice(OVERPASS_CACHE_MAX_ENTRIES)
            .forEach(([key]) => delete store[key]);
        localStorage.setItem(OVERPASS_STORAGE_KEY, JSON.stringify(store));
    } catch (e) {
        // storage full or unavailable: the in-memory cache still works
    }
}

let overpassQueue = Promise.resolve();

function fetchOverpass(query, servers, onError, options) {
    const cached = getCachedOverpass(query);
    if (cached) return Promise.resolve(cached);
    // Serialize: one Overpass request at a time. Hedging the same heavy query
    // to four servers at once is what got us rate-limited / 502s.
    const run = async () => {
        const again = getCachedOverpass(query);
        if (again) return again;
        const perServerMs = Math.min((options && options.timeoutMs) || 20000, 20000);
        const deadline = Date.now() + ((options && options.deadlineMs) || perServerMs * servers.length);
        const tryServers = servers.slice(0, (options && options.maxServers) || servers.length);
        let lastError = null;
        for (const url of tryServers) {
            const remaining = deadline - Date.now();
            if (remaining <= 500) break;
            const controller = new AbortController();
            const kill = setTimeout(() => controller.abort(), Math.min(perServerMs, remaining));
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    body: `data=${encodeURIComponent(query)}`,
                    signal: controller.signal
                });
                if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
                const json = await response.json();
                if (!json || !json.elements) throw new Error('Malformed Overpass response');
                setCachedOverpass(query, json);
                return json;
            } catch (e) {
                lastError = e;
                if (onError) onError(e.message);
                console.warn(`Overpass failed at ${url}, trying next server...`, e);
            } finally { clearTimeout(kill); }
        }
        throw lastError || new Error('All Overpass servers failed');
    };
    const result = overpassQueue.then(run, run);
    overpassQueue = result.catch(() => {});
    return result;
}

// ---- Nominatim fallback (same OpenStreetMap data, lighter search) ----
// Used only when Overpass is busy/down, so Explore/cravings still return
// real places instead of an error. Sequential + cached to respect the
// Nominatim usage policy (max ~1 request/second).
const nominatimCache = new Map();
const NOMINATIM_STORAGE_KEY = 'voyage.places.v2';
const NOMINATIM_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // places move slowly; hours are computed live from tags
let lastNominatimAt = 0;

// Priority scheduler: user searches jump ahead of background prefetch,
// while still respecting Nominatim's ~1 request/second policy.
const nominatimJobs = [];
let nominatimRunning = false;
function enqueueNominatim(run, priority) {
    return new Promise((resolve, reject) => {
        const job = { run, resolve, reject };
        if (priority === 'low') nominatimJobs.push(job);
        else {
            const i = nominatimJobs.findIndex(j => j.low);
            if (i === -1) nominatimJobs.push(job); else nominatimJobs.splice(i, 0, job);
        }
        if (priority === 'low') job.low = true;
        pumpNominatim();
    });
}
async function pumpNominatim() {
    if (nominatimRunning) return;
    const job = nominatimJobs.shift();
    if (!job) return;
    nominatimRunning = true;
    try {
        const wait = Math.max(0, 1050 - (Date.now() - lastNominatimAt));
        if (wait) await new Promise(r => setTimeout(r, wait));
        lastNominatimAt = Date.now();
        job.resolve(await job.run());
    } catch (e) { job.reject(e); }
    nominatimRunning = false;
    pumpNominatim();
}

function readPersistentPlaces() {
    try { return JSON.parse(localStorage.getItem(NOMINATIM_STORAGE_KEY)) || {}; } catch (e) { return {}; }
}
function getCachedPlaces(cacheKey) {
    if (nominatimCache.has(cacheKey)) return nominatimCache.get(cacheKey);
    const entry = readPersistentPlaces()[hashString(cacheKey)];
    if (entry && Date.now() - entry.t < NOMINATIM_CACHE_TTL_MS) {
        nominatimCache.set(cacheKey, entry.d);
        return entry.d;
    }
    return null;
}
function setCachedPlaces(cacheKey, places) {
    nominatimCache.set(cacheKey, places);
    try {
        const store = readPersistentPlaces();
        store[hashString(cacheKey)] = { t: Date.now(), d: places };
        Object.entries(store).sort((a, b) => b[1].t - a[1].t).slice(24)
            .forEach(([key]) => delete store[key]);
        localStorage.setItem(NOMINATIM_STORAGE_KEY, JSON.stringify(store));
    } catch (e) { /* quota: memory cache still works */ }
}

function dedupePlaces(list, opts) {
    const seen = new Set(); const out = [];
    const uniqueNames = !!(opts && opts.uniqueNames);
    for (const p of list || []) {
        if (!p || !p.name || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
        const normName = String(p.name).trim().toLowerCase().replace(/\s+/g, ' ');
        const key = uniqueNames ? `name|${normName}` : `${normName}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
        const idKey = p.id ? String(p.id) : '';
        if (seen.has(key) || (idKey && seen.has(idKey))) continue;
        seen.add(key); if (idKey) seen.add(idKey);
        out.push(p);
    }
    return out;
}

// Only real named venues count as places. Streets, areas and boundaries
// (e.g. "Mirza Ismail Road" returned for an ice-cream search) are dropped.
const VENUE_CLASSES = new Set(['amenity', 'tourism', 'leisure', 'shop', 'craft', 'historic', 'natural', 'man_made', 'office', 'healthcare']);
function isRealVenue(it) {
    if (!it) return false;
    const cls = it.category || it.class; // Nominatim jsonv2 calls it "category"
    if (!cls || !VENUE_CLASSES.has(cls)) return false;
    if (!String(it.name || '').trim()) return false; // unnamed node would borrow its street's name
    if (['road', 'street', 'residential', 'administrative'].includes(it.type)) return false;
    return true;
}

function searchPlacesNear(term, center, radiusMeters, limit, forcedTags, opts) {
    const cacheKey = `${String(term).toLowerCase()}|${center.lat.toFixed(3)},${center.lon.toFixed(3)}|${radiusMeters}|${limit}`;
    const cached = getCachedPlaces(cacheKey);
    if (cached) return Promise.resolve(cached);
    const run = async () => {
        const again = getCachedPlaces(cacheKey);
        if (again) return again;
        const dLat = radiusMeters / 111320;
        const dLon = radiusMeters / (111320 * Math.max(0.2, Math.cos(center.lat * Math.PI / 180)));
        const viewbox = `${center.lon - dLon},${center.lat + dLat},${center.lon + dLon},${center.lat - dLat}`;
        const url = `${CONFIG.search.nominatimUrl}?format=jsonv2&q=${encodeURIComponent(term)}&limit=${limit || 20}&viewbox=${viewbox}&bounded=1&extratags=1`;
        const ctrl = new AbortController();
        const kill = setTimeout(() => ctrl.abort(), 8000);
        let data;
        try {
            const res = await fetch(url, { signal: ctrl.signal });
            if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
            data = await res.json();
        } finally { clearTimeout(kill); }
        const places = dedupePlaces((Array.isArray(data) ? data : []).filter(isRealVenue).map(it => {
            const tags = Object.assign({}, it.extratags || {}, forcedTags || {});
            tags.name = it.name || String(it.display_name || '').split(',')[0].trim();
            if (it.type && !forcedTags) {
                const cls = it.category || it.class; if (VENUE_CLASSES.has(cls)) tags[cls] = it.type;
            }
            return {
                id: `${it.osm_type || 'n'}/${it.osm_id || tags.name}`,
                type: it.osm_type || 'node', lat: Number(it.lat), lon: Number(it.lon),
                name: tags.name, tags
            };
        }).filter(p => haversineDistance(center.lat, center.lon, p.lat, p.lon) * 1000 <= radiusMeters * 1.15));
        setCachedPlaces(cacheKey, places);
        return places;
    };
    return enqueueNominatim(run, opts && opts.priority);
}

// Several search terms for one craving (e.g. biryani recall), merged + deduped.
// Stops early once we have enough real places, so it stays fast.
async function searchPlacesNearTerms(terms, center, radiusMeters, limit, opts) {
    const all = [];
    for (const term of terms) {
        try {
            const found = await searchPlacesNear(term, center, radiusMeters, limit, null, opts);
            all.push(...found);
        } catch (e) { console.warn('Place search failed for', term, e); }
        if (dedupePlaces(all, { uniqueNames: true }).length >= 8) break;
    }
    return dedupePlaces(all, { uniqueNames: true });
}

// Race two data paths; first result with real places wins, the loser keeps
// running in the background only to warm the cache. This is what stops
// Explore waiting ~60s for Overpass to fail before trying the fallback.
function raceFirstGood(entries) {
    return new Promise((resolve, reject) => {
        let settled = 0, lastError = null, done = false;
        entries.forEach(({ tag, promise }) => {
            Promise.resolve(promise).then((value) => {
                const count = Array.isArray(value) ? value.length
                    : value && value.elements ? value.elements.length : value ? 1 : 0;
                if (!done && count > 0) { done = true; resolve({ tag, value }); return; }
                settled++;
                if (!done && settled === entries.length) {
                    done = true;
                    if (lastError) reject(lastError); else resolve({ tag: null, value: [] });
                }
            }).catch((e) => {
                lastError = e; settled++;
                if (!done && settled === entries.length) { done = true; reject(lastError); }
            });
        });
    });
}

const CATEGORY_SEARCH = {
    food: ['restaurant', { amenity: 'restaurant' }],
    cafe: ['cafe', { amenity: 'cafe' }],
    dessert: ['ice cream', { amenity: 'ice_cream' }],
    landmark: ['museum', { tourism: 'museum' }],
    nature: ['park', { leisure: 'park' }],
    adventure: ['zoo', { tourism: 'zoo' }],
    nightlife: ['bar', { amenity: 'bar' }],
    hotel: ['hotel', { tourism: 'hotel' }],
    shop: ['mall', { shop: 'mall' }],
    luxury: ['spa', { amenity: 'spa' }]
};

async function fetchCategoryPlacesFallback(center, categories, radiusMeters, opts) {
    const all = [];
    for (const cat of categories) {
        const spec = CATEGORY_SEARCH[cat];
        if (!spec) continue;
        try {
            const places = await searchPlacesNear(spec[0], center, radiusMeters || 7000, 25, spec[1], opts);
            places.forEach(p => all.push(Object.assign({}, p, { fallbackCategory: cat })));
        } catch (e) { console.warn('Nominatim fallback failed for', cat, e); }
    }
    return dedupePlaces(all, { uniqueNames: true });
}

// Prefetch destination places in the background as soon as a destination is
// chosen, so Explore is instant (cache hit) instead of a long wait.
// Low priority: any real user search jumps ahead of this in the queue.
let prefetchKey = '';
function prefetchDestinationPlaces(dest) {
    if (!dest || !Number.isFinite(dest.lat) || !Number.isFinite(dest.lon)) return;
    const key = `${dest.lat.toFixed(3)},${dest.lon.toFixed(3)}`;
    if (key === prefetchKey) return;
    prefetchKey = key;
    const core = ['food', 'cafe', 'dessert', 'landmark', 'nature', 'hotel'];
    const rest = ['adventure', 'nightlife', 'shop'];
    fetchCategoryPlacesFallback(dest, core, 8000, { priority: 'low' })
        .then(() => fetchCategoryPlacesFallback(dest, rest, 8000, { priority: 'low' }))
        .catch(() => {});
}
window.prefetchDestinationPlaces = prefetchDestinationPlaces;

async function fetchPOIsInBulk(searchPoints, categories) {
    if (searchPoints.length === 0 || categories.length === 0) return;

    // 1. Calculate bounding box dimensions
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    searchPoints.forEach(p => {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lon < minLon) minLon = p.lon;
        if (p.lon > maxLon) maxLon = p.lon;
    });

    const latDiff = maxLat - minLat;
    const lonDiff = maxLon - minLon;
    const boxArea = latDiff * lonDiff; // Area in square degrees

    let unionBlock = "";

    // If the search area is compact (e.g. under ~200km or a local destination search),
    // use a single, highly optimized Bounding Box query!
    // Bounding box queries utilize 2D database index ranges and are up to 10x faster than distance math (around)
    if (boxArea <= 1.5 && searchPoints.length > 1) {
        console.log(`Searching via optimized Bounding Box (Area: ${boxArea.toFixed(4)} sq deg)`);
        
        // Add a padding of approx. 4km (0.04 degrees) around the corridor
        const pad = 0.04;
        const bboxScope = `(${minLat - pad},${minLon - pad},${maxLat + pad},${maxLon + pad})`;
        
        categories.forEach(category => {
            const statements = getQLStatementsForCategory(category, bboxScope);
            statements.forEach(stmt => {
                unionBlock += `  ${stmt}\n`;
            });
        });
    } else {
        // For long-distance trips or single stops, search only around the actual stops
        // (origin, destination, and user-defined stops) to keep it fast and relevant.
        console.log("Searching via localized stop radii");
        const uniqueLocations = [];
        
        // Limit search to stops, removing intermediate path points for efficiency
        const stopsOnly = state.route.stops.length > 0 ? state.route.stops : searchPoints;
        
        stopsOnly.forEach(pt => {
            const isDuplicate = uniqueLocations.some(u => haversineDistance(u.lat, u.lon, pt.lat, pt.lon) < 1.0);
            if (!isDuplicate) {
                uniqueLocations.push(pt);
            }
        });

        uniqueLocations.forEach(point => {
            const radius = uniqueLocations.length > 2 ? 1500 : (CONFIG.poi?.searchRadius || 3000);
            const scope = `(around:${radius},${point.lat.toFixed(6)},${point.lon.toFixed(6)})`;
            categories.forEach(category => {
                const statements = getQLStatementsForCategory(category, scope);
                statements.forEach(stmt => {
                    unionBlock += `  ${stmt}\n`;
                });
            });
        });
    }

    if (!unionBlock) return;

    const query = `
    [out:json][timeout:12];
    (
      ${unionBlock}
    );
    out body 60;
  `;

    // Race a SHORT Overpass attempt against the destination fallback (usually
    // already prefetched/cached, so instant). First real places win; nobody
    // waits a minute for servers to fail one by one any more.
    const dest = state.currentDestination || state.route.stops[state.route.stops.length - 1] || searchPoints[searchPoints.length - 1];
    let raced;
    try {
        raced = await raceFirstGood([
            { tag: 'overpass', promise: fetchOverpass(query, OVERPASS_SERVERS, () => {}, { timeoutMs: 6000, maxServers: 2, deadlineMs: 9000 }) },
            { tag: 'fallback', promise: dest ? fetchCategoryPlacesFallback(dest, categories, 8000) : Promise.resolve([]) }
        ]);
    } catch (e) {
        throw new Error(`All place servers failed or timed out. Last error: ${e && e.message}`);
    }

    if (raced.tag === 'overpass' && raced.value && raced.value.elements) {
        const seenIds = new Set(); const seenNames = new Set();
        raced.value.elements.forEach(poi => {
            if (seenIds.has(poi.id)) return;
            seenIds.add(poi.id);
            const nm = String(poi.tags && poi.tags.name || '').trim().toLowerCase();
            if (nm && seenNames.has(nm)) return;
            if (nm) seenNames.add(nm);
            const matchedCategory = getCategoryForElement(poi);
            if (matchedCategory && poi.tags && poi.tags.name) {
                createPOIMarker(poi, matchedCategory);
            }
        });
    } else if (raced.tag === 'fallback' && raced.value.length) {
        console.log(`Showing ${raced.value.length} real places around the destination`);
        raced.value.forEach(poi => createPOIMarker(poi, poi.fallbackCategory || getCategoryForElement(poi) || categories[0]));
    } else {
        throw new Error('No places were found near your destination just now.');
    }
}

// Helper to determine category from returned tags
function getCategoryForElement(element) {
    if (!element.tags) return null;
    for (const [category, poiType] of Object.entries(POI_TYPES)) {
        for (const tag of poiType.tags) {
            const [key, value] = tag.split('=');
            if (element.tags[key] === value) {
                return category;
            }
        }
    }
    return null;
}

// Helper to compile optimized QL statements using regex tag filters
function getQLStatementsForCategory(category, scope) {
    const statements = [];
    if (category === 'food') {
        statements.push(`node${scope}["amenity"~"restaurant|food_court"];`);
    } else if (category === 'cafe') {
        statements.push(`node${scope}["amenity"="cafe"];`);
    } else if (category === 'dessert') {
        statements.push(`node${scope}["amenity"="ice_cream"];`);
        statements.push(`node${scope}["shop"~"ice_cream|confectionery|pastry|chocolate"];`);
    } else if (category === 'shop') {
        statements.push(`node${scope}["shop"~"supermarket|convenience|mall"];`);
    } else if (category === 'luxury') {
        statements.push(`node${scope}["leisure"="spa"];`);
        statements.push(`node${scope}["amenity"="spa"];`);
        statements.push(`node${scope}["tourism"="spa"];`);
    } else if (category === 'landmark') {
        statements.push(`node${scope}["historic"~"monument|memorial|castle"];`);
        statements.push(`node${scope}["tourism"="viewpoint"];`);
    } else if (category === 'nature') {
        statements.push(`node${scope}["leisure"="park"];`);
        statements.push(`node${scope}["tourism"~"camp_site|picnic_site"];`);
        statements.push(`node${scope}["natural"="beach"];`);
    } else if (category === 'nightlife') {
        statements.push(`node${scope}["amenity"~"pub|bar|nightclub"];`);
    } else if (category === 'adventure') {
        statements.push(`node${scope}["leisure"~"theme_park|playground"];`);
        statements.push(`node${scope}["tourism"="zoo"];`);
    } else if (category === 'hotel') {
        statements.push(`node${scope}["tourism"~"hotel|guest_house|hostel"];`);
    }
    return statements;
}

const poiIconCache = {};

function getPOIIcon(category, poiType) {
    if (!poiIconCache[category]) {
        poiIconCache[category] = L.divIcon({
            className: 'poi-marker-icon',
            html: `
      <div style="
        width: 32px;
        height: 32px;
        background: ${poiType.color};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        border: 2px solid white;
        cursor: pointer;
      ">${poiType.icon}</div>
    `,
            iconSize: [32, 32],
            iconAnchor: [16, 16]
        });
    }
    return poiIconCache[category];
}

function escapeHTML(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}

function createPOIMarker(poi, category) {
    const poiType = POI_TYPES[category];
    const name = poi.tags?.name || poiType.name;

    // Assign random budget level (in real app, this would come from data)
    const budget = Math.ceil(Math.random() * 4);
    const budgetInfo = BUDGET_LEVELS[budget];

    // Reuse one icon per category instead of building a new one for every marker
    const icon = getPOIIcon(category, poiType);

    const marker = L.marker([poi.lat, poi.lon], {
        icon,
        budget, // Store budget level for filtering
        category, // Store category for filtering
        placeName: name // Store name for itinerary
    }).addTo(state.map);

    // Get additional info from OSM tags
    const address = poi.tags?.['addr:street'] || poi.tags?.['addr:full'] || '';
    const locality = poi.tags?.['addr:suburb'] || poi.tags?.['addr:city'] || poi.tags?.['addr:district'] || '';
    const cuisine = poi.tags?.cuisine || '';
    const phone = poi.tags?.phone || poi.tags?.['contact:phone'] || '';
    const website = poi.tags?.website || poi.tags?.['contact:website'] || '';
    const openingHours = poi.tags?.opening_hours || '';

    const safeWebsite = /^https?:\/\//i.test(website) ? website : '';
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}%20${poi.lat}%2C${poi.lon}`;

    // Create enhanced popup content
    // Popup HTML is built lazily, only when a marker is actually opened
    const buildPopup = () => `
    <div class="poi-popup enhanced">
      <div class="poi-popup-image" style="background: linear-gradient(135deg, ${poiType.color}40, ${poiType.color}20);">
        <span class="poi-popup-emoji">${poiType.icon}</span>
      </div>
      <div class="poi-popup-content">
        <div class="poi-popup-header">
          <div class="poi-popup-info">
            <h4>${escapeHTML(name)}</h4>
            <div class="poi-popup-type">${poiType.name}${cuisine ? ' • ' + escapeHTML(cuisine.split(';')[0].replace(/_/g, ' ')) : ''}</div>
          </div>
        </div>
        <div class="poi-popup-details">
          ${window.VoyagePlanner ? window.VoyagePlanner.statusHTML(poi.tags || {}) : ''}
          ${openingHours ? `<div class="poi-detail"><span>🕐</span> ${escapeHTML(openingHours)}</div>` : ''}
          ${locality ? `<div class="poi-detail"><span>📍</span> ${escapeHTML(locality)}${address ? ', ' + escapeHTML(address) : ''}</div>` : ''}
          ${phone ? `<div class="poi-detail"><span>📞</span> ${escapeHTML(phone)}</div>` : ''}
        </div>
        <a href="${escapeHTML(mapsUrl)}" target="_blank" rel="noopener noreferrer" class="poi-website-btn">🗺️ Reviews &amp; photos on Google Maps →</a>
        ${safeWebsite ? `<a href="${escapeHTML(safeWebsite)}" target="_blank" rel="noopener noreferrer" class="poi-website-btn">Visit Website →</a>` : ''}
      </div>
    </div>
  `;

    marker.bindPopup(buildPopup, { maxWidth: 300, className: 'enhanced-popup' });
    state.markers.pois.push(marker);
}

function clearPOIMarkers() {
    state.markers.pois.forEach(marker => {
        state.map.removeLayer(marker);
    });
    state.markers.pois = [];
}

function toggleCategoryMarkers(category, visible) {
    state.markers.pois.forEach(marker => {
        if (marker.options.category === category) {
            if (visible) {
                marker.setOpacity(1);
                marker.getElement()?.style.setProperty('pointer-events', 'auto');
            } else {
                marker.setOpacity(0);
                marker.getElement()?.style.setProperty('pointer-events', 'none');
            }
        }
    });
}

// Sync widget checkboxes with sidebar category selections
function syncWidgetWithSidebar() {
    document.querySelectorAll('.widget-checkbox').forEach(widget => {
        const category = widget.dataset.category;
        const input = widget.querySelector('input');
        const isSelected = state.selectedCategories.has(category);
        input.checked = isSelected;
    });
}

function zoomToFitPOIs(center) {
    // Meet-up mode with no route stops: frame the meeting-city itinerary
    // pins, never a far onward cluster.
    const meetCtx = window.VoyageMeet && window.VoyageMeet.context ? window.VoyageMeet.context() : null;
    if (meetCtx && state.route.stops.length === 0) {
        const near = state.markers.pois.filter(marker => {
            const ll = marker.getLatLng();
            return haversineDistance(meetCtx.lat, meetCtx.lon, ll.lat, ll.lng) <= 60;
        });
        if (near.length) {
            const bounds = L.latLngBounds(near.map(m => m.getLatLng()));
            bounds.extend([meetCtx.lat, meetCtx.lon]);
            state.map.stop();
            state.map.invalidateSize({ pan: false });
            state.map.fitBounds(bounds.pad(0.12), { animate: false, padding: [30, 30], maxZoom: 15 });
            return;
        }
        state.map.flyTo([meetCtx.lat, meetCtx.lon], 13, { duration: 1 });
        return;
    }
    if (state.markers.pois.length === 0) {
        // No POIs found, zoom to center
        state.map.flyTo([center.lat, center.lon], 14, { duration: 1 });
        return;
    }

    // Create bounds that include all POI markers and route stops
    const allLatLngs = [];

    // Add POI markers
    state.markers.pois.forEach(marker => {
        allLatLngs.push(marker.getLatLng());
    });

    // Add route stops
    state.route.stops.forEach(stop => {
        allLatLngs.push([stop.lat, stop.lon]);
    });

    if (allLatLngs.length > 0) {
        const bounds = L.latLngBounds(allLatLngs);
        state.map.flyToBounds(bounds.pad(0.1), {
            duration: 1.2,
            maxZoom: 15
        });
    }
}

// ========================================
// ITINERARY GENERATION
// ========================================

function buildTrailStop(poi, label, color) {
    return `
                <div style="display: flex; align-items: center; gap: var(--space-sm); background: rgba(255, 255, 255, 0.03); padding: 8px 12px; border-radius: var(--border-radius-sm); border-left: 3px solid ${color};">
                    <span style="font-size: 1.1rem;">${escapeHTML(poi.icon)}</span>
                    <div style="display: flex; flex-direction: column;">
                        <span style="font-size: 0.7rem; font-weight: 700; color: ${color}; text-transform: uppercase;">${label}</span>
                        <span style="font-size: 0.8rem; color: var(--text-primary); font-weight: 500;">${escapeHTML(poi.name)}</span>
                    </div>
                </div>
            `;
}

function buildTrailCard(title, desc, stopsHTML) {
    return `
            <div class="curated-trail-card" style="
                background: linear-gradient(135deg, rgba(99, 102, 241, 0.15), rgba(168, 85, 247, 0.05));
                border: 1px solid rgba(99, 102, 241, 0.2);
                border-radius: var(--border-radius-md);
                padding: var(--space-md);
                margin-bottom: var(--space-lg);
                box-shadow: 0 4px 20px rgba(99, 102, 241, 0.1);
            ">
                <div style="
                    display: flex;
                    align-items: center;
                    gap: var(--space-sm);
                    margin-bottom: var(--space-xs);
                ">
                    <span style="font-size: 1.25rem;">✨</span>
                    <h4 style="margin: 0; color: var(--text-primary); font-size: 0.9rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                        ${title}
                    </h4>
                </div>
                <p style="
                    font-size: 0.75rem;
                    color: var(--text-secondary);
                    line-height: 1.4;
                    margin: 0 0 var(--space-sm) 0;
                ">
                    ${desc}
                </p>
                <div style="display: flex; flex-direction: column; gap: var(--space-xs);">
                    ${stopsHTML}
                </div>
            </div>
        `;
}

function generateItinerary(searchPoints) {
    const itineraryPanel = document.getElementById('itinerary-panel');
    const itineraryContent = document.getElementById('itinerary-content');

    if (!itineraryPanel || !itineraryContent) return;

    // Same distance Your Route shows: real OSRM km when available
    const routeDistance = Math.round(state.route.actualDistance || calculateRouteDistance());
    const tripDays = state.trip.days;
    const selectedStyles = getSelectedStyles();

    // Get only visible (budget-matching) POIs and use their real place names
    const visiblePois = state.markers.pois.filter(marker => {
        const markerBudget = marker.options.budget || 2;
        return markerBudget <= state.trip.budget;
    });

    const pois = visiblePois.map(marker => ({
        name: marker.options.placeName || 'Amazing Spot',
        category: marker.options.category,
        latlng: marker.getLatLng(),
        icon: POI_TYPES[marker.options.category]?.icon || '📍'
    }));

    // Show panel
    itineraryPanel.style.display = 'block';

    // Build itinerary HTML
    let html = '';

    // Route info header (meet-up mode: meeting city + travellers, since
    // route stops/km are empty and would read as stale 0 stops / 0 km)
    const meetCtx = window.VoyageMeet && window.VoyageMeet.context ? window.VoyageMeet.context() : null;
    if (meetCtx && state.route.stops.length === 0) {
        const nTrav = (meetCtx.travellers || []).length;
        html += `
        <div class="itinerary-route-info">
            <div class="itinerary-route-stat">📍 Meet in ${escapeHTML(meetCtx.name)}</div>
            <div class="itinerary-route-stat">👥 ${nTrav} traveller${nTrav === 1 ? '' : 's'}</div>
            <div class="itinerary-route-stat">📅 ${meetCtx.days} days together${meetCtx.onward ? ' · then ' + escapeHTML(meetCtx.onward.name) : ''}</div>
        </div>
    `;
    } else {
        html += `
        <div class="itinerary-route-info">
            <div class="itinerary-route-stat">📍 ${state.route.stops.length} stop${state.route.stops.length === 1 ? '' : 's'}</div>
            <div class="itinerary-route-stat">📏 ${routeDistance.toLocaleString('en-IN')} km${state.route.actualDuration ? ' · ' + fmtRouteDuration(state.route.actualDuration) : ''}</div>
            <div class="itinerary-route-stat">📅 ${tripDays} days</div>
        </div>
    `;
    }

    // CURATED THEMATIC TRAILS SECTION: one card for every selected travel style that has matching places
    const trailCards = [];
    selectedStyles.forEach(styleKey => {
        const theme = TRAIL_THEMES[styleKey];
        if (!theme) return;
        const matching = pois.filter(p => theme.categories.includes(p.category)).slice(0, 3);
        if (matching.length === 0) return;
        trailCards.push(buildTrailCard(
            theme.title,
            theme.desc,
            matching.map((poi, index) => buildTrailStop(poi, theme.labels[index], theme.color)).join('')
        ));
    });

    // Nothing matched the selected styles: fall back to a general discovery trail
    if (trailCards.length === 0 && pois.length > 0) {
        const fallbackLabels = ["Explore First", "Local Favorite", "Evening Rest"];
        trailCards.push(buildTrailCard(
            "Voyage Discovery Trail",
            "A handpicked combination of top-rated landmarks, parks, and cafes discovered along your route.",
            pois.slice(0, 3).map((poi, index) => buildTrailStop(poi, fallbackLabels[index], 'var(--accent)')).join('')
        ));
    }
    html += trailCards.join('');

    if (pois.length === 0) {
        html += '<div class="itinerary-empty">No places found matching your budget</div>';
        itineraryContent.innerHTML = html;
        return;
    }

    // Distribute POIs across days
    const poisPerDay = Math.ceil(pois.length / tripDays);

    for (let day = 1; day <= tripDays; day++) {
        const startIdx = (day - 1) * poisPerDay;
        const dayPois = pois.slice(startIdx, startIdx + poisPerDay);

        if (dayPois.length === 0) continue;

        html += `
            <div class="itinerary-day">
                <div class="itinerary-day-header">
                    <span class="itinerary-day-number">${day}</span>
                    <span>Day ${day}</span>
                </div>
        `;

        // Add route start point for first day
        if (day === 1 && state.route.stops.length > 0) {
            html += `
                <div class="itinerary-place">
                    <span class="itinerary-place-icon">🟢</span>
                    <div class="itinerary-place-info">
                        <div class="itinerary-place-name">${escapeHTML(state.route.stops[0].name || 'Start')}</div>
                        <div class="itinerary-place-type">Starting Point</div>
                    </div>
                </div>
            `;
        }

        // Add day's places
        dayPois.forEach(poi => {
            const typeName = POI_TYPES[poi.category]?.name || 'Place';
            html += `
                <div class="itinerary-place">
                    <span class="itinerary-place-icon">${escapeHTML(poi.icon)}</span>
                    <div class="itinerary-place-info">
                        <div class="itinerary-place-name">${escapeHTML(poi.name)}</div>
                        <div class="itinerary-place-type">${escapeHTML(typeName)}</div>
                    </div>
                </div>
            `;
        });

        // Add destination for last day
        if (day === tripDays && state.route.stops.length > 1) {
            const lastStop = state.route.stops[state.route.stops.length - 1];
            html += `
                <div class="itinerary-place">
                    <span class="itinerary-place-icon">🔴</span>
                    <div class="itinerary-place-info">
                        <div class="itinerary-place-name">${escapeHTML(lastStop.name || 'Destination')}</div>
                        <div class="itinerary-place-type">Final Destination</div>
                    </div>
                </div>
            `;
        }

        html += '</div>';
    }

    itineraryContent.innerHTML = html;
}

function calculateRouteDistance() {
    if (state.route.stops.length < 2) return 0;

    let totalDistance = 0;
    for (let i = 0; i < state.route.stops.length - 1; i++) {
        const from = state.route.stops[i];
        const to = state.route.stops[i + 1];
        totalDistance += haversineDistance(from.lat, from.lon, to.lat, to.lon);
    }

    return Math.round(totalDistance);
}

function haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

// Get intermediate points along a route between two stops
function getIntermediatePoints(from, to, numPoints) {
    const points = [];
    for (let i = 1; i <= numPoints; i++) {
        const fraction = i / (numPoints + 1);
        points.push({
            lat: from.lat + (to.lat - from.lat) * fraction,
            lon: from.lon + (to.lon - from.lon) * fraction,
            name: `En Route (${Math.round(fraction * 100)}%)`
        });
    }
    return points;
}

// ========================================
// TRAVEL COST & AI RECOMMENDATIONS
// ========================================

function renderTravelCostsAndAIAdvice() {
    const costPanel = document.getElementById('cost-panel');
    const costContent = document.getElementById('cost-content');
    const aiCard = document.getElementById('ai-recommendation-card');
    const aiContent = document.getElementById('ai-recommendation-content');

    if (!costPanel || !costContent || !aiCard || !aiContent) return;

    const distance = state.route.actualDistance || calculateRouteDistance() || 0;
    const budget = state.trip.budget || 25000; // may be Infinity ("no limit")
    const hasBudgetLimit = Number.isFinite(budget);
    costContent.classList.toggle('no-budget', !hasBudgetLimit); // hides budget meters when unlimited
    const selectedStyles = getSelectedStyles();

    const formatINR = (val) => '~₹' + Math.round(val).toLocaleString('en-IN');

    // Show panels
    aiCard.style.display = 'block';

    if (state.route.stops.length >= 2 && distance > 0) {
        costPanel.style.display = 'block';

        const stops = state.route.stops;
        const startName = stops.length > 0 ? (stops[0].name || "").toLowerCase() : "";
        const endName = stops.length > 0 ? (stops[stops.length - 1].name || "").toLowerCase() : "";

        // Popular Route Override Checker
        let hasOverride = false;
        let overrideData = null;

        const isRoute = (cityA, cityB) => {
            return (startName.includes(cityA) && endName.includes(cityB)) || 
                   (startName.includes(cityB) && endName.includes(cityA));
        };

        if (isRoute("mumbai", "pune")) {
            hasOverride = true;
            overrideData = {
                carCost: 2600, // Sedan cab outstation
                carFuel: 1200, carToll: 240, carDurationHours: 3.5,
                trainSL: 175, train3AC: 505, trainVB: 560, trainDurationHours: 3.0,
                busCost: 450, busSL: 750, busDurationHours: 4.0,
                hasFlight: false, flightCost: 0, flightDurationHours: 0
            };
        } else if (isRoute("mumbai", "goa")) {
            hasOverride = true;
            overrideData = {
                carCost: 8900,
                carFuel: 4800, carToll: 900, carDurationHours: 12.0,
                trainSL: 420, train3AC: 1100, trainVB: 1600, trainDurationHours: 9.0,
                busCost: 950, busSL: 2200, busDurationHours: 13.0,
                hasFlight: true, flightCost: 3500, flightDurationHours: 1.2
            };
        } else if (isRoute("delhi", "jaipur")) {
            hasOverride = true;
            overrideData = {
                carCost: 3400,
                carFuel: 2100, carToll: 410, carDurationHours: 5.0,
                trainSL: 240, train3AC: 680, trainVB: 890, trainDurationHours: 4.5,
                busCost: 250, busSL: 850, busDurationHours: 5.5,
                hasFlight: true, flightCost: 3100, flightDurationHours: 1.0
            };
        } else if (isRoute("jaipur", "udaipur")) {
            hasOverride = true;
            overrideData = {
                carCost: 5200,
                carFuel: 3200, carToll: 550, carDurationHours: 6.5,
                trainSL: 310, train3AC: 820, trainVB: 1050, trainDurationHours: 6.0,
                busCost: 350, busSL: 1100, busDurationHours: 7.0,
                hasFlight: true, flightCost: 3600, flightDurationHours: 1.0
            };
        }

        // Formatter helpers
        const formatDuration = (hours) => {
            const h = Math.floor(hours);
            const m = Math.round((hours - h) * 60);
            if (h === 0) return `${m}m`;
            return `${h}h ${m}m`;
        };

        const getMeterClass = (pct) => {
            if (pct > 100) return 'danger';
            if (pct > 70) return 'warning';
            return '';
        };

        let carCost, carDurationHours, carSubtext, carPercent, carDisplayPercent;
        let trainCost, trainDurationHours, trainSubtext, trainPercent, trainDisplayPercent;
        let busCost, busDurationHours, busSubtext, busPercent, busDisplayPercent, busIcon = '🚌';
        let flightCost, flightDurationHours, flightSubtext, flightPercent, flightDisplayPercent, flightIcon = '✈️', hasFlight = false;

        if (distance < 50) {
            // --- LOCAL COMMUTE ---
            // 1. Cab (Sedan)
            const cabBase = 60;
            const cabPerKm = 18;
            const cabTimeMin = (distance / 25) * 60; // 25 km/h avg speed
            carCost = Math.round(cabBase + distance * cabPerKm + cabTimeMin * 2);
            carDurationHours = distance / 25;
            carSubtext = `Sedan (Uber/Ola) | Incl. time charges`;
            carPercent = Math.round((carCost / budget) * 100);
            carDisplayPercent = Math.max(1, Math.min(100, carPercent));

            // 2. Metro / Local Train
            trainCost = distance <= 10 ? 10 : distance <= 20 ? 20 : distance <= 35 ? 35 : 60;
            trainDurationHours = distance / 35; // 35 km/h avg
            trainSubtext = `Local Train / Metro single ticket`;
            trainPercent = Math.round((trainCost / budget) * 100);
            trainDisplayPercent = Math.max(1, Math.min(100, trainPercent));

            // 3. Auto Rickshaw (Tuk-Tuk)
            busIcon = '🛺';
            const rickBase = 23;
            const rickPerKm = 15.3;
            busCost = Math.round(rickBase + Math.max(0, distance - 1.5) * rickPerKm);
            busDurationHours = distance / 20; // 20 km/h avg
            busSubtext = `Standard Auto-Rickshaw fare (Base: ${formatINR(rickBase)})`;
            busPercent = Math.round((busCost / budget) * 100);
            busDisplayPercent = Math.max(1, Math.min(100, busPercent));

            // 4. City Bus (BEST/AC)
            flightIcon = '🚌';
            const busOrd = distance <= 5 ? 5 : distance <= 12 ? 15 : distance <= 25 ? 25 : 45;
            const busAC = distance <= 5 ? 10 : distance <= 12 ? 25 : distance <= 25 ? 40 : 60;
            flightCost = busAC;
            flightDurationHours = distance / 18; // 18 km/h avg
            flightSubtext = `Ordinary: ${formatINR(busOrd)} | Express AC: ${formatINR(busAC)}`;
            flightPercent = Math.round((flightCost / budget) * 100);
            flightDisplayPercent = Math.max(1, Math.min(100, flightPercent));
            hasFlight = true;
        } else {
            // --- LONG DISTANCE / OUTSTATION ---
            if (hasOverride) {
                // Use pre-researched override data
                carCost = overrideData.carCost;
                carDurationHours = overrideData.carDurationHours;
                const selfDriveCost = overrideData.carFuel + overrideData.carToll + 1800; // 1 day Zoomcar base
                carSubtext = `Cab Sedan: ${formatINR(carCost)} | Zoomcar: ${formatINR(selfDriveCost)}`;
                carPercent = Math.round((carCost / budget) * 100);
                carDisplayPercent = Math.max(1, Math.min(100, carPercent));

                // Train
                trainCost = budget < 12000 ? overrideData.trainSL : overrideData.train3AC;
                trainDurationHours = overrideData.trainDurationHours;
                trainSubtext = `SL: ${formatINR(overrideData.trainSL)} | 3AC: ${formatINR(overrideData.train3AC)} | Vande Bharat: ${formatINR(overrideData.trainVB)}`;
                trainPercent = Math.round((trainCost / budget) * 100);
                trainDisplayPercent = Math.max(1, Math.min(100, trainPercent));

                // Bus
                busCost = budget < 12000 ? overrideData.busCost : overrideData.busSL;
                busDurationHours = overrideData.busDurationHours;
                busSubtext = `Seater: ${formatINR(overrideData.busCost)} | AC Sleeper: ${formatINR(overrideData.busSL)}`;
                busPercent = Math.round((busCost / budget) * 100);
                busDisplayPercent = Math.max(1, Math.min(100, busPercent));

                // Flight
                hasFlight = overrideData.hasFlight;
                flightCost = overrideData.flightCost;
                flightDurationHours = overrideData.flightDurationHours;
                flightSubtext = hasFlight ? `Economy Class (Advance Booking)` : `No direct flights`;
                flightPercent = hasFlight ? Math.round((flightCost / budget) * 100) : 0;
                flightDisplayPercent = Math.max(1, Math.min(100, flightPercent));
            } else {
                // Use general high-fidelity formulas
                // 1. Cab vs Self-Drive
                carCost = Math.round(distance * 11 + 350 + distance * 1.5);
                carDurationHours = state.route.actualDuration ? (state.route.actualDuration / 3600) : (distance / 60);
                const rentalDays = Math.ceil(distance / 300);
                const selfDriveCost = Math.round(rentalDays * 1800 + distance * 7.5 + distance * 1.5);
                carSubtext = `Cab Sedan: ${formatINR(carCost)} | Zoomcar (${rentalDays}d): ${formatINR(selfDriveCost)}`;
                carPercent = Math.round((carCost / budget) * 100);
                carDisplayPercent = Math.max(1, Math.min(100, carPercent));

                // 2. Train (SL vs 3AC vs Vande Bharat)
                const trainSL = Math.round(120 + distance * 0.55);
                const train3AC = Math.round(350 + distance * 1.45);
                const trainVB = Math.round(300 + distance * 2.25);
                trainCost = budget < 12000 ? trainSL : train3AC;
                trainDurationHours = (distance / 55) + 1;
                trainSubtext = `SL: ${formatINR(trainSL)} | 3AC: ${formatINR(train3AC)} | Vande Bharat: ${formatINR(trainVB)}`;
                trainPercent = Math.round((trainCost / budget) * 100);
                trainDisplayPercent = Math.max(1, Math.min(100, trainPercent));

                // 3. Bus (AC Sleeper vs Seater)
                const busSeater = Math.round(150 + distance * 1.8);
                const busSleeper = Math.round(300 + distance * 3.5);
                busCost = budget < 12000 ? busSeater : busSleeper;
                busDurationHours = (distance / 45) + 0.5;
                busSubtext = `Seater: ${formatINR(busSeater)} | AC Sleeper: ${formatINR(busSleeper)}`;
                busPercent = Math.round((busCost / budget) * 100);
                busDisplayPercent = Math.max(1, Math.min(100, busPercent));

                // 4. Flight
                hasFlight = distance >= 250;
                flightCost = hasFlight ? Math.round(3200 + (distance - 250) * 4.5) : 0;
                flightDurationHours = hasFlight ? (1.2 + distance / 650) : 0;
                flightSubtext = hasFlight ? `Economy flight ticket (Advance)` : `Not recommended (Distance &lt; 250 km)`;
                flightPercent = hasFlight ? Math.round((flightCost / budget) * 100) : 0;
                flightDisplayPercent = Math.max(1, Math.min(100, flightPercent));
            }
        }

        costContent.innerHTML = `<p class="style-hint">Rough planning estimates only — not live fares. Check providers in Compare for real prices/times.</p>
            <div class="transit-card">
                <div class="transit-header">
                    <div class="transit-type">
                        <span class="transit-icon">🚗</span>
                        <span class="transit-name">${distance < 50 ? 'Ride-Hailing Cab' : 'Private Sedan / Cab'}</span>
                    </div>
                    <span class="transit-time">${formatDuration(carDurationHours)}</span>
                    <span class="transit-cost">${formatINR(carCost)}</span>
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: -4px;">
                    ${carSubtext}
                </div>
                <div class="transit-meter">
                    <div class="transit-meter-fill ${getMeterClass(carPercent)}" style="width: ${carDisplayPercent}%;"></div>
                </div>
            </div>

            <div class="transit-card">
                <div class="transit-header">
                    <div class="transit-type">
                        <span class="transit-icon">🚂</span>
                        <span class="transit-name">${distance < 50 ? 'Metro / Local Train' : 'Indian Railways'}</span>
                    </div>
                    <span class="transit-time">${formatDuration(trainDurationHours)}</span>
                    <span class="transit-cost">${formatINR(trainCost)}</span>
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: -4px;">
                    ${trainSubtext}
                </div>
                <div class="transit-meter">
                    <div class="transit-meter-fill ${getMeterClass(trainPercent)}" style="width: ${trainDisplayPercent}%;"></div>
                </div>
            </div>

            <div class="transit-card">
                <div class="transit-header">
                    <div class="transit-type">
                        <span class="transit-icon">${busIcon}</span>
                        <span class="transit-name">${distance < 50 ? 'Auto-Rickshaw' : 'Intercity Bus'}</span>
                    </div>
                    <span class="transit-time">${formatDuration(busDurationHours)}</span>
                    <span class="transit-cost">${formatINR(busCost)}</span>
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: -4px;">
                    ${busSubtext}
                </div>
                <div class="transit-meter">
                    <div class="transit-meter-fill ${getMeterClass(busPercent)}" style="width: ${busDisplayPercent}%;"></div>
                </div>
            </div>

            <div class="transit-card" style="${!hasFlight ? 'opacity: 0.5; pointer-events: none;' : ''}">
                <div class="transit-header">
                    <div class="transit-type">
                        <span class="transit-icon">${flightIcon}</span>
                        <span class="transit-name">${distance < 50 ? 'City AC Bus' : 'Commercial Flight'}</span>
                    </div>
                    ${hasFlight ? `
                        <span class="transit-time">${formatDuration(flightDurationHours)}</span>
                        <span class="transit-cost">${formatINR(flightCost)}</span>
                    ` : `
                        <span class="transit-time">N/A</span>
                        <span class="transit-cost">--</span>
                    `}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: -4px;">
                    ${flightSubtext}
                </div>
                ${hasFlight ? `
                    <div class="transit-meter">
                        <div class="transit-meter-fill ${getMeterClass(flightPercent)}" style="width: ${flightDisplayPercent}%;"></div>
                    </div>
                ` : ''}
            </div>
        `;
    } else {
        // Only 1 stop, or no stops
        costPanel.style.display = 'none';
        costContent.innerHTML = '';
    }

    // AI ADVICE GENERATION
    // Determine the destination city name
    const lastStop = state.route.stops.length > 0 ? state.route.stops[state.route.stops.length - 1] : state.currentDestination;
    const destName = lastStop ? (lastStop.name || "") : "";
    let city = "";
    const nameLower = destName.toLowerCase();
    if (nameLower.includes("mumbai")) city = "Mumbai";
    else if (nameLower.includes("goa")) city = "Goa";
    else if (nameLower.includes("pune")) city = "Pune";
    else if (nameLower.includes("lonavala") || nameLower.includes("khandala")) city = "Lonavala";
    else if (nameLower.includes("jaipur")) city = "Jaipur";
    else if (nameLower.includes("udaipur")) city = "Udaipur";

    // Build specific tips based on City & Style, or fallback to Style
    let routeAdvice = "";
    let savingAdvice = "";

    // 1. Route Advice
    if (city === "Mumbai") {
        routeAdvice = "Mumbai traffic can be intense. We recommend using local trains for north-south travel or booking a cab via the Bandra-Worli Sea Link to bypass congestion during peak hours.";
    } else if (city === "Goa") {
        routeAdvice = "Rent a scooter or car at the airport/station for the best Goa experience. Taxis are expensive and don't use meters. Avoid driving late on narrow unlit rural roads.";
    } else if (city === "Pune") {
        routeAdvice = "If driving from Mumbai, the Expressway route is beautiful. Within the city, use auto-rickshaws or rent a self-drive scooter to navigate Old Pune's narrow lanes.";
    } else if (city === "Lonavala") {
        routeAdvice = "Expect heavy fog and bumper-to-bumper traffic on weekends, especially during monsoons. Start early (by 6 AM) to enjoy the ghats peacefully.";
    } else if (city === "Jaipur") {
        routeAdvice = "Use e-rickshaws for short travel within the walled Pink City. For Amer Fort, hire an official guide at the main gate to bypass long ticketing and entry queues.";
    } else if (city === "Udaipur") {
        routeAdvice = "The old city lanes surrounding Lake Pichola are extremely narrow. Avoid taking cars there; walking, auto-rickshaws, or two-wheelers are your best options.";
    } else {
        // Generic fallback by style (blend up to two selected styles)
        routeAdvice = selectedStyles.slice(0, 2).map(st => STYLE_ROUTE_ADVICE[st]).filter(Boolean).join(' ');
    }

    // 2. Spotlight Tips (City + Style match), one per selected travel style
    const getSpotlight = (style) => {
        if (EXTRA_STYLE_SPOTLIGHTS[style]) return EXTRA_STYLE_SPOTLIGHTS[style];
        let spotlightTitle = "";
        let spotlightAdvice = "";
    if (city === "Mumbai") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Coastal & Street Eats";
            spotlightAdvice = "Indulge in fresh butter-pepper-garlic crab at Mahesh Lunch Home, classic Keema Pav at Britannia & Co., and spicy Vada Pav opposite Mithibai College.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: City Treks";
            spotlightAdvice = "Rent a cycle in the early morning to explore Sanjay Gandhi National Park, or try sea kayaking at the Gateway of India during sunrise.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Heritage & Architecture";
            spotlightAdvice = "Take a walking tour of the Gothic Revival structures in Fort, visit the Dr. Bhau Daji Lad Museum, and catch the evening prayers at Haji Ali Dargah.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Sunset & Sea Breeze";
            spotlightAdvice = "Spend a peaceful evening sitting at Marine Drive, enjoy high tea at the Taj Mahal Palace Hotel, or take a ferry to the quiet Elephanta Caves.";
        }
    } else if (city === "Goa") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Goan Shacks & Spice";
            spotlightAdvice = "Savor authentic Goan fish thali at Vinayak Family Restaurant in Assagao, try modern fusion at Gunpowder, and sip local Feni at Joseph Bar.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Waterfalls & Reefs";
            spotlightAdvice = "Go scuba diving at Grand Island, try windsurfing at Baga beach, or hike through Bhagwan Mahavir Sanctuary to the majestic Dudhsagar Falls.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Portuguese Heritage";
            spotlightAdvice = "Wander through the colorful Latin Quarter of Fontainhas in Panaji, explore Old Goa's Basilica of Bom Jesus, and tour a Sahakari Spice Farm.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Serene Beaches";
            spotlightAdvice = "Lounge on the quiet sands of Mandrem or Patnem beach, book an Ayurvedic massage, and watch the sunset from the ramparts of Cabo de Rama fort.";
        }
    } else if (city === "Pune") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Bakeries & Irani Cafes";
            spotlightAdvice = "Grab warm Shrewsbury biscuits from Kayani Bakery, try Bun Maska and tea at Cafe Goodluck, and order a classic SPDP at Vaishali on FC Road.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Fort Treks & Flights";
            spotlightAdvice = "Trek up Sinhagad Fort early in the morning for hot pitla-bhakri, or book a weekend paragliding session in nearby Kamshet.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Maratha History";
            spotlightAdvice = "Explore the historic Shaniwar Wada ruins, visit the majestic Aga Khan Palace, and see the Peshwa relics at the Raja Dinkar Kelkar Museum.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Parks & Zen Gardens";
            spotlightAdvice = "Spend a quiet afternoon walking in the Pune Okayama Friendship Garden or enjoy a meditation session at the Osho International Meditation Resort.";
        }
    } else if (city === "Lonavala") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Fudge & Hot Pakodas";
            spotlightAdvice = "Buy fresh chocolate walnut fudge at Cooper's, hot corn pakodas at Tiger Point, and traditional peanut chikki from Maganlal.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Valley Hikes & Caves";
            spotlightAdvice = "Hike up to Lohagad Fort, climb the rock cut stairs at Bhaja Caves, or attempt the Duke's Nose rappelling trek.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Ancient Cave Temples";
            spotlightAdvice = "Explore the Karla Buddhist Caves dating back to the 2nd century BC, featuring the largest Hinayana chaityagriha in India.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Lakeside Camping";
            spotlightAdvice = "Pitch a lakeside tent at Pawna Lake, enjoy a barbecue under the stars, or book a luxury spa villa overlooking Valvan Lake.";
        }
    } else if (city === "Jaipur") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Royal Thali & Street Bites";
            spotlightAdvice = "Dine at Chokhi Dhani for an immersive Rajasthani thali, grab spicy Pyaz Kachori at Rawat Mishtan Bhandar, and drink creamy sweet lassi from Lassiwala.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Ballooning & Zips";
            spotlightAdvice = "Book a hot air balloon flight over Amer Fort at sunrise, or go zip-lining over the valleys of Neemrana Fort.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Palace Marvels";
            spotlightAdvice = "Explore the cosmic instruments at Jantar Mantar, photograph the facade of Hawa Mahal, and admire the mirror-work at Sheesh Mahal in Amer.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Courtyard High Tea";
            spotlightAdvice = "Sip royalty-themed cocktails at Bar Palladio, walk around the peaceful gardens of Sisodia Rani Palace, and enjoy folk music at Albert Hall Museum.";
        }
    } else if (city === "Udaipur") {
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Mewari Culinary Secrets";
            spotlightAdvice = "Try the tender Lal Maas at Ambrai overlooking the lake, enjoy local Dal Baati Churma at Krishna Dal Bati, and have cold coffee at Fatehsagar lake.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Hill Climbs & Boating";
            spotlightAdvice = "Take a speed boat ride around Lake Pichola, ride the ropeway to Karni Mata temple, or hike up to the Monsoon Palace (Sajjangarh) at sunset.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Haveli Puppet Shows";
            spotlightAdvice = "Attend the evening Dharohar folk dance and puppet show at Bagore-ki-Haveli, and admire the detailed stone carvings of Jagdish Temple.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Lake-View Leisure";
            spotlightAdvice = "Stroll through the fountains of Saheliyon-ki-Bari, read a book at a lakeside cafe, or take a vintage car ride around the City Palace grounds.";
        }
    } else {
        // Fallback by Style only
        if (style === 'foodie') {
            spotlightTitle = "🍕 Foodie Spotlight: Local Food Trails";
            spotlightAdvice = "Ask locals where they get breakfast! Prioritize heritage eateries, family-run cafes, and high-rated street vendors over standard hotel buffets.";
        } else if (style === 'adventure') {
            spotlightTitle = "🧗 Adventure Spotlight: Active Exploring";
            spotlightAdvice = "Search for local trailheads, outdoor recreational parks, and natural viewpoints. Check weather patterns to ensure safe hiking.";
        } else if (style === 'cultural') {
            spotlightTitle = "🎨 Cultural Spotlight: Artisan Markets & History";
            spotlightAdvice = "Visit the local government museum or artisan handicraft market. Hiring a certified local guide can double your appreciation of historic monuments.";
        } else { // relaxed
            spotlightTitle = "🏖️ Relaxed Spotlight: Scenic Leisure";
            spotlightAdvice = "Keep your itinerary simple. Focus on one major attraction in the morning, followed by a quiet afternoon at a park, lake, or wellness café.";
        }
    }
        return { title: spotlightTitle, advice: spotlightAdvice };
    };

    const spotlightHTML = selectedStyles.map(styleKey => {
        const spotlight = getSpotlight(styleKey);
        return `
        <div class="ai-block spotlight">
            <div class="ai-block-title">${spotlight.title}</div>
            <div class="ai-block-text">${spotlight.advice}</div>
        </div>`;
    }).join('');

    // 3. Saving Advice (based on budget limit)
    if (!hasBudgetLimit) {
        savingAdvice = `With no budget limit, you're free to pick what suits you best: private cabs or direct flights for speed, heritage hotels for comfort, and curated experiences over crowded ones. It's still worth comparing prices and booking popular stays and tickets in advance.`;
    } else if (budget < 12000) {
        savingAdvice = `With a budget of ${formatINR(budget)}, maximize savings by traveling via Train Sleeper class or public AC buses. Stay in highly-rated hostels, eat street food (hygienic options), and look for student or group discounts for monument tickets.`;
    } else if (budget >= 12000 && budget < 25000) {
        savingAdvice = `A budget of ${formatINR(budget)} is perfect for a balanced trip. Renting a shared car or booking 3AC trains will keep you comfortable. Consider booking boutique homestays or mid-range hotels online in advance to capture early-bird deals.`;
    } else {
        savingAdvice = `Your premium budget of ${formatINR(budget)} allows for maximum luxury. Consider booking direct flights or private cabs for convenient transit. Indulge in heritage luxury resorts, fine-dining food walks, and exclusive curated day-tours.`;
    }

    // Output AI Advice HTML
    aiContent.innerHTML = `
        <div class="ai-block route">
            <div class="ai-block-title">🧭 Local Route Insights</div>
            <div class="ai-block-text">${routeAdvice}</div>
        </div>
        ${spotlightHTML}
        <div class="ai-block saving">
            <div class="ai-block-title">💰 Smart Saving Tips</div>
            <div class="ai-block-text">${savingAdvice}</div>
        </div>
    `;
}

// ========================================
// UTILITIES
// ========================================

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

const debouncedInvalidateSize = debounce(() => {
    if (state.map) state.map.invalidateSize();
}, 150);

const debouncedRenderCosts = debounce(() => renderTravelCostsAndAIAdvice(), 150);

// Make removeStop available globally for onclick handlers
window.removeStop = removeStop;

// Public surface for group sharing (group.js): snapshot / apply a whole trip.
function applyTripData(data) {
    if (!data || typeof data !== 'object') return false;
    state.route.stops.forEach(s => { if (s.marker && state.map) state.map.removeLayer(s.marker); });
    state.route.stops = []; state.markers.stops = [];
    if (state.route.polyline) { state.map.removeLayer(state.route.polyline); state.route.polyline = null; }
    state.route.actualDistance = null; state.route.actualDuration = null;
    state.currentOrigin = null; state.currentDestination = null;
    clearPOIMarkers();
    document.getElementById('origin-search').value = '';
    document.getElementById('destination-search').value = '';
    prefetchKey = '';
    restoreTripState(data);
    saveTripState();
    updateStopsList();
    notifyRouteChanged();
    return true;
}
window.VoyageMap = { getMap: () => state.map };
window.VoyageTrip = {
    snapshot: collectTripData,
    apply: applyTripData,
    hasTrip: () => state.route.stops.length > 0 || !!state.currentDestination
};
