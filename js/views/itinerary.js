import {
  addDay,
  deleteDay,
  deleteStop,
  getActiveDay,
  moveStop,
  saveStop,
  selectDay,
  updateDay,
  updateTrip
} from "../store.js";
import {
  buildMapUrl,
  compressImageFile,
  esc,
  formatMoney,
  formatShortDate,
  sanitizeUrl,
  toast
} from "../utils.js";
import { openTripModal, renderTripCoverHtml } from "./trips.js";
import { renderGoogleQuickFillHtml, wireGoogleQuickFill } from "../google-links.js";

const STOP_CATEGORIES = [
  { id: "sightseeing", label: "Sightseeing", icon: "🏛️" },
  { id: "food", label: "Food & Drink", icon: "🍜" },
  { id: "activity", label: "Activity", icon: "🎢" },
  { id: "transit", label: "Transit / Drive", icon: "🚗" },
  { id: "shopping", label: "Shopping", icon: "🛍️" },
  { id: "hotel", label: "Stay", icon: "🏨" }
];

function getCatMeta(id) {
  return STOP_CATEGORIES.find(c => c.id === id) || STOP_CATEGORIES[0];
}

function openDayModal(trip, day, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const sheet = showModal({
    title: `Edit ${day.label}`,
    bodyHtml: `
      <form id="day-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label for="day-label">Day Tab Label</label>
            <input id="day-label" class="control" value="${esc(day.label)}" placeholder="Day 1" />
          </div>
          <div class="field">
            <label for="day-date">Date</label>
            <input id="day-date" type="date" class="control" value="${esc(day.date)}" />
          </div>
        </div>
        <div class="field">
          <label for="day-title">Day Headline</label>
          <input id="day-title" class="control" value="${esc(day.title)}" placeholder="e.g. Drive to Gatlinburg, Hiroshima" />
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="day-city">City / Area</label>
            <input id="day-city" class="control" value="${esc(day.city)}" placeholder="e.g. Kyoto" />
          </div>
          <div class="field">
            <label for="day-drive">Total Drive / Transit (optional)</label>
            <input id="day-drive" class="control" value="${esc(day.totalDrive)}" placeholder="e.g. ~11 hrs" />
          </div>
        </div>
        <div class="field">
          <label for="day-hotel">Tonight's Hotel (optional)</label>
          <select id="day-hotel" class="control">
            <option value="">None linked</option>
            ${trip.hotels.map(h => `
              <option value="${esc(h.id)}" ${day.hotelId === h.id ? "selected" : ""}>${esc(h.name)}${h.city ? ` (${esc(h.city)})` : ""}</option>
            `).join("")}
          </select>
        </div>
      </form>
    `,
    footerHtml: `
      ${trip.days.length > 1 ? `<button type="button" class="btn btn-danger" id="btn-delete-day" style="margin-right:auto;">Delete Day</button>` : ""}
      <button type="button" class="btn btn-ghost" id="day-cancel">Cancel</button>
      <button type="submit" form="day-form" class="btn btn-primary">Save Day</button>
    `
  });

  sheet.querySelector("#day-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelector("#btn-delete-day")?.addEventListener("click", () => {
    if (confirm(`Delete ${day.label} and all its stops?`)) {
      deleteDay(day.id);
      closeActiveModal();
      toast("Day deleted");
    }
  });

  sheet.querySelector("#day-form").addEventListener("submit", (e) => {
    e.preventDefault();
    updateDay(day.id, {
      label: sheet.querySelector("#day-label").value.trim() || day.label,
      date: sheet.querySelector("#day-date").value,
      title: sheet.querySelector("#day-title").value.trim(),
      city: sheet.querySelector("#day-city").value.trim(),
      totalDrive: sheet.querySelector("#day-drive").value.trim(),
      hotelId: sheet.querySelector("#day-hotel").value
    });
    closeActiveModal();
    toast("Day updated");
  });
}

