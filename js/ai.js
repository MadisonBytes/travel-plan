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
 * Given partial inputs for an itinerary stop, uses Gemini to fill in missing details.
 */
export async function autofillStopWithAI(partialStop = {}, context = {}) {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return { ok: false, missingKey: true, error: "Add your Gemini API key in Settings first." };
  }

  const prompt = [
    "You are a knowledgeable travel planner assistant.",
    "Given partial inputs for a travel itinerary stop and trip context, fill in the missing details accurately and concisely.",
    "Rules:",
    "1. Preserve the user's intent. If they already provided a specific title, time, cost, or link, keep or refine it gently.",
    `2. Pick the best category from: ${VALID_STOP_CATEGORIES.join(", ")}.`,
    "3. Suggest a realistic `time` (e.g. '10:30 AM') that fits nicely with other stops on the day, and a concise `duration` (e.g. '1.5 hrs', '45 min').",
    `4. Estimate a realistic \`cost\` as a non-negative number in ${context.currency || "USD"} (0 if free).`,
    "5. Set `mapLink` to the user's URL if they gave one, otherwise a clean place name + city/address string suitable for Google Maps search.",
    "6. Only set `website` to a real official https:// URL if you are confident it exists; otherwise return \"\".",
    "7. Write helpful, concise `notes` (1-2 short sentences: practical tip, booking advice, or what to try/see).",
    "8. Return ONLY valid JSON with keys: { \"title\": string, \"category\": string, \"time\": string, \"duration\": string, \"cost\": number, \"mapLink\": string, \"website\": string, \"notes\": string }.",
    "",
    "Trip & Day Context:",
    JSON.stringify({
      tripTitle: context.tripTitle || "",
      destination: context.destination || "",
      dayLabel: context.dayLabel || "",
      dayTitle: context.dayTitle || "",
      dayCity: context.dayCity || "",
      dayDate: context.dayDate || "",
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
  const filled = {
    title: String(raw.title || "").trim(),
    category: VALID_STOP_CATEGORIES.includes(raw.category) ? raw.category : "",
    time: String(raw.time || "").trim(),
    duration: String(raw.duration || "").trim(),
    cost: Number.isFinite(costNum) && costNum >= 0 ? Math.round(costNum * 100) / 100 : 0,
    mapLink: String(raw.mapLink || "").trim(),
    website: sanitizeUrl(raw.website || ""),
    notes: String(raw.notes || "").trim()
  };

  return { ok: true, filled };
}
