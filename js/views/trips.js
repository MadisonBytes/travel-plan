import {
  computeTripBudget,
  createTrip,
  deleteTrip,
  selectTrip,
  updateTrip
} from "../store.js";
import {
  THEME_PRESETS,
  getPresetBaseColors,
  getThemeDisplayName,
  getThemePreset,
  isDarkColor
} from "../themes.js";
import {
  compressImageFile,
  esc,
  formatDateRange,
  formatMoney,
  toast
} from "../utils.js";

const COVER_PRESETS = [
  { label: "Japan", url: "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1200&q=80" },
  { label: "Road Trip", url: "https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1200&q=80" },
  { label: "Beach", url: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80" },
  { label: "Mountains", url: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80" },
  { label: "Savanna", url: "https://images.unsplash.com/photo-1516426122078-c23e76319801?auto=format&fit=crop&w=1200&q=80" },
  { label: "City", url: "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1200&q=80" }
];

let searchTerm = "";

function buildDaysFromRange(startDate, endDate) {
  if (!startDate || !endDate) return null;
  const s = new Date(startDate + "T00:00:00");
  const e = new Date(endDate + "T00:00:00");
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
  const count = Math.min(30, Math.round((e - s) / 86400000) + 1);
  const days = [];
  for (let i = 0; i < count; i++) {
    const cur = new Date(s.getTime() + i * 86400000);
    const iso = cur.toISOString().slice(0, 10);
    days.push({ label: `Day ${i + 1}`, date: iso, stops: [] });
  }
  return days;
}

export function openTripModal(trip = null, { showModal, closeActiveModal }) {
  const isEditing = Boolean(trip);
  const hasCustomColors = Boolean(
    trip?.theme?.preset === "custom" ||
    trip?.theme?.accent ||
    trip?.theme?.bg ||
    trip?.theme?.surface
  );
  let lastPresetId = (trip?.theme?.preset && trip.theme.preset !== "custom")
    ? trip.theme.preset
    : "coastal-airy";
  let selectedPreset = hasCustomColors ? "custom" : lastPresetId;
  const initBase = getPresetBaseColors(lastPresetId);
  const initColors = {
    bg: trip?.theme?.bg || initBase.bg,
    surface: trip?.theme?.surface || initBase.surface,
    accent: trip?.theme?.accent || initBase.accent
  };
  let coverUrl = trip?.coverImage || COVER_PRESETS[2].url;

  const sheet = showModal({
    title: isEditing ? "Edit Trip & Theme" : "Create New Trip",
    bodyHtml: `
      <form id="trip-form" class="stack trip-modal-form">
        <div class="field">
          <label for="trip-title">Trip Name *</label>
          <input id="trip-title" class="control" required placeholder="e.g. Japan Autumn, Road Trip 2026" value="${esc(trip?.title || "")}" />
        </div>

        <div class="field">
          <label for="trip-dest">Destination / Route</label>
          <input id="trip-dest" class="control" placeholder="e.g. Tokyo • Hiroshima • Kyoto" value="${esc(trip?.destination || "")}" />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="trip-start">Start Date</label>
            <input id="trip-start" type="date" class="control" value="${esc(trip?.startDate || "")}" />
          </div>
          <div class="field">
            <label for="trip-end">End Date</label>
            <input id="trip-end" type="date" class="control" value="${esc(trip?.endDate || "")}" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="trip-budget">Budget Goal</label>
            <input id="trip-budget" type="number" min="0" step="10" class="control" placeholder="2000" value="${esc(trip?.budgetLimit || "")}" />
          </div>
          <div class="field">
            <label for="trip-currency">Currency</label>
            <select id="trip-currency" class="control">
              ${["USD", "EUR", "GBP", "JPY", "CAD", "AUD"].map(c =>
                `<option value="${c}" ${(trip?.currency || "USD") === c ? "selected" : ""}>${c}</option>`
              ).join("")}
            </select>
          </div>
        </div>

        <div class="field">
          <label>Cover Image</label>
          <div id="cover-preview" class="cover-preview-box" style="background-image:url('${esc(coverUrl)}')"></div>
          <div class="row" style="margin-top:6px; width:100%;">
            <input id="trip-cover-url" class="control" style="flex:1; min-width:0;" placeholder="Paste image URL…" value="${esc(coverUrl)}" />
            <label class="btn btn-ghost btn-sm" style="white-space:nowrap; cursor:pointer; flex-shrink:0;">
              Upload
              <input id="trip-cover-file" type="file" accept="image/*" class="hidden" />
            </label>
          </div>
          <div class="cover-presets-row">
            ${COVER_PRESETS.map(p => `
              <button type="button" class="pill cover-preset-btn" data-url="${esc(p.url)}">${esc(p.label)}</button>
            `).join("")}
          </div>
        </div>

        <div class="field">
          <label>Trip Theme</label>
          <div class="theme-grid">
            ${THEME_PRESETS.map(p => `
              <button type="button" class="theme-swatch-btn ${selectedPreset === p.id ? "active" : ""}" data-preset="${esc(p.id)}">
                <div class="swatch-dots">
                  ${p.swatch.map(c => `<span class="swatch-dot" style="background:${c}"></span>`).join("")}
                </div>
                <span class="swatch-name">${esc(p.name)}</span>
              </button>
            `).join("")}
          </div>

          <div class="theme-custom-card ${selectedPreset === "custom" ? "active" : ""}" id="theme-custom-card">
            <div class="theme-custom-head">
              <button type="button" class="theme-custom-select" id="btn-select-custom-theme">
                <div class="swatch-dots">
                  <span class="swatch-dot" id="custom-dot-bg" style="background:${esc(initColors.bg)}"></span>
                  <span class="swatch-dot" id="custom-dot-surface" style="background:${esc(initColors.surface)}"></span>
                  <span class="swatch-dot" id="custom-dot-accent" style="background:${esc(initColors.accent)}"></span>
                </div>
                <div class="theme-custom-titles">
                  <span class="swatch-name">Custom Theme</span>
                  <span class="small muted">Pick your own 3 colors</span>
                </div>
              </button>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-reset-custom-colors">Reset</button>
            </div>

            <div class="theme-custom-preview" id="theme-custom-preview">
              <div class="theme-preview-card" id="theme-preview-card">
                <span class="theme-preview-title" id="theme-preview-title">Day 1 Itinerary</span>
                <span class="theme-preview-pill" id="theme-preview-pill">Accent</span>
              </div>
            </div>

            <div class="theme-color-row">
              <label class="theme-color-tile" for="trip-custom-bg">
                <input id="trip-custom-bg" type="color" class="theme-color-picker" value="${esc(initColors.bg)}" />
                <span class="theme-color-label">Background</span>
                <span class="theme-color-hex" id="hex-custom-bg">${esc(initColors.bg.toUpperCase())}</span>
              </label>

              <label class="theme-color-tile" for="trip-custom-surface">
                <input id="trip-custom-surface" type="color" class="theme-color-picker" value="${esc(initColors.surface)}" />
                <span class="theme-color-label">Cards</span>
                <span class="theme-color-hex" id="hex-custom-surface">${esc(initColors.surface.toUpperCase())}</span>
              </label>

              <label class="theme-color-tile" for="trip-custom-accent">
                <input id="trip-custom-accent" type="color" class="theme-color-picker" value="${esc(initColors.accent)}" />
                <span class="theme-color-label">Accent</span>
                <span class="theme-color-hex" id="hex-custom-accent">${esc(initColors.accent.toUpperCase())}</span>
              </label>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="trip-layout">Default Day View</label>
          <select id="trip-layout" class="control">
            <option value="timeline" ${(trip?.dayLayout || "timeline") === "timeline" ? "selected" : ""}>Visual Route / Timeline</option>
            <option value="schedule" ${trip?.dayLayout === "schedule" ? "selected" : ""}>Compact Schedule Table</option>
          </select>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="trip-cancel">Cancel</button>
      <button type="submit" form="trip-form" class="btn btn-primary">${isEditing ? "Save Changes" : "Create Trip"}</button>
    `
  });

  const previewBox = sheet.querySelector("#cover-preview");
  const coverInput = sheet.querySelector("#trip-cover-url");
  const bgInput = sheet.querySelector("#trip-custom-bg");
  const surfaceInput = sheet.querySelector("#trip-custom-surface");
  const accentInput = sheet.querySelector("#trip-custom-accent");
  const customCard = sheet.querySelector("#theme-custom-card");

  const dotBg = sheet.querySelector("#custom-dot-bg");
  const dotSurface = sheet.querySelector("#custom-dot-surface");
  const dotAccent = sheet.querySelector("#custom-dot-accent");
  const hexBg = sheet.querySelector("#hex-custom-bg");
  const hexSurface = sheet.querySelector("#hex-custom-surface");
  const hexAccent = sheet.querySelector("#hex-custom-accent");
  const previewWrap = sheet.querySelector("#theme-custom-preview");
  const previewCard = sheet.querySelector("#theme-preview-card");
  const previewTitle = sheet.querySelector("#theme-preview-title");
  const previewPill = sheet.querySelector("#theme-preview-pill");

  const updateThemeSelectionUI = () => {
    sheet.querySelectorAll(".theme-swatch-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.preset === selectedPreset);
    });
    customCard.classList.toggle("active", selectedPreset === "custom");

    const bg = bgInput.value;
    const surface = surfaceInput.value;
    const accent = accentInput.value;

    dotBg.style.background = bg;
    dotSurface.style.background = surface;
    dotAccent.style.background = accent;
    hexBg.textContent = bg.toUpperCase();
    hexSurface.textContent = surface.toUpperCase();
    hexAccent.textContent = accent.toUpperCase();

    const surfaceDark = isDarkColor(surface);
    const accentDark = isDarkColor(accent);
    previewWrap.style.background = bg;
    previewCard.style.background = surface;
    previewCard.style.borderColor = surfaceDark ? "rgba(255,255,255,0.16)" : "rgba(18,28,38,0.12)";
    previewTitle.style.color = surfaceDark ? "#f4f6f9" : "#14202b";
    previewPill.style.background = accent;
    previewPill.style.color = accentDark ? "#ffffff" : "#111827";
  };

  updateThemeSelectionUI();

  const setCover = (url) => {
    coverUrl = url;
    coverInput.value = url;
    previewBox.style.backgroundImage = url ? `url('${url.replace(/'/g, "\\'")}')` : "none";
  };

  coverInput.addEventListener("input", () => setCover(coverInput.value.trim()));

  sheet.querySelectorAll(".cover-preset-btn").forEach(btn => {
    btn.addEventListener("click", () => setCover(btn.dataset.url));
  });

  sheet.querySelector("#trip-cover-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 960, 0.72);
      setCover(dataUrl);
      toast("Cover image ready");
    } catch (err) {
      toast(err.message, true);
    }
  });

  sheet.querySelectorAll(".theme-swatch-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedPreset = btn.dataset.preset;
      lastPresetId = selectedPreset;
      const base = getPresetBaseColors(selectedPreset);
      bgInput.value = base.bg;
      surfaceInput.value = base.surface;
      accentInput.value = base.accent;
      updateThemeSelectionUI();
    });
  });

  sheet.querySelector("#btn-select-custom-theme").addEventListener("click", () => {
    selectedPreset = "custom";
    updateThemeSelectionUI();
  });

  [bgInput, surfaceInput, accentInput].forEach(inp => {
    inp.addEventListener("input", () => {
      selectedPreset = "custom";
      updateThemeSelectionUI();
    });
  });

  sheet.querySelector("#btn-reset-custom-colors").addEventListener("click", () => {
    const base = getPresetBaseColors(lastPresetId);
    bgInput.value = base.bg;
    surfaceInput.value = base.surface;
    accentInput.value = base.accent;
    selectedPreset = lastPresetId;
    updateThemeSelectionUI();
    toast("Reset to preset colors");
  });

  sheet.querySelector("#trip-cancel").addEventListener("click", closeActiveModal);

  sheet.querySelector("#trip-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = sheet.querySelector("#trip-title").value.trim();
    if (!title) {
      toast("Please enter a trip name", true);
      return;
    }

    const startDate = sheet.querySelector("#trip-start").value;
    const endDate = sheet.querySelector("#trip-end").value;
    const isCustom = selectedPreset === "custom";
    const payload = {
      title,
      destination: sheet.querySelector("#trip-dest").value.trim(),
      startDate,
      endDate,
      budgetLimit: Number(sheet.querySelector("#trip-budget").value) || 0,
      currency: sheet.querySelector("#trip-currency").value,
      coverImage: coverUrl,
      dayLayout: sheet.querySelector("#trip-layout").value,
      theme: isCustom
        ? {
            preset: "custom",
            bg: bgInput.value,
            surface: surfaceInput.value,
            accent: accentInput.value
          }
        : {
            preset: selectedPreset,
            bg: "",
            surface: "",
            accent: ""
          }
    };

    if (isEditing) {
      updateTrip(trip.id, payload);
      toast("Trip updated");
    } else {
      const generatedDays = buildDaysFromRange(startDate, endDate);
      if (generatedDays) payload.days = generatedDays;
      createTrip(payload);
      toast(`Created "${title}"`);
    }
    closeActiveModal();
  });
}

