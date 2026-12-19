import {
  applyGateVisibility,
  bindCloudSync,
  getActiveCity,
  getActiveDay,
  getSyncSummary,
  isPasswordUnlocked,
  loadLocalState,
  lockDevice,
  persist,
  setOnStateChange,
  state,
  unlockWithPassword
} from "./state.js";
import {
  buildMapUrl,
  closeModal,
  esc,
  generateId,
  openModal,
  sanitizeUrl,
  toast
} from "./utils.js";

/* =====================================================================
   RENDERING
   ===================================================================== */
function renderAll() {
  renderCities();
  renderHotel();
  renderDays();
  renderActivities();
}

function renderCities() {
  const select = document.getElementById("city-select");
  const subtitle = document.getElementById("header-subtitle");
  const deleteBtn = document.getElementById("btn-delete-city");
  const activeCity = getActiveCity();

  select.innerHTML = state.cities
    .map(c => `<option value="${esc(c.id)}" ${c.id === activeCity.id ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");

  if (subtitle) subtitle.textContent = `${activeCity.name} • Daily itinerary`;
  if (deleteBtn) deleteBtn.disabled = state.cities.length <= 1;
}

function renderHotel() {
  const container = document.getElementById("hotel-card");
  const city = getActiveCity();
  const hotel = city.hotel || {};
  const mapUrl = buildMapUrl(hotel.mapLink, city.name);
  const webUrl = sanitizeUrl(hotel.website);

  if (!hotel.name && !hotel.mapLink && !hotel.website && !hotel.notes) {
    container.innerHTML = `
      <div class="hotel-header">
        <div>
          <div class="card-eyebrow">Where You're Staying</div>
          <p class="hotel-notes" style="margin-top:4px; color:var(--text-muted);">No hotel added for ${esc(city.name)} yet.</p>
        </div>
        <button type="button" id="btn-edit-hotel" class="btn btn-sm btn-tint-teal">+ Add Hotel</button>
      </div>
    `;
  } else {
    container.innerHTML = `
      <div class="hotel-header">
        <div>
          <div class="card-eyebrow">Where You're Staying</div>
          <h3 class="hotel-name">${esc(hotel.name || "Hotel")}</h3>
        </div>
        <button type="button" id="btn-edit-hotel" class="btn btn-sm">Edit</button>
      </div>
      ${hotel.notes ? `<p class="hotel-notes">${esc(hotel.notes)}</p>` : ""}
      ${(mapUrl || webUrl) ? `
        <div class="link-row">
          ${mapUrl ? `<a class="btn btn-sm btn-tint-teal" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer">Directions</a>` : ""}
          ${webUrl ? `<a class="btn btn-sm" href="${esc(webUrl)}" target="_blank" rel="noopener noreferrer">Website</a>` : ""}
        </div>
      ` : ""}
    `;
  }

  document.getElementById("btn-edit-hotel")?.addEventListener("click", openHotelModal);
}

function renderDays() {
  const bar = document.getElementById("day-bar");
  const city = getActiveCity();
  const activeDay = getActiveDay();

  const pills = city.days.map(d => `
    <button type="button" class="day-pill ${d.id === activeDay.id ? "active" : ""}" data-day-id="${esc(d.id)}">
      ${esc(d.label)}
    </button>
  `).join("");

  bar.innerHTML = `${pills}<button type="button" id="btn-add-day" class="day-pill">+ Day</button>`;

  bar.querySelectorAll("[data-day-id]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.activeDayId = btn.dataset.dayId;
      persist();
      renderDays();
      renderActivities();
    });
  });

  document.getElementById("btn-add-day")?.addEventListener("click", () => {
    const nextNum = city.days.length + 1;
    const newDay = { id: generateId("day"), label: `Day ${nextNum}`, activities: [] };
    city.days.push(newDay);
    state.activeDayId = newDay.id;
    persist();
    renderDays();
    renderActivities();
    toast(`Added ${newDay.label}`);
  });
}

