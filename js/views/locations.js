import { resetAutoGeocodedCoords, saveLocationCoords } from "../store.js";
import { geocodeLocationsWithAI, getGeminiKey } from "../ai.js";
import {
  buildGoogleMapsMultiStopUrl,
  buildMapUrl,
  buildTripKml,
  esc,
  extractCoordsFromMapLink,
  extractQueryFromMapLink,
  formatDateRange,
  formatDistance,
  haversineKm,
  sanitizeUrl,
  toast
} from "../utils.js";

const GEO_CACHE_KEY = "travel_plan_geo_cache_v2";
const CITY_ANCHOR_CACHE_KEY = "travel_plan_city_anchor_v1";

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
let aiLocatingPins = false;
let selectedLocKey = "";

const TILE_LAYER_URL = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const TILE_LAYER_OPTS = {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: "abcd",
  maxZoom: 20
};

// Session-only failure set (never persisted so retries always work on reload or Re-check)
const sessionFailedKeys = new Set();

// Leaflet instance state (recreated when container is replaced)
let leafletMap = null;
let markerLayer = null;
let refLayer = null;
let markerByKey = new Map();
let geocodeRunId = 0;

/* =====================================================================
   GEOCODE CACHE & MULTI-PROVIDER LOOKUP (PHOTON + NOMINATIM)
   ===================================================================== */
function readJsonStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function writeJsonStorage(key, obj) {
  try {
    localStorage.setItem(key, JSON.stringify(obj));
  } catch (_) {
    // ignore quota errors
  }
}

function clearGeoCaches() {
  sessionFailedKeys.clear();
  try {
    localStorage.removeItem(GEO_CACHE_KEY);
    localStorage.removeItem(CITY_ANCHOR_CACHE_KEY);
    localStorage.removeItem("travel_plan_geo_cache_v1");
  } catch (_) {
    // ignore
  }
}

function isMultiPlaceList(str) {
  return /[•|;]/.test(String(str || ""));
}

function splitDestinationParts(dest) {
  return String(dest || "")
    .split(/[•|;]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function getCleanCityForItem(itemCity, trip) {
  const c = String(itemCity || "").trim();
  if (c && !isMultiPlaceList(c)) return c;
  const dest = String(trip?.destination || "").trim();
  if (dest && !isMultiPlaceList(dest)) return dest;
  return "";
}

function getTripRegionHint(trip) {
  const title = String(trip?.title || "").trim();
  const dest = String(trip?.destination || "").trim();
  // If destination is a single place/region, prefer it; otherwise use trip title if it looks like a place (e.g. "Japan")
  if (dest && !isMultiPlaceList(dest)) return dest;
  if (title && !/\b(road\s*trip|trip|vacation|getaway|holiday|weekend)\b/i.test(title)) {
    return title;
  }
  const parts = splitDestinationParts(dest);
  return parts[0] || "";
}

function simplifyPlaceTitle(title) {
  const clean = String(title || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(stop|visit|lunch|dinner|breakfast|brunch|coffee|walk|tour|optional|local)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Split compound titles like "Miyajima & Itsukushima Shrine" -> try the more specific part(s)
  const parts = clean
    .split(/\s*(?:&|\band\b|\/|\||–|—)\s*/i)
    .map(p => p.trim())
    .filter(p => p.length >= 3);
  return { clean, parts };
}

function appendContextIfMissing(base, context) {
  const b = String(base || "").trim();
  const c = String(context || "").trim();
  if (!b) return "";
  if (!c) return b;
  if (b.toLowerCase().includes(c.toLowerCase())) return b;
  return `${b}, ${c}`;
}

function buildGeocodeCandidates(loc, trip) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const clean = String(q || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2) return;
    const k = clean.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      queries.push(clean);
    }
  };

  const city = getCleanCityForItem(loc.city, trip);
  const region = getTripRegionHint(trip);
  const contextFull = [city, region && !city.toLowerCase().includes(region.toLowerCase()) ? region : ""]
    .filter(Boolean)
    .join(", ");

  const fromLinkQuery = extractQueryFromMapLink(loc.mapLink);
  const title = String(loc.title || "").trim();

  // 1. Extracted query from mapLink (most specific, e.g. pasted Google Maps place/search or typed address)
  if (fromLinkQuery) {
    push(appendContextIfMissing(fromLinkQuery, contextFull));
    if (city && city !== contextFull) push(appendContextIfMissing(fromLinkQuery, city));
    push(fromLinkQuery);
  }

  // 2. Place title + city/region
  if (title) {
    push(appendContextIfMissing(title, contextFull));
    if (city && city !== contextFull) push(appendContextIfMissing(title, city));
  }

  // 3. Simplified / split compound titles (e.g. "Genbaku Dome & Peace Park" -> "Genbaku Dome, Hiroshima")
  if (title) {
    const { clean, parts } = simplifyPlaceTitle(title);
    if (clean && clean.toLowerCase() !== title.toLowerCase()) {
      push(appendContextIfMissing(clean, city || region));
    }
    // Try longest / most specific sub-parts first
    [...parts].sort((a, b) => b.length - a.length).forEach(part => {
      push(appendContextIfMissing(part, city || region));
    });
  }

  return queries;
}

