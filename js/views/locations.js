import { saveLocationCoords } from "../store.js";
import {
  buildMapUrl,
  esc,
  extractCoordsFromMapLink,
  formatDateRange,
  formatDistance,
  haversineKm,
  sanitizeUrl,
  toast
} from "../utils.js";

const GEO_CACHE_KEY = "travel_plan_geo_cache_v1";

const CATEGORY_ICONS = {
  sightseeing: "🏛️",
  food: "🍜",
  activity: "🎢",
  transit: "🚗",
  flight: "✈️",
  shopping: "🛍️",
  hotel: "🏨"
};

// Persistent view state across re-renders
let filterDayId = "all";
let filterType = "all"; // "all" | "hotel" | "timed" | "idea"
let searchQuery = "";
let distanceUnit = ""; // "mi" | "km" (initialized from trip currency)
let userCoords = null; // { lat, lng } | null
let refPoint = null; // { lat, lng, label, isGps } | null
let locatingGps = false;
let selectedLocKey = "";

// Leaflet instance state (recreated when container is replaced)
let leafletMap = null;
let markerLayer = null;
let refLayer = null;
let markerByKey = new Map();
let geocodeRunId = 0;

/* =====================================================================
   GEOCODE CACHE & NOMINATIM LOOKUP
   ===================================================================== */
function readGeoCache() {
  try {
    const raw = localStorage.getItem(GEO_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function writeGeoCache(cache) {
  try {
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
  } catch (_) {
    // ignore quota errors
  }
}

function buildGeocodeQuery(loc) {
  const parts = [];
  const rawMap = String(loc.mapLink || "").trim();
  if (rawMap && !/^https?:\/\//i.test(rawMap)) {
    parts.push(rawMap);
  } else if (loc.title) {
    parts.push(loc.title);
  }
  const city = String(loc.city || "").trim();
  if (city && !parts.join(" ").toLowerCase().includes(city.toLowerCase())) {
    parts.push(city);
  }
  return parts.join(", ").trim();
}

async function geocodeNominatim(query) {
  if (!query) return null;
  const cache = readGeoCache();
  const key = query.toLowerCase();
  if (cache[key] !== undefined) {
    return cache[key]; // { lat, lng } or null
  }
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" }
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = Number(data[0].lat);
      const lng = Number(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const result = { lat, lng };
        cache[key] = result;
        writeGeoCache(cache);
        return result;
      }
    }
    cache[key] = null;
    writeGeoCache(cache);
    return null;
  } catch (_) {
    return null;
  }
}

/* =====================================================================
   COLLECT ALL TRIP LOCATIONS
   ===================================================================== */
function collectTripLocations(trip) {
  const locations = [];
  const cache = readGeoCache();

  const resolveLocCoords = (item, fallbackQuery) => {
    if (item.lat != null && item.lng != null && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))) {
      return { lat: Number(item.lat), lng: Number(item.lng) };
    }
    const fromLink = extractCoordsFromMapLink(item.mapLink);
    if (fromLink) return fromLink;
    if (fallbackQuery) {
      const cached = cache[fallbackQuery.toLowerCase()];
      if (cached && Number.isFinite(cached.lat) && Number.isFinite(cached.lng)) {
        return cached;
      }
    }
    return null;
  };

  // 1. Hotels
  (trip.hotels || []).forEach(h => {
    const city = h.city || trip.destination || "";
    const draft = {
      key: `hotel:${h.id}`,
      kind: "hotel",
      type: "hotel",
      id: h.id,
      dayId: "",
      dayLabel: "Hotel",
      title: h.name,
      subtitle: formatDateRange(h.checkIn, h.checkOut),
      city,
      icon: "🏨",
      image: h.image || "",
      mapLink: h.mapLink || h.name,
      website: h.website || "",
      notes: h.notes || "",
      starred: false,
      time: ""
    };
    const q = buildGeocodeQuery(draft);
    const coords = resolveLocCoords(h, q);
    draft.lat = coords?.lat ?? null;
    draft.lng = coords?.lng ?? null;
    draft.geocodeQuery = q;
    locations.push(draft);
  });

  // 2. Day stops (timed & untimed ideas)
  (trip.days || []).forEach(day => {
    const dayCity = day.city || trip.destination || "";
    (day.stops || []).forEach(s => {
      const hasTime = Boolean((s.time || "").trim());
      const isHotelStop = s.category === "hotel";
      const draft = {
        key: `stop:${s.id}`,
        kind: "stop",
        type: isHotelStop ? "hotel" : (hasTime ? "timed" : "idea"),
        id: s.id,
        dayId: day.id,
        dayLabel: day.label,
        title: s.title,
        subtitle: hasTime ? `${day.label} • ${s.time}` : `${day.label} • Anytime idea`,
        city: dayCity,
        icon: CATEGORY_ICONS[s.category] || (hasTime ? "📍" : "💡"),
        image: s.image || "",
        mapLink: s.mapLink || s.title,
        website: s.website || "",
        notes: s.notes || "",
        starred: Boolean(s.starred),
        time: s.time || ""
      };
      const q = buildGeocodeQuery(draft);
      const coords = resolveLocCoords(s, q);
      draft.lat = coords?.lat ?? null;
      draft.lng = coords?.lng ?? null;
      draft.geocodeQuery = q;
      locations.push(draft);
    });
  });

  // 3. Trip-level saved suggestions
  (trip.suggestions || []).forEach(sug => {
    const city = sug.city || trip.destination || "";
    const draft = {
      key: `suggestion:${sug.id}`,
      kind: "suggestion",
      type: "idea",
      id: sug.id,
      dayId: "",
      dayLabel: "Saved Idea",
      title: sug.title,
      subtitle: city ? `Saved Idea • ${city}` : "Saved Idea",
      city,
      icon: CATEGORY_ICONS[sug.category] || "💡",
      image: sug.image || "",
      mapLink: sug.mapLink || sug.title,
      website: sug.website || "",
      notes: sug.notes || "",
      starred: false,
      time: ""
    };
    const q = buildGeocodeQuery(draft);
    const coords = resolveLocCoords(sug, q);
    draft.lat = coords?.lat ?? null;
    draft.lng = coords?.lng ?? null;
    draft.geocodeQuery = q;
    locations.push(draft);
  });

  return locations;
}