export function openStopModal(trip, day, stop = null, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const isEditing = Boolean(stop);
  let imageUrl = stop?.image || "";

  const sheet = showModal({
    title: isEditing ? "Edit Stop" : `Add Stop to ${day.label}`,
    bodyHtml: `
      <form id="stop-form" class="stack">
        ${renderGoogleQuickFillHtml({ idPrefix: "stop-gqf" })}

        <div class="field">
          <label for="stop-title">Place / Activity Name *</label>
          <input id="stop-title" class="control" required placeholder="e.g. Miyajima & Shrine, Pig Ice Cream" value="${esc(stop?.title || "")}" />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="stop-cat">Category</label>
            <select id="stop-cat" class="control">
              ${STOP_CATEGORIES.map(c => `
                <option value="${c.id}" ${(stop?.category || "sightseeing") === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="stop-time">Time (optional)</label>
            <input id="stop-time" class="control" placeholder="e.g. 10:30 AM" value="${esc(stop?.time || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="stop-duration">Drive / Duration (optional)</label>
            <input id="stop-duration" class="control" placeholder="e.g. ~4hrs 30min" value="${esc(stop?.duration || "")}" />
          </div>
          <div class="field">
            <label for="stop-cost">Est. Cost (${esc(trip.currency)})</label>
            <div class="row">
              <input id="stop-cost" type="number" min="0" step="0.5" class="control" placeholder="0" value="${stop?.cost ? esc(stop.cost) : ""}" />
              <label class="row small" style="white-space:nowrap; cursor:pointer;">
                <input id="stop-paid" type="checkbox" ${stop?.paid ? "checked" : ""} /> Paid
              </label>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="stop-map">Google Maps Link or Place/Address</label>
          <input id="stop-map" class="control" placeholder="Paste Google Maps URL or place name…" value="${esc(stop?.mapLink || "")}" />
        </div>

        <div class="field">
          <label for="stop-web">Website Link (optional)</label>
          <input id="stop-web" class="control" placeholder="https://…" value="${esc(stop?.website || "")}" />
        </div>

        <div class="field">
          <label>Photo / Medallion Image</label>
          <div id="stop-img-preview" class="img-preview-box ${imageUrl ? "" : "hidden"}"></div>
          <div class="row">
            <input id="stop-img-url" class="control" placeholder="Paste image URL…" value="${esc(imageUrl)}" />
            <label class="btn btn-ghost btn-sm" style="white-space:nowrap; cursor:pointer;">
              Upload
              <input id="stop-img-file" type="file" accept="image/*" class="hidden" />
            </label>
          </div>
        </div>

        <div class="field">
          <label for="stop-notes">Notes</label>
          <textarea id="stop-notes" class="control" placeholder="Tips, confirmation #, menu items…">${esc(stop?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="stop-cancel">Cancel</button>
      <button type="submit" form="stop-form" class="btn btn-primary">${isEditing ? "Save Stop" : "Add Stop"}</button>
    `
  });

  const imgInput = sheet.querySelector("#stop-img-url");
  imgInput.addEventListener("input", () => { imageUrl = imgInput.value.trim(); });

  const gqf = wireGoogleQuickFill(sheet, {
    idPrefix: "stop-gqf",
    titleInput: sheet.querySelector("#stop-title"),
    mapInput: sheet.querySelector("#stop-map"),
    webInput: sheet.querySelector("#stop-web"),
    imgInput,
    imgPreviewEl: sheet.querySelector("#stop-img-preview"),
    onImageChange: (url) => { imageUrl = url; },
    getContextHint: () => day.city || trip.destination || ""
  });

  sheet.querySelector("#stop-img-file").addEventListener("change", async (e) => {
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

  sheet.querySelector("#stop-cancel").addEventListener("click", closeActiveModal);

  sheet.querySelector("#stop-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = sheet.querySelector("#stop-title").value.trim();
    if (!title) {
      toast("Please enter a stop name", true);
      return;
    }
    saveStop(day.id, {
      id: stop?.id,
      title,
      category: sheet.querySelector("#stop-cat").value,
      time: sheet.querySelector("#stop-time").value.trim(),
      duration: sheet.querySelector("#stop-duration").value.trim(),
      cost: Number(sheet.querySelector("#stop-cost").value) || 0,
      paid: sheet.querySelector("#stop-paid").checked,
      mapLink: sheet.querySelector("#stop-map").value.trim() || title,
      website: sheet.querySelector("#stop-web").value.trim(),
      image: imageUrl,
      notes: sheet.querySelector("#stop-notes").value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Stop updated" : "Stop added");
  });
}

function renderTimelineStops(trip, day, isEdit) {
  if (!day.stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops planned for ${esc(day.label)}</h3>
        <p class="small">${isEdit ? "Tap + Add Stop to build your route." : "Switch to Edit mode to add stops, photos, and Google Maps links."}</p>
      </div>
    `;
  }

  return `
    <div class="route-timeline">
      ${day.stops.map((s, idx) => {
        const cat = getCatMeta(s.category);
        const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
        const webHref = sanitizeUrl(s.website);
        return `
          <div class="timeline-item">
            <div class="timeline-rail">
              <span class="timeline-dot"></span>
              ${idx < day.stops.length - 1 ? `<span class="timeline-line"></span>` : ""}
            </div>
            <article class="stop-card card">
              ${s.duration ? `<div class="stop-duration-tag">🚗 ${esc(s.duration)}</div>` : ""}
              <div class="stop-card-body">
                <a class="stop-medallion" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps">
                  ${s.image
                    ? `<img src="${esc(s.image)}" alt="${esc(s.title)}" loading="lazy" />`
                    : `<span class="stop-medallion-fallback">${cat.icon}</span>`
                  }
                  <span class="map-pin-badge" aria-hidden="true">📍</span>
                </a>

                <div class="stop-info">
                  <div class="stop-meta-row">
                    ${s.time ? `<span class="stop-time">${esc(s.time)}</span>` : ""}
                    <span class="pill">${cat.icon} ${esc(cat.label)}</span>
                    ${s.cost > 0 ? `<span class="pill pill-accent">${esc(formatMoney(s.cost, trip.currency))}${s.paid ? " ✓" : ""}</span>` : ""}
                  </div>
                  <h4 class="stop-title">${esc(s.title)}</h4>
                  ${s.notes ? `<p class="stop-notes">${esc(s.notes)}</p>` : ""}
                  <div class="stop-links-row">
                    <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Maps</a>
                    ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Website</a>` : ""}
                  </div>
                </div>
              </div>

              ${isEdit ? `
                <div class="stop-edit-bar">
                  <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="-1" ${idx === 0 ? "disabled" : ""}>↑</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="1" ${idx === day.stops.length - 1 ? "disabled" : ""}>↓</button>
                  <button type="button" class="btn btn-soft btn-sm" data-edit-stop="${esc(s.id)}">✎ Edit</button>
                  <button type="button" class="btn btn-danger btn-sm" data-delete-stop="${esc(s.id)}">✕</button>
                </div>
              ` : ""}
            </article>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderScheduleStops(trip, day, isEdit) {
  if (!day.stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops planned for ${esc(day.label)}</h3>
        <p class="small">${isEdit ? "Tap + Add Stop to fill in your schedule." : "Switch to Edit mode to add schedule items."}</p>
      </div>
    `;
  }

  return `
    <div class="card schedule-card">
      <div class="schedule-table-wrap">
        <table class="schedule-table">
          <thead>
            <tr>
              <th style="width:42px;">Map</th>
              <th style="width:76px;">Time</th>
              <th>Activity</th>
              <th style="width:88px; text-align:right;">Cost / Link</th>
            </tr>
          </thead>
          <tbody>
            ${day.stops.map((s, idx) => {
              const cat = getCatMeta(s.category);
              const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
              const webHref = sanitizeUrl(s.website);
              return `
                <tr>
                  <td>
                    <a class="sched-pin-link" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps">
                      ${s.image ? `<img src="${esc(s.image)}" alt="" class="sched-thumb" />` : `<span>📍</span>`}
                    </a>
                  </td>
                  <td class="sched-time">
                    <div>${esc(s.time || "—")}</div>
                    ${s.duration ? `<div class="small muted">${esc(s.duration)}</div>` : ""}
                  </td>
                  <td>
                    <div class="sched-title">${esc(s.title)}</div>
                    ${s.notes ? `<div class="small muted">${esc(s.notes)}</div>` : ""}
                    ${isEdit ? `
                      <div class="row" style="margin-top:6px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="-1" ${idx === 0 ? "disabled" : ""}>↑</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="1" ${idx === day.stops.length - 1 ? "disabled" : ""}>↓</button>
                        <button type="button" class="btn btn-soft btn-sm" data-edit-stop="${esc(s.id)}">✎</button>
                        <button type="button" class="btn btn-danger btn-sm" data-delete-stop="${esc(s.id)}">✕</button>
                      </div>
                    ` : ""}
                  </td>
                  <td style="text-align:right; vertical-align:top;">
                    ${s.cost > 0 ? `<div class="sched-cost">${esc(formatMoney(s.cost, trip.currency))}</div>` : ""}
                    ${webHref ? `<a class="sched-web" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer" title="Website">🌐</a>` : `<span class="small muted">${cat.icon}</span>`}
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderDayHotelAnchor(trip, day) {
  const hotel = trip.hotels.find(h => h.id === day.hotelId)
    || (day.city ? trip.hotels.find(h => h.city.toLowerCase() === day.city.toLowerCase()) : null);
  if (!hotel) return "";

  const mapHref = buildMapUrl(hotel.mapLink || hotel.name, hotel.city);
  const webHref = sanitizeUrl(hotel.website);
  return `
    <div class="card hotel-anchor">
      <a class="stop-medallion" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open hotel in Google Maps">
        ${hotel.image
          ? `<img src="${esc(hotel.image)}" alt="${esc(hotel.name)}" loading="lazy" />`
          : `<span class="stop-medallion-fallback">🏨</span>`
        }
        <span class="map-pin-badge" aria-hidden="true">📍</span>
      </a>
      <div style="min-width:0; flex:1;">
        <span class="pill pill-accent" style="margin-bottom:4px;">Tonight's Stay</span>
        <h4 class="stop-title">${esc(hotel.name)}</h4>
        ${hotel.notes ? `<p class="small muted">${esc(hotel.notes)}</p>` : ""}
        <div class="stop-links-row">
          <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Directions</a>
          ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Hotel Site</a>` : ""}
        </div>
      </div>
    </div>
  `;
}

/* =====================================================================
   MAIN ITINERARY VIEW
   ===================================================================== */
export function renderItineraryView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  const isEdit = state.ui.mode === "edit";
  const day = getActiveDay(trip);
  const layout = trip.dayLayout === "schedule" ? "schedule" : "timeline";

  container.innerHTML = `
    <div class="stack">
      ${renderTripCoverHtml(trip, isEdit)}

      <!-- Canva-style Horizontal Day Selector -->
      <div class="day-pills-bar" role="tablist" aria-label="Trip days">
        ${trip.days.map(d => `
          <button type="button" class="day-pill ${d.id === day.id ? "active" : ""}" data-select-day="${esc(d.id)}" role="tab" aria-selected="${d.id === day.id}">
            ${esc(d.label)}
          </button>
        `).join("")}
        ${isEdit ? `<button type="button" class="day-pill add-day-pill" id="btn-add-day">+ Day</button>` : ""}
      </div>

      <!-- Active Day Header & Controls -->
      <div class="card day-header-card">
        <div class="row-between" style="flex-wrap:wrap;">
          <div>
            <h3 class="section-title">${esc(day.title || day.label)}</h3>
            <p class="small muted">
              ${esc([day.label, day.date ? formatShortDate(day.date) : "", day.city].filter(Boolean).join(" • "))}
            </p>
          </div>
          <div class="row">
            <div class="layout-switch" role="group" aria-label="Day layout">
              <button type="button" class="layout-btn ${layout === "timeline" ? "active" : ""}" data-layout="timeline" title="Visual Route Timeline">Timeline</button>
              <button type="button" class="layout-btn ${layout === "schedule" ? "active" : ""}" data-layout="schedule" title="Compact Schedule Table">Table</button>
            </div>
          </div>
        </div>

        ${(day.totalDrive || isEdit) ? `
          <div class="row-between" style="margin-top:10px; flex-wrap:wrap;">
            <div>
              ${day.totalDrive ? `<span class="pill pill-accent">🚗 Total Drive: ${esc(day.totalDrive)}</span>` : ""}
            </div>
            ${isEdit ? `
              <div class="row">
                <button type="button" class="btn btn-ghost btn-sm" id="btn-edit-day">✎ Edit Day</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-add-stop">+ Add Stop</button>
              </div>
            ` : ""}
          </div>
        ` : ""}
      </div>

      <!-- Day Stops (Timeline or Schedule) -->
      ${layout === "schedule"
        ? renderScheduleStops(trip, day, isEdit)
        : renderTimelineStops(trip, day, isEdit)
      }

      <!-- Bottom-Anchored Hotel Card -->
      ${renderDayHotelAnchor(trip, day)}
    </div>
  `;

  // Wire events
  container.querySelector("#btn-hero-edit-trip")?.addEventListener("click", () => {
    openTripModal(trip, modalApi);
  });

  container.querySelectorAll("[data-select-day]").forEach(btn => {
    btn.addEventListener("click", () => selectDay(btn.dataset.selectDay));
  });

  container.querySelector("#btn-add-day")?.addEventListener("click", () => {
    addDay();
    toast("Added new day");
  });

  container.querySelectorAll("[data-layout]").forEach(btn => {
    btn.addEventListener("click", () => {
      updateTrip(trip.id, { dayLayout: btn.dataset.layout });
    });
  });

  container.querySelector("#btn-edit-day")?.addEventListener("click", () => {
    openDayModal(trip, day, modalApi);
  });

  container.querySelector("#btn-add-stop")?.addEventListener("click", () => {
    openStopModal(trip, day, null, modalApi);
  });

  container.querySelectorAll("[data-edit-stop]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = day.stops.find(s => s.id === btn.dataset.editStop);
      if (target) openStopModal(trip, day, target, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-stop]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = day.stops.find(s => s.id === btn.dataset.deleteStop);
      if (target && confirm(`Remove "${target.title}"?`)) {
        deleteStop(day.id, target.id);
        toast("Stop removed");
      }
    });
  });

  container.querySelectorAll("[data-move-stop]").forEach(btn => {
    btn.addEventListener("click", () => {
      moveStop(day.id, btn.dataset.moveStop, Number(btn.dataset.dir));
    });
  });
}
