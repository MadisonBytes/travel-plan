import {
  addDay,
  deleteDay,
  deleteFlight,
  deleteStop,
  getActiveDay,
  getFlightsForDay,
  getHotelsForDay,
  getPeople,
  moveStop,
  saveStop,
  selectDay,
  toggleStopStar,
  updateDay,
  updateTrip
} from "../store.js";
import { autofillStopWithAI, getGeminiKey } from "../ai.js";
import {
  buildMapUrl,
  compressImageFile,
  esc,
  formatDateRange,
  formatMoney,
  formatShortDate,
  sanitizeUrl,
  toast
} from "../utils.js";
import { openTripModal, renderTripCoverHtml } from "./trips.js";
import { openFlightModal, openHotelModal } from "./stays.js";
import { renderGoogleQuickFillHtml, wireGoogleQuickFill } from "../google-links.js";

const STOP_CATEGORIES = [
  { id: "sightseeing", label: "Sightseeing", icon: "🏛️" },
  { id: "food", label: "Food & Drink", icon: "🍜" },
  { id: "activity", label: "Activity", icon: "🎢" },
  { id: "transit", label: "Transit / Drive", icon: "🚗" },
  { id: "flight", label: "Flight", icon: "✈️" },
  { id: "shopping", label: "Shopping", icon: "🛍️" },
  { id: "hotel", label: "Stay / Hotel", icon: "🏨" }
];

let priorityFilter = "all"; // "all" | "must" | "suggestion"
let personFilter = "all";   // "all" | personId

function getCatMeta(id) {
  return STOP_CATEGORIES.find(c => c.id === id) || STOP_CATEGORIES[0];
}

function renderPeopleBadgesHtml(peopleIds = []) {
  const people = getPeople();
  if (!peopleIds.length || !people.length) return "";
  const matched = peopleIds
    .map(id => people.find(p => p.id === id))
    .filter(Boolean);
  if (!matched.length) return "";
  return `
    <div class="people-badges-row">
      ${matched.map(p => `
        <span class="person-badge" style="--person-color:${esc(p.color)};">
          <span class="person-dot"></span>${esc(p.name)}
        </span>
      `).join("")}
    </div>
  `;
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
      totalDrive: sheet.querySelector("#day-drive").value.trim()
    });
    closeActiveModal();
    toast("Day updated");
  });
}