/* =====================================================================
   MY TRIPS DASHBOARD VIEW
   ===================================================================== */
export function renderTripsView(container, state, modalApi) {
  const isEdit = state.ui.mode === "edit";
  const q = searchTerm.trim().toLowerCase();
  const filtered = state.trips.filter(t =>
    !q ||
    t.title.toLowerCase().includes(q) ||
    t.destination.toLowerCase().includes(q)
  );

  container.innerHTML = `
    <div class="stack">
      <div class="section-head">
        <div>
          <h2 class="section-title">My Trips</h2>
          <p class="small muted">Tap a trip to open its themed itinerary.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-new-trip">+ New Trip</button>
      </div>

      <div class="search-bar">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
        </svg>
        <input id="trips-search" type="search" placeholder="Search trips or destinations…" value="${esc(searchTerm)}" />
      </div>

      ${filtered.length ? `
        <div class="trips-grid">
          ${filtered.map(t => {
            const preset = getThemePreset(t.theme?.preset);
            const accent = t.theme?.accent || preset.vars["--accent"];
            const themeLabel = getThemeDisplayName(t.theme);
            const budget = computeTripBudget(t);
            const totalStops = t.days.reduce((sum, d) => sum + d.stops.length, 0);
            return `
              <article class="trip-card" data-open-trip="${esc(t.id)}">
                <div class="trip-card-media" style="background-image:url('${esc(t.coverImage || COVER_PRESETS[0].url)}')">
                  <div class="trip-card-scrim"></div>
                  <span class="trip-theme-dot" style="background:${esc(accent)}" title="${esc(themeLabel)}"></span>
                  ${isEdit ? `
                    <div class="trip-card-edit-actions">
                      <button type="button" class="trip-fab" data-edit-trip="${esc(t.id)}" title="Edit trip">✎</button>
                      ${state.trips.length > 1 ? `<button type="button" class="trip-fab danger" data-delete-trip="${esc(t.id)}" title="Delete trip">✕</button>` : ""}
                    </div>
                  ` : ""}
                  <div class="trip-card-overlay">
                    <h3>${esc(t.title)}</h3>
                    <p>${esc(t.destination || `${t.days.length} days`)}</p>
                  </div>
                </div>
                <div class="trip-card-meta">
                  <span class="small muted">${esc(formatDateRange(t.startDate, t.endDate))}</span>
                  <div class="row-between">
                    <span class="pill">${t.days.length}d • ${totalStops} stops</span>
                    <span class="pill" style="background:${esc(accent)}22; color:${esc(accent)}; border-color:transparent;">
                      ${esc(formatMoney(budget.estimated, t.currency))}
                    </span>
                  </div>
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <div class="empty-state">
          <h3>No matching trips</h3>
          <p class="small">Try another search or create a new trip.</p>
        </div>
      `}
    </div>
  `;

  container.querySelector("#btn-new-trip")?.addEventListener("click", () => {
    openTripModal(null, modalApi);
  });

  const searchInput = container.querySelector("#trips-search");
  searchInput?.addEventListener("input", () => {
    searchTerm = searchInput.value;
    renderTripsView(container, state, modalApi);
    const nextInput = container.querySelector("#trips-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(searchTerm.length, searchTerm.length);
    }
  });

  container.querySelectorAll("[data-open-trip]").forEach(card => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-edit-trip]") || e.target.closest("[data-delete-trip]")) return;
      selectTrip(card.dataset.openTrip, "itinerary");
    });
  });

  container.querySelectorAll("[data-edit-trip]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = state.trips.find(t => t.id === btn.dataset.editTrip);
      if (target) openTripModal(target, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-trip]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = state.trips.find(t => t.id === btn.dataset.deleteTrip);
      if (!target) return;
      if (confirm(`Delete "${target.title}"? This cannot be undone.`)) {
        deleteTrip(target.id);
        toast("Trip deleted");
      }
    });
  });
}

/* =====================================================================
   REUSABLE TRIP COVER HERO (USED AT TOP OF ITINERARY)
   ===================================================================== */
export function renderTripCoverHtml(trip, isEdit) {
  if (!trip) return "";
  const budget = computeTripBudget(trip);
  const totalStops = trip.days.reduce((sum, d) => sum + d.stops.length, 0);
  const todos = Array.isArray(trip.todos) ? trip.todos : [];
  const doneTodos = todos.filter(t => t.done).length;
  const cover = trip.coverImage || COVER_PRESETS[0].url;

  return `
    <section class="trip-hero" style="background-image:url('${esc(cover)}')">
      <div class="trip-hero-scrim"></div>
      ${isEdit ? `
        <button type="button" class="btn btn-sm trip-hero-edit-btn" id="btn-hero-edit-trip">
          ✎ Customize Trip &amp; Theme
        </button>
      ` : ""}
      <div class="trip-hero-content">
        <span class="trip-hero-dates">${esc(formatDateRange(trip.startDate, trip.endDate))}</span>
        <h2 class="trip-hero-title">${esc(trip.title)}</h2>
        ${trip.destination ? `<p class="trip-hero-dest">${esc(trip.destination)}</p>` : ""}
        <div class="trip-hero-stats">
          <span>${trip.days.length} ${trip.days.length === 1 ? "Day" : "Days"}</span>
          <span>${totalStops} ${totalStops === 1 ? "Stop" : "Stops"}</span>
          ${todos.length ? `<span>${doneTodos}/${todos.length} To-Dos</span>` : ""}
          <span>${esc(formatMoney(budget.estimated, trip.currency))}${budget.limit ? ` / ${esc(formatMoney(budget.limit, trip.currency))}` : ""}</span>
        </div>
      </div>
    </section>
  `;
}