function formatPhotonAddress(props = {}) {
  const parts = [
    props.name,
    [props.housenumber, props.street].filter(Boolean).join(" "),
    props.district || props.locality,
    props.city || props.town || props.village,
    props.state,
    props.country
  ].filter(Boolean);
  // Deduplicate adjacent identical tokens
  const dedup = [];
  for (const p of parts) {
    if (!dedup.some(x => x.toLowerCase() === p.toLowerCase())) dedup.push(p);
  }
  return dedup.join(", ");
}

async function searchPhoton(query, { bias = null, limit = 5 } = {}) {
  if (!query) return [];
  try {
    let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=${limit}&lang=en`;
    if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)) {
      url += `&lat=${bias.lat.toFixed(4)}&lon=${bias.lng.toFixed(4)}`;
    }
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return [];
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    return features
      .map(f => {
        const coords = f?.geometry?.coordinates;
        const lng = Number(coords?.[0]);
        const lat = Number(coords?.[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const props = f.properties || {};
        return {
          lat,
          lng,
          name: props.name || query,
          label: formatPhotonAddress(props) || query,
          source: "photon"
        };
      })
      .filter(Boolean);
  } catch (_) {
    return [];
  }
}

async function searchNominatim(query, { bias = null, limit = 5 } = {}) {
  if (!query) return [];
  try {
    let url = `https://nominatim.openstreetmap.org/search?format=json&limit=${limit}&q=${encodeURIComponent(query)}`;
    if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)) {
      const d = 1.5; // ~150km viewbox bias (not bounded=1, just preferred)
      url += `&viewbox=${(bias.lng - d).toFixed(4)},${(bias.lat + d).toFixed(4)},${(bias.lng + d).toFixed(4)},${(bias.lat - d).toFixed(4)}`;
    }
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .map(item => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return {
          lat,
          lng,
          name: item.name || item.display_name?.split(",")[0] || query,
          label: item.display_name || query,
          source: "nominatim"
        };
      })
      .filter(Boolean);
  } catch (_) {
    return [];
  }
}

function pickBestCandidate(candidates, { cityAnchor = null, tripAnchor = null } = {}) {
  if (!candidates.length) return null;

  // If we have a city anchor, strongly prefer candidates within a reasonable radius of that city
  if (cityAnchor) {
    const scored = candidates.map((c, idx) => ({
      ...c,
      distKm: haversineKm(cityAnchor, c),
      idx
    }));
    const local = scored.filter(c => c.distKm <= 120);
    if (local.length > 0) {
      // Among local results, prefer top-ranked ones unless another is drastically closer
      local.sort((a, b) => (a.idx * 8 + a.distKm) - (b.idx * 8 + b.distKm));
      return local[0];
    }
    // Wider regional fallback (e.g. day trip / road trip stop near city)
    const regional = scored.filter(c => c.distKm <= 600);
    if (regional.length > 0) {
      regional.sort((a, b) => a.distKm - b.distKm);
      return regional[0];
    }
    // Reject obvious wrong-continent matches when cityAnchor is known
    return null;
  }

  if (tripAnchor) {
    const scored = candidates.map((c, idx) => ({
      ...c,
      distKm: haversineKm(tripAnchor, c),
      idx
    }));
    const inRegion = scored.filter(c => c.distKm <= 1800);
    if (inRegion.length > 0) {
      inRegion.sort((a, b) => (a.idx * 25 + a.distKm) - (b.idx * 25 + b.distKm));
      return inRegion[0];
    }
  }

  return candidates[0];
}

