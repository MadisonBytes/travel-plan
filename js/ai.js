import { GEMINI_KEY_STORAGE } from "./config.js";
import { sanitizeUrl } from "./utils.js";

const VALID_STOP_CATEGORIES = [
  "sightseeing",
  "food",
  "activity",
  "transit",
  "flight",
  "shopping",
  "hotel"
];

const VALID_TODO_CATEGORIES = [
  "tickets",
  "packing",
  "documents",
  "before",
  "general"
];

export function getGeminiKey() {
  try {
    return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim();
  } catch (_) {
    return "";
  }
}

export function setGeminiKey(key) {
  try {
    const clean = String(key || "").trim();
    if (clean) {
      localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    }
  } catch (_) {
    // ignore storage errors
  }
}

export function extractJsonPayload(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return null;
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch (_) {
    const firstBrace = stripped.indexOf("{");
    const lastBrace = stripped.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(stripped.slice(firstBrace, lastBrace + 1));
      } catch (_) {
        return null;
      }
    }
    return null;
  }
}

/* =====================================================================
   PLACE PHOTO LOOKUP (WIKIPEDIA KNOWLEDGE GRAPH + WIKIMEDIA COMMONS)
   ===================================================================== */
function isGoodPhotoUrl(url, mime = "") {
  const clean = sanitizeUrl(url);
  if (!clean) return false;
  if (mime && !/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) return false;
  if (/\.(svg|pdf|tif|tiff|ogg|ogv|webm)(\?|#|$)/i.test(clean)) return false;
  if (/flag_of|locator_map|map_of|coat_of_arms|logo|icon|symbol|emblem/i.test(clean)) return false;
  return true;
}

function verifyImageLoads(url, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!url || typeof Image === "undefined") {
      resolve(false);
      return;
    }
    const img = new Image();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(img.naturalWidth >= 80 && img.naturalHeight >= 80);
    img.onerror = () => finish(false);
    img.referrerPolicy = "no-referrer";
    img.src = url;
  });
}

