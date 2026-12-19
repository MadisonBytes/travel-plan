/* =====================================================================
   SMART "ADD FROM GOOGLE" HELPER (STEP 5)
   Reusable across Itinerary stops, Hotels, and Places/Restaurants.
   ===================================================================== */
import { esc, toast } from "./utils.js";

function looksLikeImageUrl(urlStr) {
  if (!/^https?:\/\//i.test(urlStr)) return false;
  if (/\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(urlStr)) return true;
  if (/lh[3-6]\.googleusercontent\.com|images\.unsplash\.com|images\.pexels\.com/i.test(urlStr)) {
    return true;
  }
  return false;
}

function cleanDecodedPlace(raw) {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "))
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return raw.replace(/\+/g, " ").trim();
  }
}

export function buildGoogleMapsSearchUrl(query, contextHint = "") {
  const q = [String(query || "").trim(), String(contextHint || "").trim()]
    .filter(Boolean)
    .join(" ");
  if (!q) return "https://www.google.com/maps";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function buildGoogleImagesSearchUrl(query, contextHint = "") {
  const q = [String(query || "").trim(), String(contextHint || "").trim()]
    .filter(Boolean)
    .join(" ");
  if (!q) return "https://images.google.com";
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`;
}

export function buildGoogleWebSearchUrl(query, contextHint = "") {
  const q = [String(query || "").trim(), String(contextHint || "").trim()]
    .filter(Boolean)
    .join(" ");
  if (!q) return "https://www.google.com";
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/**
 * Parses a pasted Google Maps URL, Google Search URL, image URL, website URL,
 * or plain place name into structured fields.
 */
export function parseGoogleInput(raw, contextHint = "") {
  const input = String(raw || "").trim();
  if (!input) return { kind: "empty", title: "", mapLink: "", website: "", imageUrl: "" };

  // Plain text (not a URL)
  if (!/^https?:\/\//i.test(input)) {
    return {
      kind: "text",
      title: input,
      mapLink: buildGoogleMapsSearchUrl(input, contextHint),
      website: "",
      imageUrl: ""
    };
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    return {
      kind: "text",
      title: input,
      mapLink: buildGoogleMapsSearchUrl(input, contextHint),
      website: "",
      imageUrl: ""
    };
  }

  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  // 1. Short Google Maps share links (maps.app.goo.gl / goo.gl/maps)
  if (host === "maps.app.goo.gl" || (host === "goo.gl" && path.startsWith("/maps"))) {
    return {
      kind: "maps-short",
      title: "",
      mapLink: input,
      website: "",
      imageUrl: ""
    };
  }

  // 2. Full Google Maps links
  if (host.includes("google.") && (path.startsWith("/maps") || host.startsWith("maps."))) {
    let title = "";

    // /maps/place/<Place+Name>/...
    const placeMatch = path.match(/\/maps\/place\/([^/]+)/i);
    if (placeMatch && placeMatch[1]) {
      title = cleanDecodedPlace(placeMatch[1]);
    } else {
      // ?q=... or ?query=...
      const q = url.searchParams.get("query") || url.searchParams.get("q");
      if (q && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(q.trim())) {
        title = cleanDecodedPlace(q);
      }
    }

    return {
      kind: "maps-place",
      title,
      mapLink: input,
      website: "",
      imageUrl: ""
    };
  }

  // 3. Google Search URL (google.com/search?q=...)
  if (host.includes("google.") && path === "/search") {
    const q = url.searchParams.get("q");
    const title = q ? cleanDecodedPlace(q) : "";
    return {
      kind: "google-search",
      title,
      mapLink: title ? buildGoogleMapsSearchUrl(title, contextHint) : "",
      website: "",
      imageUrl: ""
    };
  }

  // 4. Direct image URL
  if (looksLikeImageUrl(input)) {
    return {
      kind: "image",
      title: "",
      mapLink: "",
      website: "",
      imageUrl: input
    };
  }

  // 5. Any other website URL
  return {
    kind: "website",
    title: "",
    mapLink: "",
    website: input,
    imageUrl: ""
  };
}

/**
 * Renders the compact "Quick Add from Google" helper box inside any modal.
 */
export function renderGoogleQuickFillHtml({
  idPrefix = "gqf",
  placeholder = "Paste Google Maps link, Google search, or place name…"
} = {}) {
  return `
    <div class="gqf-box">
      <div class="gqf-header">
        <span class="gqf-badge">⚡ Quick Add from Google</span>
        <span class="small muted">Paste a link or search below</span>
      </div>
      <div class="row">
        <input
          id="${esc(idPrefix)}-input"
          type="text"
          class="control"
          placeholder="${esc(placeholder)}"
          autocomplete="off"
        />
        <button type="button" class="btn btn-soft btn-sm" id="${esc(idPrefix)}-apply" style="white-space:nowrap;">
          Auto-Fill
        </button>
      </div>
      <div class="gqf-actions">
        <button type="button" class="gqf-chip" id="${esc(idPrefix)}-btn-maps">📍 Find on Maps</button>
        <button type="button" class="gqf-chip" id="${esc(idPrefix)}-btn-images">🖼️ Find Photo</button>
        <button type="button" class="gqf-chip" id="${esc(idPrefix)}-btn-web">🔍 Google</button>
      </div>
    </div>
  `;
}

/**
 * Wires up the Quick Add box + live photo preview inside a modal sheet.
 */
export function wireGoogleQuickFill(sheet, {
  idPrefix = "gqf",
  titleInput,
  mapInput,
  webInput = null,
  imgInput = null,
  imgPreviewEl = null,
  onImageChange = null,
  getContextHint = () => ""
}) {
  const quickInput = sheet.querySelector(`#${idPrefix}-input`);
  const applyBtn = sheet.querySelector(`#${idPrefix}-apply`);
  const btnMaps = sheet.querySelector(`#${idPrefix}-btn-maps`);
  const btnImages = sheet.querySelector(`#${idPrefix}-btn-images`);
  const btnWeb = sheet.querySelector(`#${idPrefix}-btn-web`);

  function updatePreview(src) {
    if (!imgPreviewEl) return;
    const clean = String(src || "").trim();
    if (clean) {
      imgPreviewEl.innerHTML = `<img src="${esc(clean)}" alt="Preview" onerror="this.parentElement.classList.add('hidden')" />`;
      imgPreviewEl.classList.remove("hidden");
    } else {
      imgPreviewEl.innerHTML = "";
      imgPreviewEl.classList.add("hidden");
    }
  }

  if (imgInput && imgPreviewEl) {
    updatePreview(imgInput.value);
    imgInput.addEventListener("input", () => updatePreview(imgInput.value));
  }

  function applyQuickValue(rawVal) {
    const parsed = parseGoogleInput(rawVal, getContextHint());
    if (parsed.kind === "empty") {
      toast("Paste a Google link or place name first", true);
      return;
    }

    if (parsed.title && titleInput && !titleInput.value.trim()) {
      titleInput.value = parsed.title;
    } else if (parsed.title && titleInput && parsed.kind === "maps-place") {
      titleInput.value = parsed.title;
    }

    if (parsed.mapLink && mapInput) {
      mapInput.value = parsed.mapLink;
    }

    if (parsed.website && webInput) {
      webInput.value = parsed.website;
    }

    if (parsed.imageUrl && imgInput) {
      imgInput.value = parsed.imageUrl;
      if (onImageChange) onImageChange(parsed.imageUrl);
      updatePreview(parsed.imageUrl);
    }

    if (parsed.kind === "maps-short") {
      toast("Google Maps link saved — enter the place name below");
      titleInput?.focus();
    } else if (parsed.kind === "image") {
      toast("Photo URL filled");
    } else if (parsed.kind === "website") {
      toast("Website link filled");
    } else if (parsed.title) {
      toast(`Filled "${parsed.title}" + Google Maps link`);
    } else {
      toast("Google Maps link filled");
    }
  }

  applyBtn?.addEventListener("click", () => {
    applyQuickValue(quickInput?.value || "");
  });

  quickInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyQuickValue(quickInput.value);
    }
  });

  quickInput?.addEventListener("paste", () => {
    setTimeout(() => {
      const val = quickInput.value.trim();
      if (/^https?:\/\//i.test(val)) {
        applyQuickValue(val);
      }
    }, 30);
  });

  // Also smart-extract title if user pastes a Maps URL straight into the Map input
  mapInput?.addEventListener("paste", () => {
    setTimeout(() => {
      const val = mapInput.value.trim();
      if (!val || (titleInput && titleInput.value.trim())) return;
      const parsed = parseGoogleInput(val, getContextHint());
      if (parsed.title && titleInput) {
        titleInput.value = parsed.title;
        toast(`Auto-filled name: ${parsed.title}`);
      }
    }, 30);
  });

  function currentQuery() {
    const title = titleInput?.value.trim();
    const quick = quickInput?.value.trim();
    if (title) return title;
    if (quick && !/^https?:\/\//i.test(quick)) return quick;
    return "";
  }

  btnMaps?.addEventListener("click", () => {
    window.open(buildGoogleMapsSearchUrl(currentQuery(), getContextHint()), "_blank", "noopener,noreferrer");
  });

  btnImages?.addEventListener("click", () => {
    window.open(buildGoogleImagesSearchUrl(currentQuery(), getContextHint()), "_blank", "noopener,noreferrer");
  });

  btnWeb?.addEventListener("click", () => {
    window.open(buildGoogleWebSearchUrl(currentQuery(), getContextHint()), "_blank", "noopener,noreferrer");
  });

  return { updatePreview };
}