async function resolveAnchorCoords(placeName, bias = null) {
  const clean = String(placeName || "").trim();
  if (!clean) return null;
  const cache = readJsonStorage(CITY_ANCHOR_CACHE_KEY);
  const key = clean.toLowerCase();
  if (cache[key] && Number.isFinite(cache[key].lat) && Number.isFinite(cache[key].lng)) {
    return cache[key];
  }
  const results = await searchPhoton(clean, { bias, limit: 3 });
  const best = pickBestCandidate(results, { tripAnchor: bias }) || (await searchNominatim(clean, { bias, limit: 3 }))[0];
  if (best) {
    const coords = { lat: best.lat, lng: best.lng };
    cache[key] = coords;
    writeJsonStorage(CITY_ANCHOR_CACHE_KEY, cache);
    return coords;
  }
  return null;
}

async function geocodeLocationSmart(loc, trip, { cityAnchor = null, tripAnchor = null } = {}) {
  const queries = buildGeocodeCandidates(loc, trip);
  if (!queries.length) return null;

  const cache = readJsonStorage(GEO_CACHE_KEY);
  const bias = cityAnchor || tripAnchor;

  // Check cache first across candidate queries
  for (const q of queries) {
    const key = q.toLowerCase();
    const cached = cache[key];
    if (cached && Number.isFinite(cached.lat) && Number.isFinite(cached.lng)) {
      if (!cityAnchor || haversineKm(cityAnchor, cached) <= 600) {
        return cached;
      }
    }
  }

  // 1. Try Photon first (fast, fuzzy-friendly, supports lat/lon bias)
  for (let i = 0; i < Math.min(queries.length, 3); i++) {
    const q = queries[i];
    const results = await searchPhoton(q, { bias, limit: 5 });
    const best = pickBestCandidate(results, { cityAnchor, tripAnchor });
    if (best) {
      const coords = { lat: best.lat, lng: best.lng };
      cache[queries[0].toLowerCase()] = coords;
      cache[q.toLowerCase()] = coords;
      writeJsonStorage(GEO_CACHE_KEY, cache);
      return coords;
    }
  }

  // 2. Fallback to Nominatim for top 2 queries
  for (let i = 0; i < Math.min(queries.length, 2); i++) {
    const q = queries[i];
    const results = await searchNominatim(q, { bias, limit: 5 });
    const best = pickBestCandidate(results, { cityAnchor, tripAnchor });
    if (best) {
      const coords = { lat: best.lat, lng: best.lng };
      cache[queries[0].toLowerCase()] = coords;
      cache[q.toLowerCase()] = coords;
      writeJsonStorage(GEO_CACHE_KEY, cache);
      return coords;
    }
    if (i === 0 && queries.length > 1) {
      await new Promise(r => setTimeout(r, 900));
    }
  }

  return null;
}

async function searchPlacesForPicker(query, bias = null) {
  const q = String(query || "").trim();
  if (!q) return [];
  const [photonRes, nomRes] = await Promise.all([
    searchPhoton(q, { bias, limit: 5 }),
    searchNominatim(q, { bias, limit: 5 })
  ]);
  const combined = [...photonRes, ...nomRes];
  // Deduplicate results that are within 150m of each other
  const unique = [];
  for (const item of combined) {
    const dup = unique.some(u => haversineKm(u, item) < 0.15);
    if (!dup) unique.push(item);
  }
  if (bias) {
    unique.sort((a, b) => haversineKm(bias, a) - haversineKm(bias, b));
  }
  return unique.slice(0, 6);
}

/* =====================================================================
   COLLECT ALL TRIP LOCATIONS
   ===================================================================== */
