import {
  deleteSuggestion,
  promoteSuggestionToDay,
  saveSuggestion
} from "../store.js";
import {
  buildMapUrl,
  compressImageFile,
  esc,
  formatMoney,
  sanitizeUrl,
  toast
} from "../utils.js";
import { renderGoogleQuickFillHtml, wireGoogleQuickFill } from "../google-links.js";

const PLACE_CATEGORIES = [
  { id: "all", label: "All", icon: "✨" },
  { id: "food", label: "Restaurants", icon: "🍜" },
  { id: "sightseeing", label: "Sightseeing", icon: "🏛️" },
  { id: "activity", label: "Activities", icon: "🎢" },
  { id: "coffee", label: "Coffee & Bars", icon: "☕" },
  { id: "shopping", label: "Shopping", icon: "🛍️" }
];

let activeFilter = "all";

function getCatMeta(id) {
  return PLACE_CATEGORIES.find(c => c.id === id) || PLACE_CATEGORIES[1];
}

/* =====================================================================
   ADD / EDIT PLACE SUGGESTION MODAL
   ===================================================================== */
function openPlaceModal(trip, place = null, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const isEditing = Boolean(place);
  let imageUrl = place?.image || "";

  const sheet = showModal({
    title: isEditing ? "Edit Saved Place" : "Add Place / Restaurant",
    bodyHtml: `
      <form id="place-form" class="stack">
        ${renderGoogleQuickFillHtml({
          idPrefix: "place-gqf",
          placeholder: "Paste Google Maps link, Google search, or spot name…"
        })}

        <div class="field">
          <label for="place-title">Place / Restaurant Name *</label>
          <input id="place-title" class="control" required placeholder="e.g. Ichiran Ramen, Himeji Castle" value="${esc(place?.title || "")}" />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="place-cat">Category</label>
            <select id="place-cat" class="control">
              ${PLACE_CATEGORIES.filter(c => c.id !== "all").map(c => `
                <option value="${c.id}" ${(place?.category || "food") === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="place-city">City / Neighborhood</label>
            <input id="place-city" class="control" placeholder="e.g. Kyoto" value="${esc(place?.city || "")}" />
          </div>
        </div>

        <div class="field">
          <label for="place-cost">Est. Cost (${esc(trip.currency)}, optional)</label>
          <input id="place-cost" type="number" min="0" step="0.5" class="control" placeholder="0" value="${place?.cost ? esc(place.cost) : ""}" />
        </div>

        <div class="field">
          <label for="place-map">Google Maps Link or Place/Address</label>
          <input id="place-map" class="control" placeholder="Paste Google Maps URL or place name…" value="${esc(place?.mapLink || "")}" />
        </div>

        <div class="field">
          <label for="place-web">Website / Menu Link (optional)</label>
          <input id="place-web" class="control" placeholder="https://…" value="${esc(place?.website || "")}" />
        </div>

        <div class="field">
          <label>Photo</label>
          <div id="place-img-preview" class="img-preview-box ${imageUrl ? "" : "hidden"}"></div>
          <div class="row">
            <input id="place-img-url" class="control" placeholder="Paste image URL…" value="${esc(imageUrl)}" />
            <label class="btn btn-ghost btn-sm" style="white-space:nowrap; cursor:pointer;">
              Upload
              <input id="place-img-file" type="file" accept="image/*" class="hidden" />
            </label>
          </div>
        </div>

        <div class="field">
          <label for="place-notes">Notes / What to Order</label>
          <textarea id="place-notes" class="control" placeholder="Must-try dish, hours, reservation tips…">${esc(place?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="place-cancel">Cancel</button>
      <button type="submit" form="place-form" class="btn btn-primary">${isEditing ? "Save Place" : "Save to Bucket"}</button>
    `
  });

  const imgInput = sheet.querySelector("#place-img-url");
  imgInput.addEventListener("input", () => { imageUrl = imgInput.value.trim(); });

  const gqf = wireGoogleQuickFill(sheet, {
    idPrefix: "place-gqf",
    titleInput: sheet.querySelector("#place-title"),
    mapInput: sheet.querySelector("#place-map"),
    webInput: sheet.querySelector("#place-web"),
    imgInput,
    imgPreviewEl: sheet.querySelector("#place-img-preview"),
    onImageChange: (url) => { imageUrl = url; },
    getContextHint: () => sheet.querySelector("#place-city").value.trim() || trip.destination || ""
  });

  sheet.querySelector("#place-img-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      imageUrl = await compressImageFile(file, 640, 0.72);
      imgInput.value = imageUrl;
      gqf.updatePreview(imageUrl);
      toast("Photo ready");
    } catch (err) {
      toast(err.message, true);
    }
  });

  sheet.querySelector("#place-cancel").addEventListener("click", closeActiveModal);

  sheet.querySelector("#place-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = sheet.querySelector("#place-title").value.trim();
    if (!title) {
      toast("Please enter a place name", true);
      return;
    }
    saveSuggestion({
      id: place?.id,
      title,
      category: sheet.querySelector("#place-cat").value,
      city: sheet.querySelector("#place-city").value.trim(),
      cost: Number(sheet.querySelector("#place-cost").value) || 0,
      mapLink: sheet.querySelector("#place-map").value.trim() || title,
      website: sheet.querySelector("#place-web").value.trim(),
      image: imageUrl,
      notes: sheet.querySelector("#place-notes").value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Place updated" : "Saved to Places");
  });
}

/* =====================================================================
   ADD-TO-DAY PICKER MODAL
   ===================================================================== */
function openAddToDayModal(trip, place, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  if (trip.days.length === 1) {
    promoteSuggestionToDay(place.id, trip.days[0].id);
    toast(`Added "${place.title}" to ${trip.days[0].label}`);
    return;
  }

  const sheet = showModal({
    title: `Add "${place.title}" to Day`,
    bodyHtml: `
      <div class="stack">
        <p class="small muted">Choose which day to add this spot to:</p>
        ${trip.days.map(d => `
          <button type="button" class="btn btn-ghost" style="justify-content:space-between; width:100%;" data-pick-day="${esc(d.id)}">
            <span><strong>${esc(d.label)}</strong>${d.title ? ` — ${esc(d.title)}` : ""}</span>
            <span class="small muted">${d.stops.length} stops</span>
          </button>
        `).join("")}
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-ghost" id="pick-day-cancel">Cancel</button>`
  });

  sheet.querySelector("#pick-day-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelectorAll("[data-pick-day]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetDay = trip.days.find(d => d.id === btn.dataset.pickDay);
      promoteSuggestionToDay(place.id, btn.dataset.pickDay);
      closeActiveModal();
      toast(`Added to ${targetDay?.label || "itinerary"}`);
    });
  });
}

