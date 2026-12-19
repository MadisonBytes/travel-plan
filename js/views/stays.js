import {
  deleteFlight,
  deleteHotel,
  saveFlight,
  saveHotel
} from "../store.js";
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
import { renderGoogleQuickFillHtml, wireGoogleQuickFill } from "../google-links.js";

/* =====================================================================
   HOTEL MODAL
   ===================================================================== */
function openHotelModal(trip, hotel = null, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const isEditing = Boolean(hotel);
  let imageUrl = hotel?.image || "";

  const sheet = showModal({
    title: isEditing ? "Edit Hotel" : "Add Hotel / Stay",
    bodyHtml: `
      <form id="hotel-form" class="stack">
        ${renderGoogleQuickFillHtml({
          idPrefix: "hotel-gqf",
          placeholder: "Paste Google Maps hotel link or hotel name…"
        })}

        <div class="field">
          <label for="hotel-name">Hotel / Stay Name *</label>
          <input id="hotel-name" class="control" required placeholder="e.g. ANA Crowne Plaza Hiroshima" value="${esc(hotel?.name || "")}" />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="hotel-city">City / Area</label>
            <input id="hotel-city" class="control" placeholder="e.g. Hiroshima" value="${esc(hotel?.city || "")}" />
          </div>
          <div class="field">
            <label for="hotel-conf">Confirmation #</label>
            <input id="hotel-conf" class="control" placeholder="e.g. HTL-84920" value="${esc(hotel?.confirmation || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="hotel-in">Check-in</label>
            <input id="hotel-in" type="date" class="control" value="${esc(hotel?.checkIn || "")}" />
          </div>
          <div class="field">
            <label for="hotel-out">Check-out</label>
            <input id="hotel-out" type="date" class="control" value="${esc(hotel?.checkOut || "")}" />
          </div>
        </div>

        <div class="field">
          <label for="hotel-cost">Total Cost (${esc(trip.currency)})</label>
          <div class="row">
            <input id="hotel-cost" type="number" min="0" step="1" class="control" placeholder="0" value="${hotel?.cost ? esc(hotel.cost) : ""}" />
            <label class="row small" style="white-space:nowrap; cursor:pointer;">
              <input id="hotel-paid" type="checkbox" ${hotel?.paid ? "checked" : ""} /> Paid
            </label>
          </div>
        </div>

        <div class="field">
          <label for="hotel-map">Google Maps Link or Address</label>
          <input id="hotel-map" class="control" placeholder="Paste Google Maps URL or address…" value="${esc(hotel?.mapLink || "")}" />
        </div>

        <div class="field">
          <label for="hotel-web">Hotel Website (optional)</label>
          <input id="hotel-web" class="control" placeholder="https://…" value="${esc(hotel?.website || "")}" />
        </div>

        <div class="field">
          <label>Hotel Photo</label>
          <div id="hotel-img-preview" class="img-preview-box ${imageUrl ? "" : "hidden"}"></div>
          <div class="row">
            <input id="hotel-img-url" class="control" placeholder="Paste image URL…" value="${esc(imageUrl)}" />
            <label class="btn btn-ghost btn-sm" style="white-space:nowrap; cursor:pointer;">
              Upload
              <input id="hotel-img-file" type="file" accept="image/*" class="hidden" />
            </label>
          </div>
        </div>

        <div class="field">
          <label for="hotel-notes">Notes</label>
          <textarea id="hotel-notes" class="control" placeholder="Check-in time, parking, breakfast included…">${esc(hotel?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="hotel-cancel">Cancel</button>
      <button type="submit" form="hotel-form" class="btn btn-primary">${isEditing ? "Save Hotel" : "Add Hotel"}</button>
    `
  });

  const imgInput = sheet.querySelector("#hotel-img-url");
  imgInput.addEventListener("input", () => { imageUrl = imgInput.value.trim(); });

  const gqf = wireGoogleQuickFill(sheet, {
    idPrefix: "hotel-gqf",
    titleInput: sheet.querySelector("#hotel-name"),
    mapInput: sheet.querySelector("#hotel-map"),
    webInput: sheet.querySelector("#hotel-web"),
    imgInput,
    imgPreviewEl: sheet.querySelector("#hotel-img-preview"),
    onImageChange: (url) => { imageUrl = url; },
    getContextHint: () => sheet.querySelector("#hotel-city").value.trim() || trip.destination || ""
  });

  sheet.querySelector("#hotel-img-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      imageUrl = await compressImageFile(file, 720, 0.72);
      imgInput.value = imageUrl;
      gqf.updatePreview(imageUrl);
      toast("Photo ready");
    } catch (err) {
      toast(err.message, true);
    }
  });

  sheet.querySelector("#hotel-cancel").addEventListener("click", closeActiveModal);

  sheet.querySelector("#hotel-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = sheet.querySelector("#hotel-name").value.trim();
    if (!name) {
      toast("Please enter a hotel name", true);
      return;
    }
    saveHotel({
      id: hotel?.id,
      name,
      city: sheet.querySelector("#hotel-city").value.trim(),
      confirmation: sheet.querySelector("#hotel-conf").value.trim(),
      checkIn: sheet.querySelector("#hotel-in").value,
      checkOut: sheet.querySelector("#hotel-out").value,
      cost: Number(sheet.querySelector("#hotel-cost").value) || 0,
      paid: sheet.querySelector("#hotel-paid").checked,
      mapLink: sheet.querySelector("#hotel-map").value.trim() || name,
      website: sheet.querySelector("#hotel-web").value.trim(),
      image: imageUrl,
      notes: sheet.querySelector("#hotel-notes").value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Hotel updated" : "Hotel added");
  });
}