function collectTripLocations(trip) {
  const locations = [];
  const cache = readJsonStorage(GEO_CACHE_KEY);

  const resolveLocCoords = (item, fallbackQueries) => {
    const hasStored =
      item.lat != null && item.lng != null &&
      Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)) &&
      !(Number(item.lat) === 0 && Number(item.lng) === 0);

    // 1. Manually placed pin always wins
    if (item.coordsManual && hasStored) {
      return { lat: Number(item.lat), lng: Number(item.lng), source: "manual" };
    }
    // 2. Explicit coordinates inside a pasted Google Maps link win over stale auto-geocode
    const fromLink = extractCoordsFromMapLink(item.mapLink);
    if (fromLink) return { ...fromLink, source: "link" };
    // 3. Stored geocoded coords
    if (hasStored) {
      return { lat: Number(item.lat), lng: Number(item.lng), source: "stored" };
    }
    // 4. Local geocode cache
    for (const q of fallbackQueries) {
      const cached = cache[q.toLowerCase()];
      if (cached && Number.isFinite(cached.lat) && Number.isFinite(cached.lng)) {
        return { lat: cached.lat, lng: cached.lng, source: "cache" };
      }
    }
    return null;
  };

  // 1. Hotels
  (trip.hotels || []).forEach(h => {
    const city = getCleanCityForItem(h.city, trip);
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
      time: "",
      coordsManual: Boolean(h.coordsManual)
    };
    const queries = buildGeocodeCandidates(draft, trip);
    const coords = resolveLocCoords(h, queries);
    draft.lat = coords?.lat ?? null;
    draft.lng = coords?.lng ?? null;
    draft.geocodeQueries = queries;
    locations.push(draft);
  });

  // 2. Day stops (timed & untimed ideas)
  (trip.days || []).forEach(day => {
    const dayCity = getCleanCityForItem(day.city, trip);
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
        time: s.time || "",
        coordsManual: Boolean(s.coordsManual)
      };
      const queries = buildGeocodeCandidates(draft, trip);
      const coords = resolveLocCoords(s, queries);
      draft.lat = coords?.lat ?? null;
      draft.lng = coords?.lng ?? null;
      draft.geocodeQueries = queries;
      locations.push(draft);
    });
  });

  // 3. Trip-level saved suggestions
  (trip.suggestions || []).forEach(sug => {
    const city = getCleanCityForItem(sug.city, trip);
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
      time: "",
      coordsManual: Boolean(sug.coordsManual)
    };
    const queries = buildGeocodeCandidates(draft, trip);
    const coords = resolveLocCoords(sug, queries);
    draft.lat = coords?.lat ?? null;
    draft.lng = coords?.lng ?? null;
    draft.geocodeQueries = queries;
    locations.push(draft);
  });

  return locations;
}

/* =====================================================================
   FIX / SET PIN MODAL (SEARCH + PASTE MAPS LINK + TAP ON MAP)
   ===================================================================== */