function renderActivities() {
  const heading = document.getElementById("day-heading");
  const list = document.getElementById("activity-list");
  const city = getActiveCity();
  const day = getActiveDay();

  if (heading) heading.textContent = `${day.label} — ${city.name}`;

  if (!day.activities.length) {
    list.innerHTML = `
      <div class="ios-card empty-state">
        <p>No activities planned for ${esc(day.label)} yet.</p>
        <button type="button" id="btn-empty-add" class="btn btn-blue">+ Add First Activity</button>
      </div>
    `;
    document.getElementById("btn-empty-add")?.addEventListener("click", () => openActivityModal());
    return;
  }

  list.innerHTML = day.activities.map(act => {
    const mapUrl = buildMapUrl(act.mapLink, city.name);
    const webUrl = sanitizeUrl(act.website);
    return `
      <article class="ios-card activity-card">
        <div class="activity-top">
          <div class="activity-main">
            ${act.time ? `<span class="activity-time">${esc(act.time)}</span>` : ""}
            <h3 class="activity-title">${esc(act.title)}</h3>
            ${act.notes ? `<p class="activity-notes">${esc(act.notes)}</p>` : ""}
          </div>
          <button type="button" class="btn btn-sm btn-ghost" data-edit-activity="${esc(act.id)}">Edit</button>
        </div>
        ${(mapUrl || webUrl) ? `
          <div class="link-row">
            ${mapUrl ? `<a class="btn btn-sm btn-tint-blue" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer">Directions</a>` : ""}
            ${webUrl ? `<a class="btn btn-sm" href="${esc(webUrl)}" target="_blank" rel="noopener noreferrer">Website</a>` : ""}
          </div>
        ` : ""}
      </article>
    `;
  }).join("");

  list.querySelectorAll("[data-edit-activity]").forEach(btn => {
    btn.addEventListener("click", () => openActivityModal(btn.dataset.editActivity));
  });
}

/* =====================================================================
   MODALS & FORM HANDLERS
   ===================================================================== */
function openHotelModal() {
  const hotel = getActiveCity().hotel || {};
  document.getElementById("hotel-name-input").value = hotel.name || "";
  document.getElementById("hotel-map-input").value = hotel.mapLink || "";
  document.getElementById("hotel-web-input").value = hotel.website || "";
  document.getElementById("hotel-notes-input").value = hotel.notes || "";
  openModal("hotel-modal");
}

function openActivityModal(activityId = null) {
  const day = getActiveDay();
  const existing = activityId ? day.activities.find(a => a.id === activityId) : null;

  document.getElementById("activity-modal-title").textContent = existing ? "Edit Activity" : "Add Activity";
  document.getElementById("activity-id-input").value = existing ? existing.id : "";
  document.getElementById("activity-title-input").value = existing?.title || "";
  document.getElementById("activity-time-input").value = existing?.time || "";
  document.getElementById("activity-map-input").value = existing?.mapLink || "";
  document.getElementById("activity-web-input").value = existing?.website || "";
  document.getElementById("activity-notes-input").value = existing?.notes || "";
  document.getElementById("btn-delete-activity").classList.toggle("hidden", !existing);

  openModal("activity-modal");
  document.getElementById("activity-title-input").focus();
}

