export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") ? parsed.toString() : "";
  } catch (_) {
    return "";
  }
}

/**
 * If the user pasted an http(s) map URL, return it directly.
 * Otherwise treat it as an address/place name and build a Google Maps directions URL.
 */
export function buildMapUrl(input, cityName = "") {
  const raw = String(input || "").trim();
  if (!raw) return "";
  const direct = sanitizeUrl(raw);
  if (direct) return direct;
  const query = cityName ? `${raw}, ${cityName}` : raw;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

/**
 * Builds a Google Maps multi-stop URL showing up to `maxStops` locations together.
 * Uses place names + city when available (or lat,lng fallback) so Google Maps renders real place labels.
 */
export function buildGoogleMapsMultiStopUrl(locations = [], { startCoords = null, maxStops = 10 } = {}) {
  const waypoints = [];
  if (startCoords && Number.isFinite(startCoords.lat) && Number.isFinite(startCoords.lng)) {
    waypoints.push(`${startCoords.lat.toFixed(6)},${startCoords.lng.toFixed(6)}`);
  }

  for (const loc of locations) {
    if (waypoints.length >= maxStops) break;
    const fromLink = extractQueryFromMapLink(loc.mapLink);
    let label = "";
    if (fromLink) {
      label = loc.city && !fromLink.toLowerCase().includes(loc.city.toLowerCase())
        ? `${fromLink}, ${loc.city}`
        : fromLink;
    } else if (loc.title) {
      label = loc.city && !loc.title.toLowerCase().includes(loc.city.toLowerCase())
        ? `${loc.title}, ${loc.city}`
        : loc.title;
    } else if (loc.lat != null && loc.lng != null) {
      label = `${Number(loc.lat).toFixed(6)},${Number(loc.lng).toFixed(6)}`;
    }
    if (!label) continue;
    // Avoid slash breaking the /maps/dir/ path segments
    const safeSegment = label.replace(/\//g, " ").replace(/\s+/g, " ").trim();
    if (safeSegment && !waypoints.includes(safeSegment)) {
      waypoints.push(safeSegment);
    }
  }

  if (!waypoints.length) return "https://www.google.com/maps";
  if (waypoints.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(waypoints[0])}`;
  }
  return `https://www.google.com/maps/dir/${waypoints.map(w => encodeURIComponent(w)).join("/")}`;
}

/**
 * Generates a Google My Maps-compatible KML document containing all pinned trip locations
 * grouped into Hotels, Timed Stops, and Suggested Ideas.
 */
export function buildTripKml(trip, locations = []) {
  const xmlEsc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

  const pinned = locations.filter(l => l.lat != null && l.lng != null);
  const groups = [
    { name: "Hotels", style: "#pin-hotel", items: pinned.filter(l => l.type === "hotel") },
    { name: "Timed Stops", style: "#pin-timed", items: pinned.filter(l => l.type === "timed") },
    { name: "Suggested Ideas", style: "#pin-idea", items: pinned.filter(l => l.type === "idea") }
  ].filter(g => g.items.length > 0);

  const foldersXml = groups.map(g => `
    <Folder>
      <name>${xmlEsc(g.name)}</name>
      ${g.items.map(loc => {
        const descParts = [
          loc.subtitle || loc.dayLabel,
          loc.city ? `City: ${loc.city}` : "",
          loc.notes || "",
          loc.website ? `Website: ${loc.website}` : ""
        ].filter(Boolean);
        return `
      <Placemark>
        <name>${xmlEsc(loc.title)}</name>
        <description>${xmlEsc(descParts.join("\n"))}</description>
        <styleUrl>${g.style}</styleUrl>
        <Point>
          <coordinates>${Number(loc.lng).toFixed(6)},${Number(loc.lat).toFixed(6)},0</coordinates>
        </Point>
      </Placemark>`;
      }).join("")}
    </Folder>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${xmlEsc(trip?.title || "Trip Map")}</name>
    <Style id="pin-hotel">
      <IconStyle>
        <color>ff993366</color>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/purple-stars.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="pin-timed">
      <IconStyle>
        <color>ff3344dd</color>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/red-circle.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="pin-idea">
      <IconStyle>
        <color>ff00aaff</color>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/ylw-circle.png</href></Icon>
      </IconStyle>
    </Style>${foldersXml}
  </Document>
</kml>`;
}

/**
 * Parse a human-friendly time string (e.g. "9:00 AM", "14:30", "2 PM", "12:15pm")
 * into minutes since midnight (0..1439). Returns null if unparseable or empty.
 */
export function parseTimeToMinutes(timeStr) {
  const raw = String(timeStr || "").trim();
  if (!raw) return null;

  // Match 12-hour format: 9:30 AM, 9am, 12:00 p.m., 2:15pm (take first time if range like "10:00 AM - 11:30 AM")
  const m12 = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (m12) {
    let h = Number(m12[1]);
    const min = m12[2] ? Number(m12[2]) : 0;
    const period = m12[3].toLowerCase().replace(/\./g, "");
    if (h >= 1 && h <= 12 && min >= 0 && min <= 59) {
      if (period === "am") {
        if (h === 12) h = 0;
      } else {
        if (h !== 12) h += 12;
      }
      return h * 60 + min;
    }
  }

  // Match 24-hour format: 14:30, 09:00
  const m24 = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m24) {
    return Number(m24[1]) * 60 + Number(m24[2]);
  }

  return null;
}

/**
 * Extract { lat, lng } from common Google Maps URLs or coordinate strings.
 * Returns null if no coordinates are present.
 */
export function extractCoordsFromMapLink(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;

  const isValid = (lat, lng) =>
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
    !(lat === 0 && lng === 0);

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch (_) {
    // keep raw
  }

  // Google Maps data params: !3dLAT!4dLNG (most accurate pin location — take the last match if multiple)
  const bangMatches = [...decoded.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)];
  if (bangMatches.length > 0) {
    const last = bangMatches[bangMatches.length - 1];
    const lat = Number(last[1]);
    const lng = Number(last[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // Query param ?q=LAT,LNG or ?query=LAT,LNG or ?ll=LAT,LNG or ?center=LAT,LNG or ?destination=LAT,LNG
  const paramMatch = decoded.match(/[?&](?:q|query|ll|sll|center|destination)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:[&#]|$)/i);
  if (paramMatch) {
    const lat = Number(paramMatch[1]);
    const lng = Number(paramMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // Google Maps viewport: /@LAT,LNG,17z
  const atMatch = decoded.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  // Plain "lat, lng"
  const plainMatch = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (plainMatch) {
    const lat = Number(plainMatch[1]);
    const lng = Number(plainMatch[2]);
    if (isValid(lat, lng)) return { lat, lng };
  }

  return null;
}

/**
 * Extract a clean human-readable place/address query from a mapLink (URL or plain text).
 * Returns "" for short links or raw coordinate strings.
 */
export function extractQueryFromMapLink(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";

  const isCoordPair = (s) => /^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(s);

  // Plain text (not a URL)
  if (!/^https?:\/\//i.test(raw)) {
    return isCoordPair(raw) ? "" : raw;
  }

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const path = url.pathname;

    if (host.includes("google.") && (path.startsWith("/maps") || host.startsWith("maps."))) {
      const decodeClean = (s) => {
        try {
          return decodeURIComponent(s.replace(/\+/g, " ")).replace(/\s+/g, " ").trim();
        } catch (_) {
          return s.replace(/\+/g, " ").trim();
        }
      };

      // /maps/place/<Place+Name>/...
      const placeMatch = path.match(/\/maps\/place\/([^/]+)/i);
      if (placeMatch && placeMatch[1]) {
        const place = decodeClean(placeMatch[1]);
        if (place && !isCoordPair(place)) return place;
      }

      // /maps/search/<Query>/...
      const searchMatch = path.match(/\/maps\/search\/([^/]+)/i);
      if (searchMatch && searchMatch[1]) {
        const q = decodeClean(searchMatch[1]);
        if (q && !isCoordPair(q)) return q;
      }

      // ?query=..., ?q=..., ?destination=...
      const param = url.searchParams.get("query") || url.searchParams.get("q") || url.searchParams.get("destination");
      if (param) {
        const clean = decodeClean(param);
        if (clean && !isCoordPair(clean)) return clean;
      }
    }
  } catch (_) {
    // ignore malformed URL
  }

  return "";
}

/**
 * Haversine distance in kilometers between two { lat, lng } coordinates.
 */
export function haversineKm(a, b) {
  if (!a || !b) return Infinity;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(km, unit = "mi") {
  if (!Number.isFinite(km)) return "";
  if (unit === "km") {
    if (km < 1) return `${Math.round(km * 1000)} m`;
    if (km < 10) return `${km.toFixed(1)} km`;
    return `${Math.round(km)} km`;
  }
  const miles = km * 0.621371;
  if (miles < 0.1) return `${Math.round(miles * 5280)} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function toast(msg, isError = false) {
  const box = document.getElementById("toast-box");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  document.body.classList.add("modal-open");
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
  const anyOpen = Array.from(document.querySelectorAll(".modal-backdrop"))
    .some(m => !m.classList.contains("hidden"));
  if (!anyOpen) document.body.classList.remove("modal-open");
}

export function formatShortDate(iso) {
  if (!iso) return "";
  const parts = String(iso).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateRange(start, end) {
  if (!start && !end) return "Dates TBD";
  if (start && !end) return formatShortDate(start);
  if (!start && end) return formatShortDate(end);
  const s = formatShortDate(start);
  const e = formatShortDate(end);
  return s === e ? s : `${s} – ${e}`;
}

export function formatMoney(amount, currency = "USD") {
  const val = Number(amount) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: val % 1 === 0 ? 0 : 2
    }).format(val);
  } catch (_) {
    return `$${val.toFixed(0)}`;
  }
}

/**
 * Compress a user-selected image file to a lightweight JPEG data URL
 * so it stays fast and well within Firestore's 1MB document limit.
 */
export function compressImageFile(file, maxWidth = 960, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