function openFixPinModal(loc, trip, modalApi, allLocations, onSaved) {
  const { showModal, closeActiveModal } = modalApi;
  let pickedLat = loc.lat != null ? loc.lat : null;
  let pickedLng = loc.lng != null ? loc.lng : null;
  let pickerMap = null;
  let pickerMarker = null;

  // Compute a good default center for the mini-map
  const pinnedOthers = allLocations.filter(l => l.lat != null && l.lng != null && l.key !== loc.key);
  const sameCityPin = pinnedOthers.find(l => l.city && loc.city && l.city.toLowerCase() === loc.city.toLowerCase());
  const defaultCenter = pickedLat != null && pickedLng != null
    ? { lat: pickedLat, lng: pickedLng }
    : sameCityPin
      ? { lat: sameCityPin.lat, lng: sameCityPin.lng }
      : pinnedOthers[0]
        ? { lat: pinnedOthers[0].lat, lng: pinnedOthers[0].lng }
        : { lat: 35.6762, lng: 139.6503 };

  const initialQuery = [loc.title, loc.city].filter(Boolean).join(", ");

  const sheet = showModal({
    title: loc.lat != null ? "Fix Map Pin" : "Set Map Pin",
    bodyHtml: `
      <div class="stack" style="gap:12px;">
        <div>
          <strong>${esc(loc.icon)} ${esc(loc.title)}</strong>
          <p class="small muted">Search for the exact spot, paste a Google Maps link or coordinates, or tap/drag the pin on the map.</p>
        </div>

        <form id="pin-search-form" class="row" style="gap:6px;">
          <input
            id="pin-search-input"
            class="control"
            type="text"
            placeholder="Search place, address, or paste Google Maps link…"
            value="${esc(initialQuery)}"
            autocomplete="off"
          />
          <button type="submit" class="btn btn-soft btn-sm" id="btn-pin-search" style="white-space:nowrap;">🔍 Find</button>
        </form>

        <div id="pin-search-results" class="pin-search-results hidden"></div>

        <div class="pin-picker-map-wrap">
          <div id="pin-picker-map" class="pin-picker-map"></div>
          <div class="pin-picker-coords small muted" id="pin-picker-coords">
            ${pickedLat != null && pickedLng != null
              ? `📍 ${pickedLat.toFixed(5)}, ${pickedLng.toFixed(5)} — tap map or drag pin to adjust`
              : "Tap anywhere on the map to drop a pin"}
          </div>
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="btn-pin-cancel">Cancel</button>
      <button type="button" class="btn btn-primary" id="btn-pin-save" ${pickedLat == null ? "disabled" : ""}>Save Pin</button>
    `
  });

  const searchInput = sheet.querySelector("#pin-search-input");
  const searchBtn = sheet.querySelector("#btn-pin-search");
  const resultsEl = sheet.querySelector("#pin-search-results");
  const coordsEl = sheet.querySelector("#pin-picker-coords");
  const saveBtn = sheet.querySelector("#btn-pin-save");
  const mapEl = sheet.querySelector("#pin-picker-map");

  const cleanupAndClose = () => {
    if (pickerMap) {
      try { pickerMap.remove(); } catch (_) {}
      pickerMap = null;
    }
    closeActiveModal();
  };

  const setPicked = (lat, lng, { pan = true, zoom = 15 } = {}) => {
    pickedLat = lat;
    pickedLng = lng;
    if (saveBtn) saveBtn.disabled = false;
    if (coordsEl) {
      coordsEl.textContent = `📍 ${lat.toFixed(5)}, ${lng.toFixed(5)} — tap map or drag pin to adjust`;
    }
    if (pickerMap && window.L) {
      if (!pickerMarker) {
        pickerMarker = window.L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
        pickerMarker.on("dragend", () => {
          const pos = pickerMarker.getLatLng();
          setPicked(pos.lat, pos.lng, { pan: false });
        });
      } else {
        pickerMarker.setLatLng([lat, lng]);
      }
      if (pan) {
        pickerMap.setView([lat, lng], Math.max(pickerMap.getZoom(), zoom), { animate: true });
      }
    }
  };

  if (mapEl && window.L) {
    pickerMap = window.L.map(mapEl, { zoomControl: true }).setView(
      [defaultCenter.lat, defaultCenter.lng],
      pickedLat != null ? 15 : 11
    );
    window.L.tileLayer(TILE_LAYER_URL, TILE_LAYER_OPTS).addTo(pickerMap);

    if (pickedLat != null && pickedLng != null) {
      setPicked(pickedLat, pickedLng, { pan: false });
    }

    pickerMap.on("click", (e) => {
      setPicked(e.latlng.lat, e.latlng.lng, { pan: false });
    });

    setTimeout(() => pickerMap?.invalidateSize(), 120);
  }

  const runSearch = async () => {
    const val = (searchInput?.value || "").trim();
    if (!val) return;

    // 1. Check if the user pasted a Google Maps URL with coordinates or raw "lat, lng"
    const directCoords = extractCoordsFromMapLink(val);
    if (directCoords) {
      setPicked(directCoords.lat, directCoords.lng, { pan: true, zoom: 16 });
      resultsEl.innerHTML = "";
      resultsEl.classList.add("hidden");
      toast("Pin snapped to coordinates from link");
      return;
    }

    // 2. If it's a Google Maps URL without coords, extract the place query from it
    const queryToSearch = extractQueryFromMapLink(val) || val;

    searchBtn.disabled = true;
    searchBtn.textContent = "…";
    resultsEl.classList.remove("hidden");
    resultsEl.innerHTML = `<div class="small muted" style="padding:8px;">Searching…</div>`;

    try {
      const bias = sameCityPin || (pickedLat != null ? { lat: pickedLat, lng: pickedLng } : defaultCenter);
      const matches = await searchPlacesForPicker(queryToSearch, bias);
      if (!matches.length) {
        resultsEl.innerHTML = `<div class="small muted" style="padding:8px;">No matches found. Try adding the city/country, pasting a Google Maps link, or tapping on the map below.</div>`;
        return;
      }
      resultsEl.innerHTML = matches.map((m, idx) => `
        <button type="button" class="pin-result-item" data-pick-idx="${idx}">
          <span class="pin-result-name">📍 ${esc(m.name)}</span>
          <span class="pin-result-addr small muted">${esc(m.label)}</span>
        </button>
      `).join("");

      resultsEl.querySelectorAll("[data-pick-idx]").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = matches[Number(btn.dataset.pickIdx)];
          if (!item) return;
          setPicked(item.lat, item.lng, { pan: true, zoom: 16 });
          resultsEl.classList.add("hidden");
        });
      });
    } finally {
      searchBtn.disabled = false;
      searchBtn.textContent = "🔍 Find";
    }
  };

  sheet.querySelector("#pin-search-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    runSearch();
  });

  searchInput?.addEventListener("paste", () => {
    setTimeout(() => {
      const val = (searchInput.value || "").trim();
      const coords = extractCoordsFromMapLink(val);
      if (coords) {
        setPicked(coords.lat, coords.lng, { pan: true, zoom: 16 });
        toast("Pin snapped to coordinates from pasted link");
      }
    }, 30);
  });

  sheet.querySelector("#btn-pin-cancel")?.addEventListener("click", cleanupAndClose);
  sheet.querySelector("#btn-pin-save")?.addEventListener("click", () => {
    if (pickedLat == null || pickedLng == null) return;
    saveLocationCoords(loc.kind, loc.id, pickedLat, pickedLng, { dayId: loc.dayId, manual: true });
    sessionFailedKeys.delete(loc.key);
    cleanupAndClose();
    toast(`Updated map pin for ${loc.title}`);
    onSaved?.();
  });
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