function wireEvents() {
  // Password gate
  const gateForm = document.getElementById("password-gate-form");
  const gateInput = document.getElementById("gate-password-input");
  const gateError = document.getElementById("gate-password-error");
  const togglePwdBtn = document.getElementById("toggle-password-visibility");

  togglePwdBtn?.addEventListener("click", () => {
    if (!gateInput) return;
    const showing = gateInput.type === "text";
    gateInput.type = showing ? "password" : "text";
    togglePwdBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
    togglePwdBtn.setAttribute("title", showing ? "Show password" : "Hide password");
  });

  gateInput?.addEventListener("input", () => {
    gateError?.classList.add("hidden");
  });

  gateForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = (gateInput?.value || "").trim();
    const ok = unlockWithPassword(raw);
    if (!ok) {
      if (gateError) {
        gateError.textContent = raw ? "Incorrect password. Please try again." : "Please enter your password.";
        gateError.classList.remove("hidden");
      }
      gateForm.classList.remove("shake");
      void gateForm.offsetWidth;
      gateForm.classList.add("shake");
      gateInput?.focus();
      gateInput?.select();
      return;
    }
    if (gateError) gateError.classList.add("hidden");
    if (gateInput) {
      gateInput.value = "";
      gateInput.type = "password";
    }
  });

  document.getElementById("btn-lock-device")?.addEventListener("click", () => {
    closeModal("sync-modal");
    lockDevice();
  });

  // City selection
  document.getElementById("city-select").addEventListener("change", (e) => {
    state.activeCityId = e.target.value;
    const city = getActiveCity();
    state.activeDayId = city.days[0].id;
    persist();
    renderAll();
  });

  // Add city
  document.getElementById("btn-add-city").addEventListener("click", () => {
    document.getElementById("city-name-input").value = "";
    openModal("city-modal");
    document.getElementById("city-name-input").focus();
  });

  document.getElementById("city-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("city-name-input").value.trim();
    if (!name) return;
    const dayId = generateId("day");
    const newCity = {
      id: generateId("city"),
      name,
      hotel: { name: "", mapLink: "", website: "", notes: "" },
      days: [{ id: dayId, label: "Day 1", activities: [] }]
    };
    state.cities.push(newCity);
    state.activeCityId = newCity.id;
    state.activeDayId = dayId;
    persist();
    closeModal("city-modal");
    renderAll();
    toast(`Added ${name}`);
  });

  // Delete city
  document.getElementById("btn-delete-city").addEventListener("click", () => {
    if (state.cities.length <= 1) return;
    const city = getActiveCity();
    if (!confirm(`Delete ${city.name} and its itinerary?`)) return;
    state.cities = state.cities.filter(c => c.id !== city.id);
    state.activeCityId = state.cities[0].id;
    state.activeDayId = state.cities[0].days[0].id;
    persist();
    renderAll();
    toast(`Deleted ${city.name}`);
  });

  // Save hotel
  document.getElementById("hotel-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const city = getActiveCity();
    city.hotel = {
      name: document.getElementById("hotel-name-input").value.trim(),
      mapLink: document.getElementById("hotel-map-input").value.trim(),
      website: document.getElementById("hotel-web-input").value.trim(),
      notes: document.getElementById("hotel-notes-input").value.trim()
    };
    persist();
    closeModal("hotel-modal");
    renderHotel();
    toast("Hotel saved");
  });

  // Add / Edit activity
  document.getElementById("btn-add-activity").addEventListener("click", () => openActivityModal());

  document.getElementById("activity-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const day = getActiveDay();
    const id = document.getElementById("activity-id-input").value;
    const record = {
      id: id || generateId("act"),
      title: document.getElementById("activity-title-input").value.trim(),
      time: document.getElementById("activity-time-input").value.trim(),
      mapLink: document.getElementById("activity-map-input").value.trim(),
      website: document.getElementById("activity-web-input").value.trim(),
      notes: document.getElementById("activity-notes-input").value.trim()
    };
    if (!record.title) return;

    if (id) {
      const idx = day.activities.findIndex(a => a.id === id);
      if (idx !== -1) day.activities[idx] = record;
    } else {
      day.activities.push(record);
    }

    persist();
    closeModal("activity-modal");
    renderActivities();
    toast(id ? "Activity updated" : "Activity added");
  });

  // Delete activity
  document.getElementById("btn-delete-activity").addEventListener("click", () => {
    const id = document.getElementById("activity-id-input").value;
    if (!id) return;
    const day = getActiveDay();
    day.activities = day.activities.filter(a => a.id !== id);
    persist();
    closeModal("activity-modal");
    renderActivities();
    toast("Activity deleted");
  });

  // Sync status modal
  document.getElementById("sync-status-chip").addEventListener("click", () => {
    document.getElementById("sync-modal-desc").textContent = getSyncSummary();
    openModal("sync-modal");
  });

  document.getElementById("btn-retry-sync").addEventListener("click", async () => {
    const ok = await bindCloudSync();
    document.getElementById("sync-modal-desc").textContent = getSyncSummary();
    toast(ok ? "Synced with Firestore" : "Still in local mode", !ok);
  });

  // Modal close buttons & backdrop click
  document.querySelectorAll("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach(m => closeModal(m.id));
    }
  });
}

/* =====================================================================
   INIT
   ===================================================================== */
setOnStateChange(renderAll);
applyGateVisibility();
loadLocalState();
wireEvents();
renderAll();
if (isPasswordUnlocked()) {
  bindCloudSync();
}
