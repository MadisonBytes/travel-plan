import {
  deleteFlight,
  deleteHotel,
  getPeople,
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

function renderPeoplePickerHtml(selectedIds = [], idPrefix = "ppl") {
  const people = getPeople();
  return `
    <div class="field">
      <div class="row-between">
        <label>Assigned People (optional — empty = Everyone)</label>
        <button type="button" class="btn btn-ghost btn-sm" id="${esc(idPrefix)}-manage-people" style="padding:3px 8px; font-size:11.5px;">+ People</button>
      </div>
      ${people.length ? `
        <div class="people-picker-row" id="${esc(idPrefix)}-people-picker">
          ${people.map(p => {
            const active = selectedIds.includes(p.id);
            return `
              <button
                type="button"
                class="person-chip ${active ? "active" : ""}"
                style="--person-color:${esc(p.color)};"
                data-toggle-person="${esc(p.id)}"
              >
                <span class="person-dot"></span>${esc(p.name)}
              </button>
            `;
          }).join("")}
        </div>
      ` : `<p class="small muted">No travelers added yet. Tap "+ People" to add travelers.</p>`}
    </div>
  `;
}

/* =====================================================================
   HOTEL MODAL (SHARED BY STAYS & ITINERARY)
   ===================================================================== */
export function openHotelModal(trip, hotel = null, modalApi, { defaultDay = null } = {}) {
  const { showModal, closeActiveModal, openPeopleModal } = modalApi;
  const isEditing = Boolean(hotel);
  let imageUrl = hotel?.image || "";

  const initialDayIds = isEditing
    ? [...(hotel.dayIds || [])]
    : (defaultDay ? [defaultDay.id] : []);
  const selectedDayIds = new Set(initialDayIds);
  const selectedPeopleIds = new Set(hotel?.peopleIds || []);

  const defaultCheckIn = hotel?.checkIn || (!isEditing && defaultDay?.date ? defaultDay.date : "");
  const defaultCity = hotel?.city || (!isEditing && defaultDay?.city ? defaultDay.city : "");

  const sheet = showModal({
    title: isEditing ? "Edit Hotel / Stay" : "Add Hotel / Stay",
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
            <input id="hotel-city" class="control" placeholder="e.g. Hiroshima" value="${esc(defaultCity)}" />
          </div>
          <div class="field">
            <label for="hotel-conf">Confirmation #</label>
            <input id="hotel-conf" class="control" placeholder="e.g. HTL-84920" value="${esc(hotel?.confirmation || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="hotel-in">Check-in Date</label>
            <input id="hotel-in" type="date" class="control" value="${esc(defaultCheckIn)}" />
          </div>
          <div class="field">
            <label for="hotel-out">Check-out Date</label>
            <input id="hotel-out" type="date" class="control" value="${esc(hotel?.checkOut || "")}" />
          </div>
        </div>

        <div class="field">
          <label>Itinerary Days Covered (tap multiple for multi-day stays)</label>
          <div class="day-check-row" id="hotel-days-picker">
            ${trip.days.map(d => `
              <button
                type="button"
                class="day-check-chip ${selectedDayIds.has(d.id) ? "active" : ""}"
                data-toggle-day="${esc(d.id)}"
              >
                ${esc(d.label)}${d.city ? ` · ${esc(d.city)}` : ""}
              </button>
            `).join("")}
          </div>
        </div>

        ${renderPeoplePickerHtml([...selectedPeopleIds], "hotel")}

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
      ${isEditing ? `<button type="button" class="btn btn-danger" id="hotel-delete" style="margin-right:auto;">Delete</button>` : ""}
      <button type="button" class="btn btn-ghost" id="hotel-cancel">Cancel</button>
      <button type="submit" form="hotel-form" class="btn btn-primary">${isEditing ? "Save Hotel" : "Add Hotel"}</button>
    `
  });

  const syncDayChipsFromDates = () => {
    const checkIn = sheet.querySelector("#hotel-in").value;
    const checkOut = sheet.querySelector("#hotel-out").value;
    if (!checkIn) return;
    trip.days.forEach(d => {
      if (!d.date) return;
      const inRange = checkOut && checkOut >= checkIn
        ? (d.date >= checkIn && d.date <= checkOut)
        : d.date === checkIn;
      if (inRange) selectedDayIds.add(d.id);
    });
    sheet.querySelectorAll("[data-toggle-day]").forEach(btn => {
      btn.classList.toggle("active", selectedDayIds.has(btn.dataset.toggleDay));
    });
  };

  sheet.querySelector("#hotel-in").addEventListener("change", syncDayChipsFromDates);
  sheet.querySelector("#hotel-out").addEventListener("change", syncDayChipsFromDates);

  sheet.querySelectorAll("[data-toggle-day]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.toggleDay;
      if (selectedDayIds.has(id)) selectedDayIds.delete(id);
      else selectedDayIds.add(id);
      btn.classList.toggle("active", selectedDayIds.has(id));
    });
  });

  sheet.querySelectorAll("[data-toggle-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.togglePerson;
      if (selectedPeopleIds.has(id)) selectedPeopleIds.delete(id);
      else selectedPeopleIds.add(id);
      btn.classList.toggle("active", selectedPeopleIds.has(id));
    });
  });

  sheet.querySelector("#hotel-manage-people")?.addEventListener("click", () => {
    openPeopleModal?.({ onDone: () => openHotelModal(trip, hotel, modalApi, { defaultDay }) });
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
  sheet.querySelector("#hotel-delete")?.addEventListener("click", () => {
    if (confirm(`Delete "${hotel.name}"?`)) {
      deleteHotel(hotel.id);
      closeActiveModal();
      toast("Hotel deleted");
    }
  });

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
      dayIds: [...selectedDayIds],
      peopleIds: [...selectedPeopleIds],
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
   FLIGHT / TRANSIT MODAL (SHARED BY STAYS & ITINERARY)
   ===================================================================== */
export function openFlightModal(trip, flight = null, modalApi, { defaultDay = null } = {}) {
  const { showModal, closeActiveModal, openPeopleModal } = modalApi;
  const isEditing = Boolean(flight);
  const selectedDayId = flight?.dayId || (!isEditing && defaultDay ? defaultDay.id : "");
  const defaultDate = flight?.date || (!isEditing && defaultDay?.date ? defaultDay.date : "");
  const selectedPeopleIds = new Set(flight?.peopleIds || []);

  const sheet = showModal({
    title: isEditing ? "Edit Flight / Transit" : "Add Flight or Transit",
    bodyHtml: `
      <form id="flight-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label for="fl-day">Itinerary Day</label>
            <select id="fl-day" class="control">
              <option value="">Match by date only</option>
              ${trip.days.map(d => `
                <option value="${esc(d.id)}" ${selectedDayId === d.id ? "selected" : ""}>
                  ${esc(d.label)}${d.title ? ` — ${esc(d.title)}` : ""}${d.date ? ` (${esc(formatShortDate(d.date))})` : ""}
                </option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="fl-date">Date</label>
            <input id="fl-date" type="date" class="control" value="${esc(defaultDate)}" />
          </div>
        </div>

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

        ${renderPeoplePickerHtml([...selectedPeopleIds], "fl")}

        <div class="field">
          <label for="fl-cost">Cost (${esc(trip.currency)})</label>
          <div class="row">
            <input id="fl-cost" type="number" min="0" step="1" class="control" placeholder="0" value="${flight?.cost ? esc(flight.cost) : ""}" />
            <label class="row small" style="white-space:nowrap; cursor:pointer;">
              <input id="fl-paid" type="checkbox" ${flight?.paid ? "checked" : ""} /> Paid
            </label>
          </div>
        </div>

        <div class="field">
          <label for="fl-notes">Notes</label>
          <textarea id="fl-notes" class="control" placeholder="Seat #, terminal, baggage allowance…">${esc(flight?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      ${isEditing ? `<button type="button" class="btn btn-danger" id="fl-delete" style="margin-right:auto;">Delete</button>` : ""}
      <button type="button" class="btn btn-ghost" id="fl-cancel">Cancel</button>
      <button type="submit" form="flight-form" class="btn btn-primary">${isEditing ? "Save" : "Add Flight"}</button>
    `
  });

  sheet.querySelector("#fl-day").addEventListener("change", (e) => {
    const chosen = trip.days.find(d => d.id === e.target.value);
    const dateInput = sheet.querySelector("#fl-date");
    if (chosen?.date && dateInput && !dateInput.value) {
      dateInput.value = chosen.date;
    }
  });

  sheet.querySelectorAll("[data-toggle-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.togglePerson;
      if (selectedPeopleIds.has(id)) selectedPeopleIds.delete(id);
      else selectedPeopleIds.add(id);
      btn.classList.toggle("active", selectedPeopleIds.has(id));
    });
  });

  sheet.querySelector("#fl-manage-people")?.addEventListener("click", () => {
    openPeopleModal?.({ onDone: () => openFlightModal(trip, flight, modalApi, { defaultDay }) });
  });

  sheet.querySelector("#fl-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelector("#fl-delete")?.addEventListener("click", () => {
    if (confirm(`Delete flight "${flight.flightNumber || flight.departure}"?`)) {
      deleteFlight(flight.id);
      closeActiveModal();
      toast("Flight deleted");
    }
  });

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
      dayId: sheet.querySelector("#fl-day").value,
      departure,
      arrival,
      date: sheet.querySelector("#fl-date").value,
      flightNumber: sheet.querySelector("#fl-num").value.trim(),
      confirmation: sheet.querySelector("#fl-conf").value.trim(),
      peopleIds: [...selectedPeopleIds],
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
            <p class="small muted">All stays across your trip (also shown on matching Itinerary days).</p>
          </div>
          ${isEdit ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-hotel">+ Hotel</button>` : ""}
        </div>

        ${trip.hotels.length ? `
          <div class="stays-grid">
            ${trip.hotels.map(h => {
              const mapHref = buildMapUrl(h.mapLink || h.name, h.city || trip.destination);
              const webHref = sanitizeUrl(h.website);
              const dateRange = formatDateRange(h.checkIn, h.checkOut);
              const dayLabels = (h.dayIds || [])
                .map(id => trip.days.find(d => d.id === id)?.label)
                .filter(Boolean);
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
                      ${dateRange && dateRange !== "Dates TBD" ? `<span class="small muted">📅 ${esc(dateRange)}</span>` : ""}
                      ${dayLabels.length ? `<span class="pill">${esc(dayLabels.join(", "))}</span>` : ""}
                      ${h.confirmation ? `<span class="pill">Conf: ${esc(h.confirmation)}</span>` : ""}
                    </div>

                    ${renderPeopleBadgesHtml(h.peopleIds)}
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

      <!-- FLIGHTS & TRANSIT SECTION -->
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
                  ${trip.flights.map(f => {
                    const linkedDay = trip.days.find(d => d.id === f.dayId);
                    return `
                      <tr>
                        <td>
                          <div class="sched-title">${esc(f.departure)}</div>
                          <div class="small muted">
                            ${esc([linkedDay?.label, f.date ? formatShortDate(f.date) : ""].filter(Boolean).join(" • "))}
                          </div>
                          ${renderPeopleBadgesHtml(f.peopleIds)}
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
                    `;
                  }).join("")}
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