function addSingleMarker(loc, trip, modalApi, onFixPin) {
  const L = window.L;
  if (!leafletMap || !L || !markerLayer || loc.lat == null || loc.lng == null) return null;

  const existing = markerByKey.get(loc.key);
  if (existing) {
    markerLayer.removeLayer(existing);
    markerByKey.delete(loc.key);
  }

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
        <button type="button" class="map-popup-btn" data-popup-fix-pin="${esc(loc.key)}">📌 Fix Pin</button>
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
    el.querySelector("[data-popup-fix-pin]")?.addEventListener("click", () => {
      marker.closePopup();
      onFixPin?.(loc);
    });
  });

  markerByKey.set(loc.key, marker);
  return marker;
}

function fitMapToMarkers() {
  const L = window.L;
  if (!leafletMap || !L) return;
  const pts = [];
  if (refPoint && Number.isFinite(refPoint.lat) && Number.isFinite(refPoint.lng)) {
    pts.push([refPoint.lat, refPoint.lng]);
  }
  markerByKey.forEach(m => {
    const ll = m.getLatLng();
    if (ll) pts.push([ll.lat, ll.lng]);
  });
  if (pts.length === 1) {
    leafletMap.setView(pts[0], 14);
  } else if (pts.length > 1) {
    leafletMap.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 15 });
  }
}