/* =====================================================================
   FLIGHT / TRANSIT MODAL
   ===================================================================== */
function openFlightModal(trip, flight = null, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const isEditing = Boolean(flight);

  const sheet = showModal({
    title: isEditing ? "Edit Flight / Transit" : "Add Flight or Transit",
    bodyHtml: `
      <form id="flight-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label for="fl-dep">Departure *</label>
            <input id="fl-dep" class="control" required placeholder="e.g. ATL 9:30 AM" value="${esc(flight?.departure || "")}" />
          </div>
          <div class="field">
            <label for="fl-arr">Arrival *</label>
            <input id="fl-arr" class="control" required placeholder="e.g. HND 2:15 PM" value="${esc(flight?.arrival || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="fl-num">Flight / Train #</label>
            <input id="fl-num" class="control" placeholder="e.g. DL 295 or Shinkansen" value="${esc(flight?.flightNumber || "")}" />
          </div>
          <div class="field">
            <label for="fl-conf">Confirmation #</label>
            <input id="fl-conf" class="control" placeholder="e.g. H8K2PQ" value="${esc(flight?.confirmation || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="fl-date">Date</label>
            <input id="fl-date" type="date" class="control" value="${esc(flight?.date || "")}" />
          </div>
          <div class="field">
            <label for="fl-cost">Cost (${esc(trip.currency)})</label>
            <div class="row">
              <input id="fl-cost" type="number" min="0" step="1" class="control" placeholder="0" value="${flight?.cost ? esc(flight.cost) : ""}" />
              <label class="row small" style="white-space:nowrap; cursor:pointer;">
                <input id="fl-paid" type="checkbox" ${flight?.paid ? "checked" : ""} /> Paid
              </label>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="fl-notes">Notes</label>
          <textarea id="fl-notes" class="control" placeholder="Seat #, terminal, baggage allowance…">${esc(flight?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="fl-cancel">Cancel</button>
      <button type="submit" form="flight-form" class="btn btn-primary">${isEditing ? "Save" : "Add Transit"}</button>
    `
  });

  sheet.querySelector("#fl-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelector("#flight-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const departure = sheet.querySelector("#fl-dep").value.trim();
    const arrival = sheet.querySelector("#fl-arr").value.trim();
    if (!departure || !arrival) {
      toast("Please enter departure and arrival", true);
      return;
    }
    saveFlight({
      id: flight?.id,
      departure,
      arrival,
      date: sheet.querySelector("#fl-date").value,
      flightNumber: sheet.querySelector("#fl-num").value.trim(),
      confirmation: sheet.querySelector("#fl-conf").value.trim(),
      cost: Number(sheet.querySelector("#fl-cost").value) || 0,
      paid: sheet.querySelector("#fl-paid").checked,
      notes: sheet.querySelector("#fl-notes").value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Flight updated" : "Flight added");
  });
}

/* =====================================================================
   MAIN STAYS & FLIGHTS VIEW
   ===================================================================== */
export function renderStaysView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  const isEdit = state.ui.mode === "edit";

  container.innerHTML = `
    <div class="stack">
      <!-- HOTELS SECTION -->
      <section class="stack">
        <div class="row-between">
          <div>
            <h2 class="section-title">Hotels & Stays</h2>
            <p class="small muted">Tap any hotel photo to open directions in Google Maps.</p>
          </div>
          ${isEdit ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-hotel">+ Hotel</button>` : ""}
        </div>

        ${trip.hotels.length ? `
          <div class="stays-grid">
            ${trip.hotels.map(h => {
              const mapHref = buildMapUrl(h.mapLink || h.name, h.city || trip.destination);
              const webHref = sanitizeUrl(h.website);
              const dateRange = formatDateRange(h.checkIn, h.checkOut);
              return `
                <article class="card stay-card">
                  <a class="stay-photo-link" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps">
                    ${h.image
                      ? `<img src="${esc(h.image)}" alt="${esc(h.name)}" loading="lazy" />`
                      : `<div class="stay-photo-fallback">🏨</div>`
                    }
                    <span class="map-pin-badge" aria-hidden="true">📍</span>
                    ${h.city ? `<span class="stay-city-badge">${esc(h.city)}</span>` : ""}
                  </a>

                  <div class="stay-body">
                    <div class="row-between" style="align-items:flex-start;">
                      <h3 class="stay-name">${esc(h.name)}</h3>
                      ${h.cost > 0 ? `<span class="pill pill-accent">${esc(formatMoney(h.cost, trip.currency))}${h.paid ? " ✓" : ""}</span>` : ""}
                    </div>

                    <div class="stay-meta-row">
                      ${dateRange ? `<span class="small muted">📅 ${esc(dateRange)}</span>` : ""}
                      ${h.confirmation ? `<span class="pill">Conf: ${esc(h.confirmation)}</span>` : ""}
                    </div>

                    ${h.notes ? `<p class="small muted">${esc(h.notes)}</p>` : ""}

                    <div class="stop-links-row">
                      <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Maps</a>
                      ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Website</a>` : ""}
                    </div>

                    ${isEdit ? `
                      <div class="stop-edit-bar">
                        <button type="button" class="btn btn-soft btn-sm" data-edit-hotel="${esc(h.id)}">✎ Edit</button>
                        <button type="button" class="btn btn-danger btn-sm" data-delete-hotel="${esc(h.id)}">✕</button>
                      </div>
                    ` : ""}
                  </div>
                </article>
              `;
            }).join("")}
          </div>
        ` : `
          <div class="empty-state">
            <h3>No hotels added yet</h3>
            <p class="small">${isEdit ? "Tap + Hotel to add your stays and confirmation codes." : "Switch to Edit mode to add hotels."}</p>
          </div>
        `}
      </section>

      <!-- FLIGHTS & TRANSIT SECTION (Canva Travel Day Table style) -->
      <section class="stack" style="margin-top:8px;">
        <div class="row-between">
          <div>
            <h2 class="section-title">Flights & Transit</h2>
            <p class="small muted">Confirmations, departure/arrival times, and tickets.</p>
          </div>
          ${isEdit ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-flight">+ Flight</button>` : ""}
        </div>

        ${trip.flights.length ? `
          <div class="card schedule-card">
            <div class="schedule-table-wrap">
              <table class="schedule-table">
                <thead>
                  <tr>
                    <th>Departure</th>
                    <th>Arrival</th>
                    <th>Flight</th>
                    <th>Confirmation</th>
                  </tr>
                </thead>
                <tbody>
                  ${trip.flights.map(f => `
                    <tr>
                      <td>
                        <div class="sched-title">${esc(f.departure)}</div>
                        ${f.date ? `<div class="small muted">${esc(formatShortDate(f.date))}</div>` : ""}
                      </td>
                      <td>
                        <div class="sched-title">${esc(f.arrival)}</div>
                        ${f.notes ? `<div class="small muted">${esc(f.notes)}</div>` : ""}
                      </td>
                      <td>
                        <div>${esc(f.flightNumber || "—")}</div>
                        ${f.cost > 0 ? `<div class="sched-cost">${esc(formatMoney(f.cost, trip.currency))}${f.paid ? " ✓" : ""}</div>` : ""}
                      </td>
                      <td>
                        ${f.confirmation ? `<span class="pill">${esc(f.confirmation)}</span>` : `<span class="small muted">—</span>`}
                        ${isEdit ? `
                          <div class="row" style="margin-top:6px;">
                            <button type="button" class="btn btn-soft btn-sm" data-edit-flight="${esc(f.id)}">✎</button>
                            <button type="button" class="btn btn-danger btn-sm" data-delete-flight="${esc(f.id)}">✕</button>
                          </div>
                        ` : ""}
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        ` : `
          <div class="empty-state">
            <h3>No flights or trains yet</h3>
            <p class="small">${isEdit ? "Tap + Flight to add travel legs and confirmation codes." : "Switch to Edit mode to add flights or train bookings."}</p>
          </div>
        `}
      </section>
    </div>
  `;

  // Wire buttons
  container.querySelector("#btn-add-hotel")?.addEventListener("click", () => {
    openHotelModal(trip, null, modalApi);
  });

  container.querySelectorAll("[data-edit-hotel]").forEach(btn => {
    btn.addEventListener("click", () => {
      const h = trip.hotels.find(x => x.id === btn.dataset.editHotel);
      if (h) openHotelModal(trip, h, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-hotel]").forEach(btn => {
    btn.addEventListener("click", () => {
      const h = trip.hotels.find(x => x.id === btn.dataset.deleteHotel);
      if (h && confirm(`Delete "${h.name}"?`)) {
        deleteHotel(h.id);
        toast("Hotel deleted");
      }
    });
  });

  container.querySelector("#btn-add-flight")?.addEventListener("click", () => {
    openFlightModal(trip, null, modalApi);
  });

  container.querySelectorAll("[data-edit-flight]").forEach(btn => {
    btn.addEventListener("click", () => {
      const f = trip.flights.find(x => x.id === btn.dataset.editFlight);
      if (f) openFlightModal(trip, f, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-flight]").forEach(btn => {
    btn.addEventListener("click", () => {
      const f = trip.flights.find(x => x.id === btn.dataset.deleteFlight);
      if (f && confirm(`Delete flight "${f.flightNumber || f.departure}"?`)) {
        deleteFlight(f.id);
        toast("Flight deleted");
      }
    });
  });
}