async function fetchWikipediaSummaryPhoto(pageTitle) {
  const title = String(pageTitle || "").trim();
  if (!title) return "";
  try {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, "_"))}`
    );
    if (!res.ok) return "";
    const data = await res.json();
    const src = data?.thumbnail?.source || data?.originalimage?.source || "";
    return isGoodPhotoUrl(src) ? src : "";
  } catch (_) {
    return "";
  }
}

async function searchWikipediaPhoto(query) {
  const q = String(query || "").trim();
  if (!q) return "";
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=800&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {})
      .sort((a, b) => (a.index || 99) - (b.index || 99));
    for (const p of pages) {
      const src = p?.thumbnail?.source || "";
      if (isGoodPhotoUrl(src)) return src;
    }
    return "";
  } catch (_) {
    return "";
  }
}

async function searchCommonsPhoto(query) {
  const q = String(query || "").trim();
  if (!q) return "";
  try {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=800&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {})
      .sort((a, b) => (a.index || 99) - (b.index || 99));
    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      const src = info?.thumburl || info?.url || "";
      if (isGoodPhotoUrl(src, info?.mime || "")) return src;
    }
    return "";
  } catch (_) {
    return "";
  }
}

export async function findPlacePhotoUrl({ candidateUrl = "", wikipediaTitle = "", imageSearchQuery = "", title = "", city = "" } = {}) {
  // 1. If Gemini returned a direct image URL, verify it actually loads
  if (candidateUrl && isGoodPhotoUrl(candidateUrl)) {
    const ok = await verifyImageLoads(candidateUrl);
    if (ok) return candidateUrl;
  }

  // 2. Exact Wikipedia page thumbnail (same photo source Google Knowledge Panel uses)
  if (wikipediaTitle) {
    const wikiExact = await fetchWikipediaSummaryPhoto(wikipediaTitle);
    if (wikiExact) return wikiExact;
  }

  // 3. Wikipedia search with place + city
  const primaryQuery = imageSearchQuery || [title, city].filter(Boolean).join(" ");
  if (primaryQuery) {
    const wikiSearch = await searchWikipediaPhoto(primaryQuery);
    if (wikiSearch) return wikiSearch;
  }

  // 4. Wikimedia Commons photo search (works for neighborhoods, food dishes, streets, hotels)
  if (primaryQuery) {
    const commons = await searchCommonsPhoto(primaryQuery);
    if (commons) return commons;
  }

  // 5. Fallback: try just the title without city
  if (title && title !== primaryQuery) {
    const wikiTitleOnly = await searchWikipediaPhoto(title);
    if (wikiTitleOnly) return wikiTitleOnly;
  }

  return "";
}

/* =====================================================================
   GEMINI API CALL
   ===================================================================== */
async function requestGeminiModel(model, apiKey, prompt) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    }
  );
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    return {
      ok: false,
      status: res.status,
      error: errData?.error?.message || `HTTP ${res.status}`
    };
  }
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = extractJsonPayload(rawText);
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, status: 200, error: "Could not parse AI response." };
  }
  return { ok: true, status: 200, data: parsed };
}

/**
 * Given partial inputs for an itinerary stop, uses Gemini to fill in missing details
 * and resolves a real photo URL for the place when no image is set yet.
 */
export async function autofillStopWithAI(partialStop = {}, context = {}) {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return { ok: false, missingKey: true, error: "Add your Gemini API key in Settings first." };
  }

  let dayOfWeek = "";
  if (context.dayDate) {
    const parts = String(context.dayDate).split("-").map(Number);
    if (parts.length === 3 && !parts.some(Number.isNaN)) {
      const dt = new Date(parts[0], parts[1] - 1, parts[2]);
      if (!Number.isNaN(dt.getTime())) {
        dayOfWeek = dt.toLocaleDateString("en-US", { weekday: "long" });
      }
    }
  }

  const prompt = [
    "You are a knowledgeable travel planner assistant.",
    "Given partial inputs for a travel itinerary stop and trip context, fill in the missing details accurately and concisely.",
    "Rules:",
    "1. Preserve the user's intent. If they already provided a specific title, time, cost, hours, or link, keep or refine it gently.",
    `2. Pick the best category from: ${VALID_STOP_CATEGORIES.join(", ")}.`,
    "3. Suggest a concise `duration` (e.g. '1.5 hrs', '45 min'). Do NOT suggest a specific `time` — leave it out so stops default to flexible suggested ideas.",
    "4. Set `hours` to the place's typical open/closed hours if applicable. Pay special attention to `dayOfWeek` / `dayDate` when hours are day-specific (e.g. 'Tue: 9:00 AM – 5:00 PM', '11:00 AM – 9:00 PM (Closed Mon)', or 'Closed on Mondays! (Tue–Sun 9 AM–5 PM)' if it is closed on that day). Return \"\" if it is always open (e.g. open public park/street) or hours do not apply.",
    `5. Estimate a realistic \`cost\` as a non-negative number in ${context.currency || "USD"} (0 if free).`,
    "6. Set `mapLink` to the user's URL if they gave one, otherwise a clean place name + city/address string suitable for Google Maps search.",
    "7. Only set `website` to a real official https:// URL if you are confident it exists; otherwise return \"\".",
    "8. Write helpful, concise `notes` (1-2 short sentences: practical tip, booking advice, or what to try/see).",
    "9. For finding a real photo of this place: set `wikipediaTitle` to the exact English Wikipedia article title if one exists for this landmark/place/dish (otherwise \"\"), and set `imageSearchQuery` to a clean 2-5 word search query for a photo of this place (e.g. 'Itsukushima Shrine Miyajima' or 'Hiroshima okonomiyaki').",
    `10. Check if this activity genuinely requires any pre-trip or advance TO-DO items (e.g. advance/timed-entry tickets, restaurant reservations, permits, ferry/train bookings, special packing gear, or anything the user explicitly mentioned as a TODO/reminder in their input or notes). Return \`todos\` as an array of 0 to 2 concise objects: { "title": string, "category": one of ${VALID_TODO_CATEGORIES.join("|")}, "priority": "high" | "normal", "notes": string }. Return [] if no special preparation is needed (e.g. casual walk-in spots or free parks).`,
    "11. If you know the approximate geographic coordinates of this place, also include numeric `lat` and `lng` (or null if uncertain).",
    "12. Return ONLY valid JSON with keys: { \"title\": string, \"category\": string, \"duration\": string, \"hours\": string, \"cost\": number, \"mapLink\": string, \"website\": string, \"notes\": string, \"lat\": number|null, \"lng\": number|null, \"wikipediaTitle\": string, \"imageSearchQuery\": string, \"todos\": array }.",
    "",
    "Trip & Day Context:",
    JSON.stringify({
      tripTitle: context.tripTitle || "",
      destination: context.destination || "",
      dayLabel: context.dayLabel || "",
      dayTitle: context.dayTitle || "",
      dayCity: context.dayCity || "",
      dayDate: context.dayDate || "",
      dayOfWeek,
      currency: context.currency || "USD",
      existingStops: context.existingStops || []
    }),
    "",
    "User's Current Form Inputs:",
    JSON.stringify(partialStop)
  ].join("\n");

  let result = await requestGeminiModel("gemini-3.5-flash-lite", apiKey, prompt);
  if (!result.ok && result.status === 404) {
    result = await requestGeminiModel("gemini-2.5-flash", apiKey, prompt);
  }
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  const raw = result.data;
  const costNum = Number(raw.cost);
  const resolvedTitle = String(raw.title || partialStop.title || "").trim();

  let resolvedImage = "";
  if (!partialStop.image) {
    resolvedImage = await findPlacePhotoUrl({
      candidateUrl: String(raw.imageUrl || "").trim(),
      wikipediaTitle: String(raw.wikipediaTitle || "").trim(),
      imageSearchQuery: String(raw.imageSearchQuery || "").trim(),
      title: resolvedTitle,
      city: context.dayCity || context.destination || ""
    });
  }

  const rawCategory = String(raw.category || "").trim().toLowerCase();
  const rawTodos = Array.isArray(raw.todos) ? raw.todos : [];
  const todos = rawTodos
    .slice(0, 3)
    .map(item => {
      if (typeof item === "string") {
        const title = item.trim();
        return title ? { title, category: "tickets", priority: "normal", notes: "" } : null;
      }
      if (!item || typeof item !== "object") return null;
      const title = String(item.title || "").trim();
      if (!title) return null;
      const cat = String(item.category || "").trim().toLowerCase();
      return {
        title,
        category: VALID_TODO_CATEGORIES.includes(cat) ? cat : "tickets",
        priority: item.priority === "high" ? "high" : "normal",
        notes: String(item.notes || "").trim()
      };
    })
    .filter(Boolean);

  const latNum = Number(raw.lat);
  const lngNum = Number(raw.lng);
  const hasCoords = raw.lat != null && raw.lng != null &&
    Number.isFinite(latNum) && Number.isFinite(lngNum) &&
    latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180 &&
    !(latNum === 0 && lngNum === 0);

  const filled = {
    title: resolvedTitle,
    category: VALID_STOP_CATEGORIES.includes(rawCategory) ? rawCategory : "",
    time: "",
    duration: String(raw.duration || "").trim(),
    hours: String(raw.hours || "").trim(),
    cost: Number.isFinite(costNum) && costNum >= 0 ? Math.round(costNum * 100) / 100 : 0,
    mapLink: String(raw.mapLink || "").trim(),
    website: sanitizeUrl(raw.website || ""),
    lat: hasCoords ? latNum : null,
    lng: hasCoords ? lngNum : null,
    image: resolvedImage,
    notes: String(raw.notes || "").trim(),
    todos
  };

  return { ok: true, filled };
}