/* =====================================================================
   LEAFLET MAP HELPERS
   ===================================================================== */
function destroyMap() {
  if (leafletMap) {
    try { leafletMap.remove(); } catch (_) {}
    leafletMap = null;
  }
  markerLayer = null;
  refLayer = null;
  markerByKey.clear();
}

function makePinIcon(loc, isSelected) {
  const L = window.L;
  const variantClass = loc.type === "hotel"
    ? "pin-hotel"
    : loc.type === "idea"
      ? "pin-idea"
      : "pin-timed";
  return L.divIcon({
    className: "custom-map-pin-wrap",
    html: `<div class="custom-map-pin ${variantClass} ${isSelected ? "is-selected" : ""}"><span>${esc(loc.icon)}</span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18]
  });
}

function makeRefIcon(isGps) {
  const L = window.L;
  return L.divIcon({
    className: "custom-map-pin-wrap",
    html: isGps
      ? `<div class="gps-user-dot" title="Your location"></div>`
      : `<div class="ref-point-dot" title="Reference point">★</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
}

function renderMapMarkers(locations, trip, modalApi, { fitBounds = true } = {}) {
  const L = window.L;
  if (!leafletMap || !L || !markerLayer || !refLayer) return;

  markerLayer.clearLayers();
  refLayer.clearLayers();
  markerByKey.clear();

  const boundsPts = [];

  if (refPoint && Number.isFinite(refPoint.lat) && Number.isFinite(refPoint.lng)) {
    boundsPts.push([refPoint.lat, refPoint.lng]);
    L.marker([refPoint.lat, refPoint.lng], {
      icon: makeRefIcon(Boolean(refPoint.isGps)),
      zIndexOffset: 1000
    })
      .bindPopup(`<strong>${esc(refPoint.label || "Your Location")}</strong>`)
      .addTo(refLayer);
  }

  locations.forEach(loc => {
    if (loc.lat == null || loc.lng == null) return;
    boundsPts.push([loc.lat, loc.lng]);
    const mapHref = buildMapUrl(loc.mapLink || loc.title, loc.city);
    const distText = refPoint && Number.isFinite(loc.distanceKm)
      ? `<div class="map-popup-dist">📏 ${esc(formatDistance(loc.distanceKm, distanceUnit))} away</div>`
      : "";

    const popupHtml = `
      <div class="map-popup">
        <div class="map-popup-sub">${esc(loc.subtitle || loc.dayLabel)}</div>
        <div class="map-popup-title">${esc(loc.icon)} ${esc(loc.title)}</div>
        ${distText}
        <div class="map-popup-actions">
          <a class="map-popup-link" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Directions</a>
          ${loc.kind === "stop" ? `<button type="button" class="map-popup-btn" data-popup-open-stop="${esc(loc.id)}" data-popup-day-id="${esc(loc.dayId)}">Details →</button>` : ""}
        </div>
      </div>
    `;

    const marker = L.marker([loc.lat, loc.lng], {
      icon: makePinIcon(loc, selectedLocKey === loc.key)
    })
      .bindPopup(popupHtml)
      .addTo(markerLayer);

    marker.on("popupopen", (e) => {
      const el = e.popup.getElement();
      if (!el) return;
      el.querySelector("[data-popup-open-stop]")?.addEventListener("click", (ev) => {
        const btn = ev.currentTarget;
        modalApi.openStopDetail?.(trip.id, btn.dataset.popupDayId, btn.dataset.popupStopId || btn.dataset.popupOpenStop);
      });
    });

    markerByKey.set(loc.key, marker);
  });

  if (fitBounds && boundsPts.length > 0) {
    if (boundsPts.length === 1) {
      leafletMap.setView(boundsPts[0], 14);
    } else {
      leafletMap.fitBounds(L.latLngBounds(boundsPts), { padding: [36, 36], maxZoom: 15 });
    }
  }
}

/* =====================================================================
   MAIN LOCATIONS & MAP VIEW
   ===================================================================== */
export function renderLocationsView(container, state, trip, modalApi) {
  if (!trip) {
    destroyMap();
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  if (!distanceUnit) {
    distanceUnit = trip.currency === "USD" ? "mi" : "km";
  }

  // Validate filterDayId belongs to active trip
  if (filterDayId !== "all" && !trip.days.some(d => d.id === filterDayId)) {
    filterDayId = "all";
  }

  const allLocations = collectTripLocations(trip);

  // Filter locations
  const qLower = searchQuery.trim().toLowerCase();
  let filtered = allLocations.filter(loc => {
    if (filterDayId !== "all") {
      // Keep hotels visible when filtering by day only if hotel matches that day, otherwise match dayId
      if (loc.kind === "stop" && loc.dayId !== filterDayId) return false;
      if (loc.kind === "suggestion") return false;
      if (loc.kind === "hotel") {
        const dayObj = trip.days.find(d => d.id === filterDayId);
        const hObj = (trip.hotels || []).find(h => h.id === loc.id);
        const linked = hObj && dayObj && (
          (Array.isArray(hObj.dayIds) && hObj.dayIds.includes(dayObj.id)) ||
          dayObj.hotelId === hObj.id ||
          (dayObj.date && hObj.checkIn && (
            dayObj.date === hObj.checkIn ||
            (hObj.checkOut && dayObj.date >= hObj.checkIn && dayObj.date <= hObj.checkOut)
          ))
        );
        if (!linked) return false;
      }
    }
    if (filterType !== "all" && loc.type !== filterType) return false;
    if (qLower) {
      const hay = `${loc.title} ${loc.city} ${loc.subtitle} ${loc.notes}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  // Compute distances if reference point (GPS or chosen place) is active
  filtered = filtered.map(loc => ({
    ...loc,
    distanceKm: (refPoint && loc.lat != null && loc.lng != null)
      ? haversineKm(refPoint, { lat: loc.lat, lng: loc.lng })
      : Infinity
  }));

  if (refPoint) {
    filtered.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  const pinnedCount = filtered.filter(l => l.lat != null && l.lng != null).length;
  const unpinned = allLocations.filter(l => l.lat == null && l.geocodeQuery);
  const pinnedChoices = allLocations.filter(l => l.lat != null && l.lng != null);

  destroyMap();

  container.innerHTML = `
    <div class="stack locations-view">
      <!-- Top Controls Card -->
      <section class="card stack" style="gap:12px;">
        <div class="row-between" style="flex-wrap:wrap; gap:8px;">
          <div>
            <h2 class="section-title">Locations & Map</h2>
            <p class="small muted">
              ${refPoint
                ? `Sorted closest to <strong>${esc(refPoint.label)}</strong>`
                : "See all trip spots on one map or sort by what's closest to you."}
            </p>
          </div>
          <div class="row" style="gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn ${refPoint?.isGps ? "btn-primary" : "btn-soft"} btn-sm" id="btn-locate-me" ${locatingGps ? "disabled" : ""}>
              ${locatingGps ? "Locating…" : "📍 Near Me"}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-unit" title="Switch miles / kilometers">
              ${distanceUnit === "mi" ? "mi" : "km"}
            </button>
          </div>
        </div>

        <!-- Reference Point Bar (GPS or pick a Hotel / Stop) -->
        <div class="locations-ref-row">
          <label for="loc-ref-select" class="small muted" style="white-space:nowrap;">Closest to:</label>
          <select id="loc-ref-select" class="control locations-ref-select" aria-label="Measure distance from">
            <option value="">Default order (no distance sort)</option>
            ${userCoords ? `<option value="__gps__" ${refPoint?.isGps ? "selected" : ""}>📍 My Current Location (GPS)</option>` : ""}
            ${pinnedChoices.map(loc => `
              <option value="${esc(loc.key)}" ${!refPoint?.isGps && refPoint?.key === loc.key ? "selected" : ""}>
                ${esc(loc.icon)} ${esc(loc.title)}${loc.type === "hotel" ? " (Hotel)" : ""}
              </option>
            `).join("")}
          </select>
          ${refPoint ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-ref" title="Clear distance sort">✕</button>` : ""}
        </div>

        <!-- Interactive Map Container -->
        <div class="locations-map-shell">
          <div id="locations-leaflet-map" class="locations-map-canvas" role="region" aria-label="Trip locations map"></div>
          <div class="locations-map-status" id="locations-map-status">
            <span>📌 ${pinnedCount}/${filtered.length} pinned</span>
            ${unpinned.length ? `<span id="geocode-progress" class="muted">• Finding pins…</span>` : ""}
          </div>
        </div>

        <!-- Map Legend -->
        <div class="locations-legend">
          <span class="legend-item"><span class="legend-dot pin-hotel"></span>Hotel</span>
          <span class="legend-item"><span class="legend-dot pin-timed"></span>Timed Stop</span>
          <span class="legend-item"><span class="legend-dot pin-idea"></span>Suggested Idea</span>
          ${refPoint ? `<span class="legend-item"><span class="legend-dot ${refPoint.isGps ? "pin-gps" : "pin-ref"}"></span>${esc(refPoint.isGps ? "You" : "Start")}</span>` : ""}
        </div>
      </section>

      <!-- Search & Filter Controls -->
      <div class="stack" style="gap:10px;">
        <div class="search-bar">
          <span aria-hidden="true">🔍</span>
          <input id="loc-search-input" type="search" placeholder="Search places, hotels, cities…" value="${esc(searchQuery)}" />
        </div>

        <!-- Type Filter Chips -->
        <div class="day-pills-bar" role="group" aria-label="Filter by type">
          ${[
            { id: "all", label: `All (${allLocations.length})` },
            { id: "hotel", label: "🏨 Hotels" },
            { id: "timed", label: "🕒 Timed" },
            { id: "idea", label: "💡 Ideas" }
          ].map(t => `
            <button type="button" class="day-pill ${filterType === t.id ? "active" : ""}" data-loc-type="${t.id}">
              ${esc(t.label)}
            </button>
          `).join("")}
        </div>

        <!-- Day Filter Chips -->
        ${trip.days.length > 1 ? `
          <div class="day-pills-bar" role="group" aria-label="Filter by day">
            <button type="button" class="day-pill ${filterDayId === "all" ? "active" : ""}" data-loc-day="all">All Days</button>
            ${trip.days.map(d => `
              <button type="button" class="day-pill ${filterDayId === d.id ? "active" : ""}" data-loc-day="${esc(d.id)}">
                ${esc(d.label)}
              </button>
            `).join("")}
          </div>
        ` : ""}
      </div>

      <!-- Locations List -->
      ${filtered.length ? `
        <div class="stack" style="gap:10px;">
          ${filtered.map(loc => {
            const mapHref = buildMapUrl(loc.mapLink || loc.title, loc.city);
            const webHref = sanitizeUrl(loc.website);
            const hasCoords = loc.lat != null && loc.lng != null;
            const distLabel = refPoint && Number.isFinite(loc.distanceKm)
              ? formatDistance(loc.distanceKm, distanceUnit)
              : "";
            const isRef = !refPoint?.isGps && refPoint?.key === loc.key;

            return `
              <article class="card location-row-card ${selectedLocKey === loc.key ? "is-selected" : ""}" data-loc-card="${esc(loc.key)}">
                <div class="location-row-main">
                  <div class="location-thumb ${loc.type === "hotel" ? "is-hotel" : ""}">
                    ${loc.image
                      ? `<img src="${esc(loc.image)}" alt="${esc(loc.title)}" loading="lazy" />`
                      : `<span>${esc(loc.icon)}</span>`
                    }
                  </div>
                  <div class="location-row-info">
                    <div class="stop-meta-row">
                      <span class="pill ${loc.type === "hotel" ? "pill-accent" : ""}">${esc(loc.subtitle || loc.dayLabel)}</span>
                      ${distLabel ? `<span class="distance-pill">📏 ${esc(distLabel)}</span>` : ""}
                      ${!hasCoords ? `<span class="small muted">No map pin yet</span>` : ""}
                    </div>
                    <h4 class="stop-title">${esc(loc.title)}</h4>
                    ${loc.city ? `<p class="small muted">${esc(loc.city)}</p>` : ""}
                    ${loc.notes ? `<p class="stop-notes" style="margin-top:3px;">${esc(loc.notes)}</p>` : ""}
                    <div class="stop-links-row">
                      <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Directions</a>
                      ${hasCoords ? `<button type="button" class="link-chip link-chip-btn" data-focus-pin="${esc(loc.key)}">🗺️ Show Pin</button>` : ""}
                      ${hasCoords ? `<button type="button" class="link-chip link-chip-btn ${isRef ? "is-active" : ""}" data-set-ref="${esc(loc.key)}">${isRef ? "★ Start Point" : "🧭 Closest to here"}</button>` : ""}
                      ${loc.kind === "stop" ? `<button type="button" class="link-chip link-chip-btn" data-open-loc-stop="${esc(loc.id)}" data-open-loc-day="${esc(loc.dayId)}">Details →</button>` : ""}
                      ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Site</a>` : ""}
                    </div>
                  </div>
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <div class="empty-state">
          <h3>No matching locations</h3>
          <p class="small">Try clearing your search or switching filters.</p>
        </div>
      `}
    </div>
  `;

  // Initialize Leaflet map if library is available
  const mapEl = container.querySelector("#locations-leaflet-map");
  if (mapEl && window.L) {
    const L = window.L;
    leafletMap = L.map(mapEl, {
      zoomControl: true,
      scrollWheelZoom: false
    }).setView([35.6762, 139.6503], 4);

    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>',
      maxZoom: 19
    }).addTo(leafletMap);

    markerLayer = L.layerGroup().addTo(leafletMap);
    refLayer = L.layerGroup().addTo(leafletMap);

    renderMapMarkers(filtered, trip, modalApi, { fitBounds: true });
    setTimeout(() => leafletMap?.invalidateSize(), 80);
  } else if (mapEl) {
    mapEl.innerHTML = `<div class="map-offline-fallback"><p class="small muted">Map tiles unavailable offline — use the list below for one-tap Google Maps directions.</p></div>`;
  }

  // Wire controls
  container.querySelector("#btn-locate-me")?.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      toast("Location is not supported on this device", true);
      return;
    }
    locatingGps = true;
    renderLocationsView(container, state, trip, modalApi);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        locatingGps = false;
        userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        refPoint = { ...userCoords, label: "Your Location", isGps: true, key: "__gps__" };
        toast("Sorted by closest to you");
        renderLocationsView(container, state, trip, modalApi);
      },
      (err) => {
        locatingGps = false;
        toast(err.code === 1 ? "Location permission denied" : "Could not get your location", true);
        renderLocationsView(container, state, trip, modalApi);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });

  container.querySelector("#btn-toggle-unit")?.addEventListener("click", () => {
    distanceUnit = distanceUnit === "mi" ? "km" : "mi";
    renderLocationsView(container, state, trip, modalApi);
  });

  container.querySelector("#loc-ref-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (!val) {
      refPoint = null;
    } else if (val === "__gps__" && userCoords) {
      refPoint = { ...userCoords, label: "Your Location", isGps: true, key: "__gps__" };
    } else {
      const target = pinnedChoices.find(l => l.key === val);
      if (target) {
        refPoint = { lat: target.lat, lng: target.lng, label: target.title, isGps: false, key: target.key };
      }
    }
    renderLocationsView(container, state, trip, modalApi);
  });

  container.querySelector("#btn-clear-ref")?.addEventListener("click", () => {
    refPoint = null;
    renderLocationsView(container, state, trip, modalApi);
  });

  const searchInp = container.querySelector("#loc-search-input");
  searchInp?.addEventListener("input", () => {
    searchQuery = searchInp.value;
    const pos = searchInp.selectionStart;
    renderLocationsView(container, state, trip, modalApi);
    const nextInp = container.querySelector("#loc-search-input");
    if (nextInp) {
      nextInp.focus();
      if (pos != null) nextInp.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll("[data-loc-type]").forEach(btn => {
    btn.addEventListener("click", () => {
      filterType = btn.dataset.locType;
      renderLocationsView(container, state, trip, modalApi);
    });
  });

  container.querySelectorAll("[data-loc-day]").forEach(btn => {
    btn.addEventListener("click", () => {
      filterDayId = btn.dataset.locDay;
      renderLocationsView(container, state, trip, modalApi);
    });
  });

  container.querySelectorAll("[data-focus-pin]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.focusPin;
      selectedLocKey = key;
      const marker = markerByKey.get(key);
      if (marker && leafletMap) {
        leafletMap.setView(marker.getLatLng(), Math.max(leafletMap.getZoom(), 15), { animate: true });
        marker.openPopup();
        container.querySelector(".locations-map-shell")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });

  container.querySelectorAll("[data-set-ref]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.setRef;
      const target = allLocations.find(l => l.key === key);
      if (target && target.lat != null && target.lng != null) {
        refPoint = { lat: target.lat, lng: target.lng, label: target.title, isGps: false, key: target.key };
        toast(`Showing spots closest to ${target.title}`);
        renderLocationsView(container, state, trip, modalApi);
      }
    });
  });

  container.querySelectorAll("[data-open-loc-stop]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      modalApi.openStopDetail?.(trip.id, btn.dataset.openLocDay, btn.dataset.openLocStop);
    });
  });

  // Background geocode any unpinned locations (rate-limited for Nominatim)
  if (unpinned.length > 0 && navigator.onLine !== false) {
    const runId = ++geocodeRunId;
    (async () => {
      let updatedAny = false;
      for (let i = 0; i < unpinned.length; i++) {
        if (runId !== geocodeRunId) return;
        const loc = unpinned[i];
        const coords = await geocodeNominatim(loc.geocodeQuery);
        if (runId !== geocodeRunId) return;
        if (coords) {
          saveLocationCoords(loc.kind, loc.id, coords.lat, coords.lng, { dayId: loc.dayId, silent: true });
          updatedAny = true;
        }
        // Polite 1.1s spacing between Nominatim requests
        if (i < unpinned.length - 1) {
          await new Promise(r => setTimeout(r, 1100));
        }
      }
      if (runId === geocodeRunId && updatedAny && state.ui.activeTab === "map") {
        renderLocationsView(container, state, trip, modalApi);
      } else if (runId === geocodeRunId) {
        const prog = container.querySelector("#geocode-progress");
        if (prog) prog.remove();
      }
    })();
  }
}