/* =====================================================================
   MAIN PLACES & SUGGESTIONS VIEW
   ===================================================================== */
export function renderPlacesView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  const isEdit = state.ui.mode === "edit";
  const filtered = activeFilter === "all"
    ? trip.suggestions
    : trip.suggestions.filter(s => s.category === activeFilter);

  container.innerHTML = `
    <div class="stack">
      <div class="row-between">
        <div>
          <h2 class="section-title">Places & Food</h2>
          <p class="small muted">Saved spots, restaurants & ideas. Tap any photo for Google Maps.</p>
        </div>
        ${isEdit ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-place">+ Add Place</button>` : ""}
      </div>

      <!-- Category Filter Pills -->
      <div class="day-pills-bar" role="tablist" aria-label="Filter places by category">
        ${PLACE_CATEGORIES.map(c => {
          const count = c.id === "all"
            ? trip.suggestions.length
            : trip.suggestions.filter(s => s.category === c.id).length;
          return `
            <button type="button" class="day-pill ${activeFilter === c.id ? "active" : ""}" data-filter-cat="${c.id}">
              ${c.icon} ${esc(c.label)} <span style="opacity:0.75;">(${count})</span>
            </button>
          `;
        }).join("")}
      </div>

      ${filtered.length ? `
        <div class="places-grid">
          ${filtered.map(p => {
            const cat = getCatMeta(p.category);
            const mapHref = buildMapUrl(p.mapLink || p.title, p.city || trip.destination);
            const webHref = sanitizeUrl(p.website);
            return `
              <article class="card place-card">
                <a class="place-photo-link" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps">
                  ${p.image
                    ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" />`
                    : `<div class="place-photo-fallback">${cat.icon}</div>`
                  }
                  <span class="map-pin-badge" aria-hidden="true">📍</span>
                  <span class="place-cat-badge">${cat.icon} ${esc(cat.label)}</span>
                </a>

                <div class="place-body">
                  <h3 class="place-title">${esc(p.title)}</h3>
                  <div class="row" style="flex-wrap:wrap;">
                    ${p.city ? `<span class="small muted">📍 ${esc(p.city)}</span>` : ""}
                    ${p.cost > 0 ? `<span class="pill pill-accent">${esc(formatMoney(p.cost, trip.currency))}</span>` : ""}
                  </div>
                  ${p.notes ? `<p class="small muted place-notes">${esc(p.notes)}</p>` : ""}

                  <div class="stop-links-row" style="margin-top:auto;">
                    <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Maps</a>
                    ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Site</a>` : ""}
                  </div>

                  <div class="place-footer-actions">
                    <button type="button" class="btn btn-soft btn-sm" style="flex:1;" data-promote-place="${esc(p.id)}">+ Add to Day</button>
                    ${isEdit ? `
                      <button type="button" class="btn btn-ghost btn-sm" data-edit-place="${esc(p.id)}">✎</button>
                      <button type="button" class="btn btn-danger btn-sm" data-delete-place="${esc(p.id)}">✕</button>
                    ` : ""}
                  </div>
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <div class="empty-state">
          <h3>${activeFilter === "all" ? "No saved places yet" : "No places in this category"}</h3>
          <p class="small">${isEdit ? "Tap + Add Place to save restaurants, attractions, and activities from Google." : "Switch to Edit mode to save places and restaurant ideas."}</p>
        </div>
      `}
    </div>
  `;

  // Wire events
  container.querySelector("#btn-add-place")?.addEventListener("click", () => {
    openPlaceModal(trip, null, modalApi);
  });

  container.querySelectorAll("[data-filter-cat]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filterCat;
      renderPlacesView(container, state, trip, modalApi);
    });
  });

  container.querySelectorAll("[data-promote-place]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = trip.suggestions.find(x => x.id === btn.dataset.promotePlace);
      if (p) openAddToDayModal(trip, p, modalApi);
    });
  });

  container.querySelectorAll("[data-edit-place]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = trip.suggestions.find(x => x.id === btn.dataset.editPlace);
      if (p) openPlaceModal(trip, p, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-place]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = trip.suggestions.find(x => x.id === btn.dataset.deletePlace);
      if (p && confirm(`Delete "${p.title}"?`)) {
        deleteSuggestion(p.id);
        toast("Place removed");
      }
    });
  });
}