function renderMapMarkers(locations, trip, modalApi, { fitBounds = true, onFixPin = null } = {}) {
  const L = window.L;
  if (!leafletMap || !L || !markerLayer || !refLayer) return;

  markerLayer.clearLayers();
  refLayer.clearLayers();
  markerByKey.clear();

  if (refPoint && Number.isFinite(refPoint.lat) && Number.isFinite(refPoint.lng)) {
    L.marker([refPoint.lat, refPoint.lng], {
      icon: makeRefIcon(Boolean(refPoint.isGps)),
      zIndexOffset: 1000
    })
      .bindPopup(`<strong>${esc(refPoint.label || "Your Location")}</strong>`)
      .addTo(refLayer);
  }

  locations.forEach(loc => {
    if (loc.lat == null || loc.lng == null) return;
    addSingleMarker(loc, trip, modalApi, onFixPin);
  });

  if (fitBounds) {
    fitMapToMarkers();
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
  const unpinned = allLocations.filter(l =>
    l.lat == null && l.geocodeQueries.length > 0 && !sessionFailedKeys.has(l.key)
  );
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
                : "See all trip spots on one map or tap Fix Pin on any spot to adjust it."}
            </p>
          </div>
          <div class="row" style="gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn ${refPoint?.isGps ? "btn-primary" : "btn-soft"} btn-sm" id="btn-locate-me" ${locatingGps ? "disabled" : ""}>
              ${locatingGps ? "Locating…" : "📍 Near Me"}
            </button>
            <button type="button" class="btn btn-ai btn-sm" id="btn-ai-locate-pins" ${aiLocatingPins ? "disabled" : ""} title="Use Gemini AI to find accurate coordinates for all non-manual pins">
              ${aiLocatingPins ? "✦ Locating…" : "✦ AI Fix Pins"}
            </button>
            <button type="button" class="btn btn-soft btn-sm" id="btn-open-gmaps-all" ${filtered.length === 0 ? "disabled" : ""} title="Open visible stops together in Google Maps">
              🗺️ Google Maps
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-export-kml" ${pinnedCount === 0 ? "disabled" : ""} title="Export pinned spots as a .kml file for Google My Maps">
              ⬇️ KML
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-recheck-pins" title="Re-locate auto-placed pins using OpenStreetMap geocoding">
              🔄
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
            <span id="pinned-count-label">📌 ${pinnedCount}/${filtered.length} pinned</span>
            ${unpinned.length ? `<span id="geocode-progress" class="muted">• Finding ${unpinned.length} pin${unpinned.length === 1 ? "" : "s"}…</span>` : ""}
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
                      ${!hasCoords ? `<span class="small muted" data-unpinned-badge="${esc(loc.key)}">No map pin yet</span>` : ""}
                    </div>
                    <h4 class="stop-title">${esc(loc.title)}</h4>
                    ${loc.city ? `<p class="small muted">${esc(loc.city)}</p>` : ""}
                    ${loc.notes ? `<p class="stop-notes" style="margin-top:3px;">${esc(loc.notes)}</p>` : ""}
                    <div class="stop-links-row">
                      <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Directions</a>
                      ${hasCoords ? `<button type="button" class="link-chip link-chip-btn" data-focus-pin="${esc(loc.key)}">🗺️ Show Pin</button>` : ""}
                      <button type="button" class="link-chip link-chip-btn" data-fix-pin="${esc(loc.key)}">${hasCoords ? "📌 Fix Pin" : "📌 Set Pin"}</button>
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

  const handleOpenFixPin = (loc) => {
    openFixPinModal(loc, trip, modalApi, allLocations, () => {
      if (state.ui.activeTab === "map") {
        renderLocationsView(container, state, trip, modalApi);
      }
    });
  };

  // Initialize Leaflet map if library is available
  const mapEl = container.querySelector("#locations-leaflet-map");
  if (mapEl && window.L) {
    const L = window.L;
    leafletMap = L.map(mapEl, {
      zoomControl: true,
      scrollWheelZoom: false
    }).setView([35.6762, 139.6503], 4);

    L.tileLayer(TILE_LAYER_URL, TILE_LAYER_OPTS).addTo(leafletMap);

    markerLayer = L.layerGroup().addTo(leafletMap);
    refLayer = L.layerGroup().addTo(leafletMap);

    renderMapMarkers(filtered, trip, modalApi, { fitBounds: true, onFixPin: handleOpenFixPin });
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

  container.querySelector("#btn-ai-locate-pins")?.addEventListener("click", async () => {
    if (!getGeminiKey()) {
      toast("Add your Gemini API key in Settings first", true);
      modalApi.openSettingsModal?.();
      return;
    }
    const targets = allLocations.filter(loc => !loc.coordsManual);
    if (!targets.length) {
      toast("All pins are already manually placed");
      return;
    }
    aiLocatingPins = true;
    renderLocationsView(container, state, trip, modalApi);
    try {
      const res = await geocodeLocationsWithAI(targets, {
        tripTitle: trip.title,
        destination: trip.destination
      });
      if (!res.ok) {
        toast(`AI error: ${res.error}`, true);
        return;
      }
      const entries = Object.entries(res.coordsByKey || {});
      let updated = 0;
      for (const [key, coords] of entries) {
        const loc = targets.find(t => t.key === key);
        if (!loc || !coords) continue;
        saveLocationCoords(loc.kind, loc.id, coords.lat, coords.lng, {
          dayId: loc.dayId,
          silent: true,
          manual: false
        });
        sessionFailedKeys.delete(loc.key);
        updated++;
      }
      if (updated > 0) {
        toast(`Updated ${updated} map pin${updated === 1 ? "" : "s"} with Gemini AI`);
      } else {
        toast("Gemini couldn't find confident coordinates for those places", true);
      }
    } catch (err) {
      toast(`AI error: ${err?.message || "Connection failed"}`, true);
    } finally {
      aiLocatingPins = false;
      if (state.ui.activeTab === "map") {
        renderLocationsView(container, state, trip, modalApi);
      }
    }
  });

  container.querySelector("#btn-open-gmaps-all")?.addEventListener("click", () => {
    if (!filtered.length) return;
    const maxStops = 10;
    const startCoords = refPoint && Number.isFinite(refPoint.lat) && Number.isFinite(refPoint.lng)
      ? { lat: refPoint.lat, lng: refPoint.lng }
      : null;
    const stopsForUrl = startCoords
      ? filtered.filter(l => l.key !== refPoint?.key)
      : filtered;
    const url = buildGoogleMapsMultiStopUrl(stopsForUrl, { startCoords, maxStops });
    window.open(url, "_blank", "noopener,noreferrer");
    const limitNote = stopsForUrl.length > (startCoords ? maxStops - 1 : maxStops);
    if (limitNote) {
      toast("Opened first 10 stops in Google Maps — filter by Day or export KML for all pins");
    }
  });

  container.querySelector("#btn-export-kml")?.addEventListener("click", () => {
    const pinned = filtered.filter(l => l.lat != null && l.lng != null);
    if (!pinned.length) {
      toast("No pinned locations to export yet", true);
      return;
    }
    const kml = buildTripKml(trip, pinned);
    const blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = String(trip.title || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip";
    a.href = url;
    a.download = `${slug}-map.kml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Exported ${pinned.length} pins — import at mymaps.google.com`);
  });

  container.querySelector("#btn-recheck-pins")?.addEventListener("click", () => {
    clearGeoCaches();
    resetAutoGeocodedCoords();
    toast("Re-checking map pins…");
    // resetAutoGeocodedCoords calls commit() which triggers re-render automatically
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

  container.querySelectorAll("[data-fix-pin]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.fixPin;
      const target = allLocations.find(l => l.key === key);
      if (target) handleOpenFixPin(target);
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

  // Background geocode any unpinned locations with city/trip region bias & live marker updates
  if (unpinned.length > 0 && navigator.onLine !== false) {
    const runId = ++geocodeRunId;
    (async () => {
      // Resolve trip-level region anchor once
      const regionHint = getTripRegionHint(trip);
      const tripAnchor = regionHint ? await resolveAnchorCoords(regionHint) : null;
      if (runId !== geocodeRunId) return;

      // Resolve unique city anchors for the unpinned items
      const cityAnchors = new Map();
      const uniqueCities = [...new Set(unpinned.map(l => l.city).filter(Boolean))];
      for (const c of uniqueCities) {
        if (runId !== geocodeRunId) return;
        const query = regionHint && !c.toLowerCase().includes(regionHint.toLowerCase())
          ? `${c}, ${regionHint}`
          : c;
        const anchor = await resolveAnchorCoords(query, tripAnchor);
        if (anchor) cityAnchors.set(c.toLowerCase(), anchor);
      }

      const filteredKeySet = new Set(filtered.map(l => l.key));
      let livePinnedCount = pinnedCount;
      let updatedAny = false;

      for (let i = 0; i < unpinned.length; i++) {
        if (runId !== geocodeRunId) return;
        const loc = unpinned[i];
        const cityAnchor = loc.city ? cityAnchors.get(loc.city.toLowerCase()) || null : null;
        const coords = await geocodeLocationSmart(loc, trip, { cityAnchor, tripAnchor });
        if (runId !== geocodeRunId) return;

        if (coords) {
          saveLocationCoords(loc.kind, loc.id, coords.lat, coords.lng, { dayId: loc.dayId, silent: true, manual: false });
          loc.lat = coords.lat;
          loc.lng = coords.lng;
          updatedAny = true;

          // Update map progressively if this item is in the current filtered set
          if (filteredKeySet.has(loc.key)) {
            livePinnedCount++;
            addSingleMarker(loc, trip, modalApi, handleOpenFixPin);
            const countEl = container.querySelector("#pinned-count-label");
            if (countEl) countEl.textContent = `📌 ${livePinnedCount}/${filtered.length} pinned`;
            const badgeEl = container.querySelector(`[data-unpinned-badge="${CSS.escape(loc.key)}"]`);
            if (badgeEl) badgeEl.remove();
            fitMapToMarkers();
          }
        } else {
          sessionFailedKeys.add(loc.key);
        }

        const prog = container.querySelector("#geocode-progress");
        const remaining = unpinned.length - i - 1;
        if (prog && remaining > 0) {
          prog.textContent = `• Finding ${remaining} pin${remaining === 1 ? "" : "s"}…`;
        }

        // Gentle pacing to respect public geocoder rate limits
        if (i < unpinned.length - 1) {
          await new Promise(r => setTimeout(r, 450));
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