export function openStopModal(trip, day, stop = null, modalApi) {
  const { showModal, closeActiveModal, openSettingsModal, openPeopleModal } = modalApi;
  const isEditing = Boolean(stop);
  let imageUrl = stop?.image || "";
  let isStarred = Boolean(stop?.starred);
  const selectedPeopleIds = new Set(stop?.peopleIds || []);
  let preAutofillSnapshot = null;

  const people = getPeople();
  const hasGeminiKey = Boolean(getGeminiKey());

  const sheet = showModal({
    title: isEditing ? "Edit Stop" : `Add Stop to ${day.label}`,
    bodyHtml: `
      <form id="stop-form" class="stack">
        ${renderGoogleQuickFillHtml({ idPrefix: "stop-gqf" })}

        <!-- AI Auto-Fill Bar -->
        <div class="ai-fill-bar">
          <div style="min-width:0; flex:1;">
            <strong class="small" style="display:block;">✦ Gemini AI Auto-Fill</strong>
            <span id="ai-fill-hint" class="small muted">
              ${hasGeminiKey
                ? "Type a place name or rough idea below, then let AI fill in the rest."
                : "Add your Gemini API key in Settings to auto-fill stop details."}
            </span>
          </div>
          <div class="row" style="gap:6px; flex-shrink:0;">
            <button type="button" class="btn btn-ghost btn-sm hidden" id="btn-undo-ai">↶ Undo</button>
            ${hasGeminiKey
              ? `<button type="button" class="btn btn-ai btn-sm" id="btn-ai-autofill">✦ Auto-Fill</button>`
              : `<button type="button" class="btn btn-soft btn-sm" id="btn-open-ai-settings">Set API Key</button>`
            }
          </div>
        </div>

        <div class="field">
          <label for="stop-title">Place / Activity Name *</label>
          <input id="stop-title" class="control" required placeholder="e.g. Miyajima & Shrine, Ramen spot" value="${esc(stop?.title || "")}" />
        </div>

        <!-- Priority: Must-Do vs Suggestion -->
        <div class="field">
          <label>Priority on Timeline</label>
          <div class="priority-toggle" role="group" aria-label="Stop priority">
            <button type="button" class="priority-btn ${isStarred ? "active must" : ""}" data-set-star="1">★ Must-Do</button>
            <button type="button" class="priority-btn ${!isStarred ? "active" : ""}" data-set-star="0">☆ Suggestion</button>
          </div>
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
            <input id="stop-duration" class="control" placeholder="e.g. ~1.5 hrs" value="${esc(stop?.duration || "")}" />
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

        <!-- Assign People -->
        <div class="field">
          <div class="row-between">
            <label>Assign People (optional — empty = Everyone)</label>
            <button type="button" class="btn btn-ghost btn-sm" id="stop-manage-people" style="padding:3px 8px; font-size:11.5px;">+ People</button>
          </div>
          ${people.length ? `
            <div class="people-picker-row">
              ${people.map(p => `
                <button
                  type="button"
                  class="person-chip ${selectedPeopleIds.has(p.id) ? "active" : ""}"
                  style="--person-color:${esc(p.color)};"
                  data-toggle-person="${esc(p.id)}"
                >
                  <span class="person-dot"></span>${esc(p.name)}
                </button>
              `).join("")}
            </div>
          ` : `<p class="small muted">No travelers added yet. Tap "+ People" to add people without sign-in.</p>`}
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

  const titleEl = sheet.querySelector("#stop-title");
  const catEl = sheet.querySelector("#stop-cat");
  const timeEl = sheet.querySelector("#stop-time");
  const durEl = sheet.querySelector("#stop-duration");
  const costEl = sheet.querySelector("#stop-cost");
  const mapEl = sheet.querySelector("#stop-map");
  const webEl = sheet.querySelector("#stop-web");
  const notesEl = sheet.querySelector("#stop-notes");
  const imgInput = sheet.querySelector("#stop-img-url");
  const undoBtn = sheet.querySelector("#btn-undo-ai");

  imgInput.addEventListener("input", () => { imageUrl = imgInput.value.trim(); });

  // Priority toggle
  sheet.querySelectorAll("[data-set-star]").forEach(btn => {
    btn.addEventListener("click", () => {
      isStarred = btn.dataset.setStar === "1";
      sheet.querySelectorAll("[data-set-star]").forEach(b => {
        const active = (b.dataset.setStar === "1") === isStarred;
        b.classList.toggle("active", active);
        b.classList.toggle("must", active && isStarred);
      });
    });
  });

  // People toggle
  sheet.querySelectorAll("[data-toggle-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.togglePerson;
      if (selectedPeopleIds.has(id)) selectedPeopleIds.delete(id);
      else selectedPeopleIds.add(id);
      btn.classList.toggle("active", selectedPeopleIds.has(id));
    });
  });

  sheet.querySelector("#stop-manage-people")?.addEventListener("click", () => {
    openPeopleModal?.({ onDone: () => openStopModal(trip, day, stop, modalApi) });
  });

  sheet.querySelector("#btn-open-ai-settings")?.addEventListener("click", () => {
    openSettingsModal?.();
  });

  // AI Auto-Fill handler
  const readSnapshot = () => ({
    title: titleEl.value.trim(),
    category: catEl.value,
    time: timeEl.value.trim(),
    duration: durEl.value.trim(),
    cost: costEl.value,
    mapLink: mapEl.value.trim(),
    website: webEl.value.trim(),
    image: imgInput.value.trim(),
    notes: notesEl.value.trim()
  });

  const applySnapshot = (snap) => {
    titleEl.value = snap.title ?? "";
    if (snap.category) catEl.value = snap.category;
    timeEl.value = snap.time ?? "";
    durEl.value = snap.duration ?? "";
    costEl.value = snap.cost !== "" && snap.cost != null ? String(snap.cost) : "";
    mapEl.value = snap.mapLink ?? "";
    webEl.value = snap.website ?? "";
    imageUrl = snap.image ?? "";
    imgInput.value = imageUrl;
    gqf.updatePreview(imageUrl);
    notesEl.value = snap.notes ?? "";
  };

  sheet.querySelector("#btn-ai-autofill")?.addEventListener("click", async () => {
    const gqfVal = sheet.querySelector("#stop-gqf-input")?.value.trim() || "";
    const snap = readSnapshot();
    const seedInput = snap.title || gqfVal || snap.mapLink || snap.notes;
    if (!seedInput) {
      toast("Enter a place name, link, or notes first", true);
      titleEl.focus();
      return;
    }

    const aiBtn = sheet.querySelector("#btn-ai-autofill");
    preAutofillSnapshot = { ...snap };
    aiBtn.disabled = true;
    aiBtn.textContent = "Filling…";

    try {
      const res = await autofillStopWithAI(
        { ...snap, quickInput: gqfVal },
        {
          tripTitle: trip.title,
          destination: trip.destination,
          dayLabel: day.label,
          dayTitle: day.title,
          dayCity: day.city,
          dayDate: day.date,
          currency: trip.currency,
          existingStops: day.stops.map(s => ({ time: s.time, title: s.title, category: s.category }))
        }
      );

      if (!res.ok) {
        if (res.missingKey) {
          toast("Add your Gemini API key in Settings first", true);
        } else {
          toast(`AI error: ${res.error}`, true);
        }
        return;
      }

      const f = res.filled;
      applySnapshot({
        title: snap.title || f.title,
        category: (!isEditing && snap.category === "sightseeing" && f.category) ? f.category : (snap.category || f.category),
        time: snap.time || f.time,
        duration: snap.duration || f.duration,
        cost: snap.cost !== "" ? snap.cost : (f.cost > 0 ? f.cost : ""),
        mapLink: snap.mapLink || f.mapLink,
        website: snap.website || f.website,
        image: snap.image || f.image,
        notes: snap.notes || f.notes
      });
      undoBtn?.classList.remove("hidden");
      toast(f.image && !snap.image ? "Filled with Gemini AI + photo" : "Filled with Gemini AI");
    } catch (err) {
      toast(`AI error: ${err?.message || "Connection failed"}`, true);
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = "✦ Auto-Fill";
    }
  });

  undoBtn?.addEventListener("click", () => {
    if (!preAutofillSnapshot) return;
    applySnapshot(preAutofillSnapshot);
    preAutofillSnapshot = null;
    undoBtn.classList.add("hidden");
    toast("Undid AI autofill");
  });

  const gqf = wireGoogleQuickFill(sheet, {
    idPrefix: "stop-gqf",
    titleInput: titleEl,
    mapInput: mapEl,
    webInput: webEl,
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
    const title = titleEl.value.trim();
    if (!title) {
      toast("Please enter a stop name", true);
      return;
    }
    saveStop(day.id, {
      id: stop?.id,
      title,
      category: catEl.value,
      time: timeEl.value.trim(),
      duration: durEl.value.trim(),
      cost: Number(costEl.value) || 0,
      paid: sheet.querySelector("#stop-paid").checked,
      starred: isStarred,
      peopleIds: [...selectedPeopleIds],
      mapLink: mapEl.value.trim() || title,
      website: webEl.value.trim(),
      image: imageUrl,
      notes: notesEl.value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Stop updated" : "Stop added");
  });
}

/* =====================================================================
   DAY FLIGHTS & HOTELS SECTIONS (INTEGRATED IN ITINERARY)
   ===================================================================== */
function renderDayFlights(trip, day, isEdit) {
  const flights = getFlightsForDay(trip, day);
  if (!flights.length) return "";

  return `
    <section class="stack" style="gap:8px;">
      ${flights.map(f => `
        <article class="card day-flight-card">
          <div class="row-between" style="align-items:flex-start; gap:10px;">
            <div class="row" style="align-items:flex-start; gap:10px; min-width:0; flex:1;">
              <span class="day-logistics-icon" aria-hidden="true">✈️</span>
              <div style="min-width:0; flex:1;">
                <div class="stop-meta-row">
                  <span class="pill pill-accent">${esc(f.flightNumber || "Flight / Transit")}</span>
                  ${f.confirmation ? `<span class="pill">Conf: ${esc(f.confirmation)}</span>` : ""}
                  ${f.cost > 0 ? `<span class="pill">${esc(formatMoney(f.cost, trip.currency))}${f.paid ? " ✓" : ""}</span>` : ""}
                </div>
                <h4 class="stop-title" style="margin-top:2px;">${esc(f.departure)} &rarr; ${esc(f.arrival)}</h4>
                ${renderPeopleBadgesHtml(f.peopleIds)}
                ${f.notes ? `<p class="small muted" style="margin-top:3px;">${esc(f.notes)}</p>` : ""}
              </div>
            </div>
            ${isEdit ? `
              <div class="row" style="gap:6px; flex-shrink:0;">
                <button type="button" class="btn btn-soft btn-sm" data-edit-day-flight="${esc(f.id)}">✎</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-day-flight="${esc(f.id)}">✕</button>
              </div>
            ` : ""}
          </div>
        </article>
      `).join("")}
    </section>
  `;
}

function renderDayHotels(trip, day, isEdit) {
  const matchedHotels = getHotelsForDay(trip, day);
  if (!matchedHotels.length) return "";

  const statusLabels = {
    "check-in": "Check-in Today",
    "staying": "Staying Tonight",
    "check-out": "Check-out Today"
  };

  return `
    <section class="stack" style="gap:10px;">
      ${matchedHotels.map(({ hotel, status }) => {
        const mapHref = buildMapUrl(hotel.mapLink || hotel.name, hotel.city || day.city || trip.destination);
        const webHref = sanitizeUrl(hotel.website);
        const dateRange = formatDateRange(hotel.checkIn, hotel.checkOut);
        return `
          <article class="card hotel-anchor">
            <a class="stop-medallion" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open hotel in Google Maps">
              ${hotel.image
                ? `<img src="${esc(hotel.image)}" alt="${esc(hotel.name)}" loading="lazy" />`
                : `<span class="stop-medallion-fallback">🏨</span>`
              }
              <span class="map-pin-badge" aria-hidden="true">📍</span>
            </a>
            <div style="min-width:0; flex:1;">
              <div class="stop-meta-row">
                <span class="pill pill-accent">${esc(statusLabels[status] || "Stay")}</span>
                ${dateRange && dateRange !== "Dates TBD" ? `<span class="small muted">📅 ${esc(dateRange)}</span>` : ""}
                ${hotel.confirmation ? `<span class="pill">Conf: ${esc(hotel.confirmation)}</span>` : ""}
              </div>
              <h4 class="stop-title">${esc(hotel.name)}</h4>
              ${renderPeopleBadgesHtml(hotel.peopleIds)}
              ${hotel.notes ? `<p class="small muted">${esc(hotel.notes)}</p>` : ""}
              <div class="stop-links-row">
                <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Directions</a>
                ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Hotel Site</a>` : ""}
                ${isEdit ? `<button type="button" class="btn btn-soft btn-sm" data-edit-day-hotel="${esc(hotel.id)}" style="margin-left:auto;">✎ Edit Stay</button>` : ""}
              </div>
            </div>
          </article>
        `;
      }).join("")}
    </section>
  `;
}

/* =====================================================================
   TIMELINE & SCHEDULE TABLE STOPS
   ===================================================================== */
function filterStops(stops) {
  return stops.filter(s => {
    if (priorityFilter === "must" && !s.starred) return false;
    if (priorityFilter === "suggestion" && s.starred) return false;
    if (personFilter !== "all") {
      // Show stops assigned to this person OR unassigned ("Everyone") stops
      if (Array.isArray(s.peopleIds) && s.peopleIds.length > 0 && !s.peopleIds.includes(personFilter)) {
        return false;
      }
    }
    return true;
  });
}

function renderTimelineStops(trip, day, stops, isEdit) {
  if (!day.stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops planned for ${esc(day.label)}</h3>
        <p class="small">${isEdit ? "Tap + Stop to build your route (or use AI Auto-Fill)." : "Switch to Edit mode to add stops, photos, and Google Maps links."}</p>
      </div>
    `;
  }

  if (!stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops match this filter</h3>
        <p class="small">Try switching back to "All" to see every stop on ${esc(day.label)}.</p>
      </div>
    `;
  }

  return `
    <div class="route-timeline">
      ${stops.map((s, idx) => {
        const cat = getCatMeta(s.category);
        const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
        const webHref = sanitizeUrl(s.website);
        const origIdx = day.stops.findIndex(x => x.id === s.id);
        return `
          <div class="timeline-item">
            <div class="timeline-rail">
              <span class="timeline-dot ${s.starred ? "must" : "suggestion"}"></span>
              ${idx < stops.length - 1 ? `<span class="timeline-line"></span>` : ""}
            </div>
            <article class="stop-card card ${s.starred ? "is-must" : "is-suggestion"}">
              <div class="row-between" style="margin-bottom:6px; gap:8px;">
                <div class="row" style="gap:6px; flex-wrap:wrap;">
                  ${s.duration ? `<span class="stop-duration-tag" style="margin-bottom:0;">🚗 ${esc(s.duration)}</span>` : ""}
                  <span class="priority-pill ${s.starred ? "must" : ""}">
                    ${s.starred ? "★ Must-Do" : "☆ Suggestion"}
                  </span>
                </div>
                <button
                  type="button"
                  class="star-toggle-btn ${s.starred ? "starred" : ""}"
                  data-toggle-star="${esc(s.id)}"
                  title="${s.starred ? "Starred as Must-Do (click to make Suggestion)" : "Suggestion (click to star as Must-Do)"}"
                  aria-label="${s.starred ? "Unstar must-do" : "Star as must-do"}"
                >
                  ${s.starred ? "★" : "☆"}
                </button>
              </div>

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
                  ${renderPeopleBadgesHtml(s.peopleIds)}
                  ${s.notes ? `<p class="stop-notes">${esc(s.notes)}</p>` : ""}
                  <div class="stop-links-row">
                    <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Maps</a>
                    ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Website</a>` : ""}
                  </div>
                </div>
              </div>

              ${isEdit ? `
                <div class="stop-edit-bar">
                  <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="-1" ${origIdx <= 0 ? "disabled" : ""}>↑</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="1" ${origIdx >= day.stops.length - 1 ? "disabled" : ""}>↓</button>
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

function renderScheduleStops(trip, day, stops, isEdit) {
  if (!day.stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops planned for ${esc(day.label)}</h3>
        <p class="small">${isEdit ? "Tap + Stop to fill in your schedule." : "Switch to Edit mode to add schedule items."}</p>
      </div>
    `;
  }

  if (!stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops match this filter</h3>
        <p class="small">Try switching back to "All" to see every stop on ${esc(day.label)}.</p>
      </div>
    `;
  }

  return `
    <div class="card schedule-card">
      <div class="schedule-table-wrap">
        <table class="schedule-table">
          <thead>
            <tr>
              <th style="width:36px;">★</th>
              <th style="width:42px;">Map</th>
              <th style="width:76px;">Time</th>
              <th>Activity</th>
              <th style="width:88px; text-align:right;">Cost / Link</th>
            </tr>
          </thead>
          <tbody>
            ${stops.map((s) => {
              const cat = getCatMeta(s.category);
              const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
              const webHref = sanitizeUrl(s.website);
              const origIdx = day.stops.findIndex(x => x.id === s.id);
              return `
                <tr class="${s.starred ? "sched-row-must" : "sched-row-suggestion"}">
                  <td>
                    <button
                      type="button"
                      class="star-toggle-btn ${s.starred ? "starred" : ""}"
                      data-toggle-star="${esc(s.id)}"
                      title="${s.starred ? "Must-Do" : "Suggestion"}"
                    >${s.starred ? "★" : "☆"}</button>
                  </td>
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
                    ${renderPeopleBadgesHtml(s.peopleIds)}
                    ${s.notes ? `<div class="small muted">${esc(s.notes)}</div>` : ""}
                    ${isEdit ? `
                      <div class="row" style="margin-top:6px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="-1" ${origIdx <= 0 ? "disabled" : ""}>↑</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="1" ${origIdx >= day.stops.length - 1 ? "disabled" : ""}>↓</button>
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
  const people = getPeople();
  if (personFilter !== "all" && !people.some(p => p.id === personFilter)) {
    personFilter = "all";
  }

  const mustCount = day.stops.filter(s => s.starred).length;
  const suggestionCount = day.stops.length - mustCount;
  const visibleStops = filterStops(day.stops);

  container.innerHTML = `
    <div class="stack">
      ${renderTripCoverHtml(trip, isEdit)}

      <!-- Horizontal Day Selector -->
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
          <div class="row-between" style="margin-top:10px; flex-wrap:wrap; gap:8px;">
            <div>
              ${day.totalDrive ? `<span class="pill pill-accent">🚗 Total Drive: ${esc(day.totalDrive)}</span>` : ""}
            </div>
            ${isEdit ? `
              <div class="row" style="flex-wrap:wrap; gap:6px;">
                <button type="button" class="btn btn-ghost btn-sm" id="btn-edit-day">✎ Day</button>
                <button type="button" class="btn btn-soft btn-sm" id="btn-add-day-flight">+ Flight</button>
                <button type="button" class="btn btn-soft btn-sm" id="btn-add-day-hotel">+ Hotel</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-add-stop">+ Stop</button>
              </div>
            ` : ""}
          </div>
        ` : ""}
      </div>

      <!-- Flights for this Day -->
      ${renderDayFlights(trip, day, isEdit)}

      <!-- Priority & Traveler Filters -->
      ${(day.stops.length > 0 || people.length > 0) ? `
        <div class="itinerary-filter-bar">
          <div class="filter-chips-group">
            <button type="button" class="filter-chip ${priorityFilter === "all" ? "active" : ""}" data-filter-priority="all">All (${day.stops.length})</button>
            <button type="button" class="filter-chip ${priorityFilter === "must" ? "active" : ""}" data-filter-priority="must">★ Musts (${mustCount})</button>
            <button type="button" class="filter-chip ${priorityFilter === "suggestion" ? "active" : ""}" data-filter-priority="suggestion">☆ Ideas (${suggestionCount})</button>
          </div>
          ${people.length ? `
            <div class="filter-chips-group">
              <button type="button" class="filter-chip ${personFilter === "all" ? "active" : ""}" data-filter-person="all">Everyone</button>
              ${people.map(p => `
                <button
                  type="button"
                  class="filter-chip person-filter-chip ${personFilter === p.id ? "active" : ""}"
                  style="--person-color:${esc(p.color)};"
                  data-filter-person="${esc(p.id)}"
                >
                  <span class="person-dot"></span>${esc(p.name)}
                </button>
              `).join("")}
            </div>
          ` : ""}
        </div>
      ` : ""}

      <!-- Day Stops (Timeline or Schedule) -->
      ${layout === "schedule"
        ? renderScheduleStops(trip, day, visibleStops, isEdit)
        : renderTimelineStops(trip, day, visibleStops, isEdit)
      }

      <!-- Hotels / Stays Covering this Day -->
      ${renderDayHotels(trip, day, isEdit)}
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

  container.querySelector("#btn-add-day-hotel")?.addEventListener("click", () => {
    openHotelModal(trip, null, modalApi, { defaultDay: day });
  });

  container.querySelector("#btn-add-day-flight")?.addEventListener("click", () => {
    openFlightModal(trip, null, modalApi, { defaultDay: day });
  });

  container.querySelectorAll("[data-edit-day-hotel]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = trip.hotels.find(h => h.id === btn.dataset.editDayHotel);
      if (target) openHotelModal(trip, target, modalApi, { defaultDay: day });
    });
  });

  container.querySelectorAll("[data-edit-day-flight]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = trip.flights.find(f => f.id === btn.dataset.editDayFlight);
      if (target) openFlightModal(trip, target, modalApi, { defaultDay: day });
    });
  });

  container.querySelectorAll("[data-delete-day-flight]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = trip.flights.find(f => f.id === btn.dataset.deleteDayFlight);
      if (target && confirm(`Delete flight "${target.flightNumber || target.departure}"?`)) {
        deleteFlight(target.id);
        toast("Flight deleted");
      }
    });
  });

  container.querySelectorAll("[data-filter-priority]").forEach(btn => {
    btn.addEventListener("click", () => {
      priorityFilter = btn.dataset.filterPriority;
      renderItineraryView(container, state, trip, modalApi);
    });
  });

  container.querySelectorAll("[data-filter-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      personFilter = btn.dataset.filterPerson;
      renderItineraryView(container, state, trip, modalApi);
    });
  });

  container.querySelectorAll("[data-toggle-star]").forEach(btn => {
    btn.addEventListener("click", () => {
      toggleStopStar(day.id, btn.dataset.toggleStar);
    });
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
