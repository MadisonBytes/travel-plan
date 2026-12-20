import {
  applyGateVisibility,
  bindCloudSync,
  getSyncSummary,
  lockDevice,
  unlockWithPassword
} from "./sync.js";
import {
  PERSON_COLORS,
  deletePerson,
  getActiveTrip,
  getPeople,
  getState,
  initStore,
  savePerson,
  setActiveTab,
  setMode,
  subscribe
} from "./store.js";
import { getGeminiKey, setGeminiKey } from "./ai.js";
import { applyTripTheme } from "./themes.js";
import { esc, toast } from "./utils.js";
import { renderTripsView } from "./views/trips.js";
import { focusStopDetail, renderItineraryView } from "./views/itinerary.js";
import { renderLocationsView } from "./views/locations.js";
import { renderTodoView } from "./views/todo.js";
import { renderBudgetView } from "./views/budget.js";

const viewRoot = document.getElementById("app-view");
const modalRoot = document.getElementById("modal-root");

/* =====================================================================
   MODAL HELPER (SHARED BY ALL VIEWS)
   ===================================================================== */
export function showModal({ title, bodyHtml, footerHtml = "" }) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="active-modal">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3>${esc(title)}</h3>
          <button type="button" class="icon-btn" id="close-active-modal" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
      </div>
    </div>
  `;
  document.body.classList.add("modal-open");

  const close = () => closeActiveModal();
  modalRoot.querySelector("#close-active-modal")?.addEventListener("click", close);
  modalRoot.querySelector("#active-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "active-modal") close();
  });
  return modalRoot.querySelector(".modal-sheet");
}

export function closeActiveModal() {
  modalRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
}

/* =====================================================================
   SETTINGS, GEMINI AI KEY & SYNC MODAL
   ===================================================================== */
export function openSettingsModal() {
  const currentKey = getGeminiKey();
  const sheet = showModal({
    title: "Settings & AI",
    bodyHtml: `
      <div class="stack">
        <div class="card stack" style="padding:14px; gap:10px;">
          <div class="row-between">
            <div>
              <strong>Google Gemini API Key</strong>
              <p class="small muted">Saved on this device for AI Auto-Fill when adding itinerary places.</p>
            </div>
            <span id="gemini-key-status" class="pill ${currentKey ? "pill-accent" : ""}">
              ${currentKey ? "Connected" : "Not set"}
            </span>
          </div>
          <div class="row">
            <input
              type="password"
              id="settings-gemini-key"
              class="control"
              placeholder="AIzaSy…"
              value="${esc(currentKey)}"
              autocomplete="off"
            />
            <button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-gemini-key" title="Show or hide key">Show</button>
          </div>
          <div class="row-between">
            <span class="small muted">Same key setup as Meal Prep.</span>
            <button type="button" class="btn btn-primary btn-sm" id="btn-save-gemini-key">Save Key</button>
          </div>
        </div>

        <div class="card stack" style="padding:14px; gap:8px;">
          <strong>Cloud Sync</strong>
          <p class="small muted">${esc(getSyncSummary())}</p>
        </div>

        <div class="row-between card" style="padding:12px;">
          <div>
            <strong>Lock this device</strong>
            <p class="small muted">Require password next time you open the app.</p>
          </div>
          <button type="button" class="btn btn-danger btn-sm" id="btn-lock-device">Lock</button>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-ghost" id="btn-sync-close">Done</button>`
  });

  const keyInput = sheet.querySelector("#settings-gemini-key");
  const statusPill = sheet.querySelector("#gemini-key-status");
  const toggleBtn = sheet.querySelector("#btn-toggle-gemini-key");

  toggleBtn?.addEventListener("click", () => {
    if (!keyInput) return;
    const isPw = keyInput.type === "password";
    keyInput.type = isPw ? "text" : "password";
    toggleBtn.textContent = isPw ? "Hide" : "Show";
  });

  const saveKey = () => {
    const val = (keyInput?.value || "").trim();
    setGeminiKey(val);
    if (statusPill) {
      statusPill.textContent = val ? "Connected" : "Not set";
      statusPill.classList.toggle("pill-accent", Boolean(val));
    }
    toast(val ? "Gemini API key saved" : "Gemini API key cleared");
  };

  sheet.querySelector("#btn-save-gemini-key")?.addEventListener("click", saveKey);
  keyInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveKey();
    }
  });

  sheet.querySelector("#btn-sync-close")?.addEventListener("click", closeActiveModal);
  sheet.querySelector("#btn-lock-device")?.addEventListener("click", () => {
    closeActiveModal();
    lockDevice();
    toast("Device locked");
  });
}

/* =====================================================================
   PEOPLE / TRAVELERS MODAL (NO SEPARATE SIGN-IN)
   ===================================================================== */
export function openPeopleModal({ onDone = null } = {}) {
  let newColor = PERSON_COLORS[getPeople().length % PERSON_COLORS.length];

  const renderPeopleBody = () => {
    const people = getPeople();
    const sheet = showModal({
      title: "Travelers / People",
      bodyHtml: `
        <div class="stack">
          <p class="small muted">
            Add people on your trips (no sign-in needed). You can assign specific people to itinerary stops, hotels, or flights.
          </p>

          ${people.length ? `
            <div class="stack" style="gap:8px;">
              ${people.map(p => `
                <div class="card person-row-card">
                  <span class="person-color-dot" style="background:${esc(p.color)};"></span>
                  <input
                    type="text"
                    class="control person-name-input"
                    data-person-name="${esc(p.id)}"
                    value="${esc(p.name)}"
                    placeholder="Name"
                  />
                  <input
                    type="color"
                    class="color-input"
                    data-person-color="${esc(p.id)}"
                    value="${esc(p.color)}"
                    title="Pick color"
                  />
                  <button type="button" class="btn btn-danger btn-sm" data-delete-person="${esc(p.id)}" title="Remove">✕</button>
                </div>
              `).join("")}
            </div>
          ` : `
            <div class="empty-state" style="padding:20px 14px;">
              <h3>No people added yet</h3>
              <p class="small">Add travelers below so you can tag who is doing each activity.</p>
            </div>
          `}

          <form id="add-person-form" class="card stack" style="padding:12px; gap:10px;">
            <strong class="small">Add a Person</strong>
            <div class="row">
              <input id="new-person-name" class="control" placeholder="e.g. Madison, Alex…" autocomplete="off" />
              <button type="submit" class="btn btn-primary btn-sm" style="white-space:nowrap;">+ Add</button>
            </div>
            <div class="person-color-picker">
              ${PERSON_COLORS.map(c => `
                <button
                  type="button"
                  class="person-swatch ${newColor === c ? "active" : ""}"
                  style="background:${c};"
                  data-pick-color="${c}"
                  aria-label="Color ${c}"
                ></button>
              `).join("")}
            </div>
          </form>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-primary" id="btn-people-done">Done</button>`
    });

    sheet.querySelectorAll("[data-person-name]").forEach(inp => {
      inp.addEventListener("change", () => {
        const val = inp.value.trim();
        if (!val) return;
        savePerson({ id: inp.dataset.personName, name: val });
        toast("Updated name");
      });
    });

    sheet.querySelectorAll("[data-person-color]").forEach(inp => {
      inp.addEventListener("change", () => {
        savePerson({ id: inp.dataset.personColor, color: inp.value });
        renderPeopleBody();
      });
    });

    sheet.querySelectorAll("[data-delete-person]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = getPeople().find(p => p.id === btn.dataset.deletePerson);
        if (target && confirm(`Remove "${target.name}"?`)) {
          deletePerson(target.id);
          toast(`Removed ${target.name}`);
          renderPeopleBody();
        }
      });
    });

    sheet.querySelectorAll("[data-pick-color]").forEach(btn => {
      btn.addEventListener("click", () => {
        newColor = btn.dataset.pickColor;
        sheet.querySelectorAll("[data-pick-color]").forEach(b => b.classList.toggle("active", b === btn));
      });
    });

    sheet.querySelector("#add-person-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = sheet.querySelector("#new-person-name");
      const name = (inp?.value || "").trim();
      if (!name) {
        toast("Enter a name first", true);
        return;
      }
      savePerson({ name, color: newColor });
      newColor = PERSON_COLORS[getPeople().length % PERSON_COLORS.length];
      toast(`Added ${name}`);
      renderPeopleBody();
    });

    sheet.querySelector("#btn-people-done")?.addEventListener("click", () => {
      closeActiveModal();
      if (typeof onDone === "function") onDone();
    });
  };

  renderPeopleBody();
}

const modalApi = {
  showModal,
  closeActiveModal,
  openSettingsModal,
  openPeopleModal,
  openStopDetail: focusStopDetail
};

function renderActiveView(state, trip) {
  const tab = state.ui.activeTab;

  if (tab === "trips") {
    renderTripsView(viewRoot, state, modalApi);
    return;
  }

  if (tab === "itinerary") {
    renderItineraryView(viewRoot, state, trip, modalApi);
    return;
  }

  if (tab === "map") {
    renderLocationsView(viewRoot, state, trip, modalApi);
    return;
  }

  if (tab === "todo") {
    renderTodoView(viewRoot, state, trip, modalApi);
    return;
  }

  renderBudgetView(viewRoot, state, trip, modalApi);
}

/* =====================================================================
   TOP-LEVEL RENDER LOOP
   ===================================================================== */
function render() {
  const state = getState();
  const trip = getActiveTrip();
  const tab = state.ui.activeTab;

  // Apply neutral light theme on Trips dashboard, or full trip theme inside a trip
  applyTripTheme(trip, { neutral: tab === "trips" });

  // Update topbar text
  const titleEl = document.getElementById("topbar-title");
  const subEl = document.getElementById("topbar-subtitle");
  if (tab === "trips") {
    titleEl.textContent = "My Trips";
    subEl.textContent = `${state.trips.length} ${state.trips.length === 1 ? "trip" : "trips"}`;
  } else if (trip) {
    titleEl.textContent = trip.title;
    subEl.textContent = trip.destination || `${trip.days.length} day(s)`;
  }

  // Update People badge
  const peopleCount = (state.people || []).length;
  const badge = document.getElementById("people-count-badge");
  if (badge) {
    badge.textContent = String(peopleCount);
    badge.classList.toggle("hidden", peopleCount === 0);
  }

  // Update Edit / Preview toggle
  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mode === state.ui.mode);
  });

  // Update Bottom Nav active state
  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });

  renderActiveView(state, trip);
}

/* =====================================================================
   EVENT WIRING & BOOTSTRAP
   ===================================================================== */
function bindEvents() {
  // Password gate
  const gateForm = document.getElementById("password-gate-form");
  const gateInput = document.getElementById("gate-password-input");
  const gateErr = document.getElementById("gate-password-error");
  const togglePw = document.getElementById("toggle-password-visibility");

  togglePw?.addEventListener("click", () => {
    if (!gateInput) return;
    gateInput.type = gateInput.type === "password" ? "text" : "password";
  });

  gateForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const ok = unlockWithPassword(gateInput?.value || "");
    if (!ok) {
      if (gateErr) {
        gateErr.textContent = "Please enter the correct password.";
        gateErr.classList.remove("hidden");
      }
      return;
    }
    if (gateErr) gateErr.classList.add("hidden");
    if (gateInput) gateInput.value = "";
  });

  // Topbar brand -> Trips home
  document.getElementById("topbar-brand-btn")?.addEventListener("click", () => {
    setActiveTab("trips");
  });

  // Mode toggle
  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  // Bottom nav
  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });

  // People button
  document.getElementById("people-btn")?.addEventListener("click", () => openPeopleModal());

  // Sync / Settings status chip
  document.getElementById("sync-status-chip")?.addEventListener("click", openSettingsModal);

  // Close modal with Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("modal-open")) {
      closeActiveModal();
    }
  });

  // Hide broken external images gracefully instead of showing broken-icon boxes
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img && img.tagName === "IMG" && !img.dataset.fallbackApplied) {
      img.dataset.fallbackApplied = "1";
      img.style.display = "none";
    }
  }, true);
}

subscribe(render);
bindEvents();
initStore();
applyGateVisibility();
bindCloudSync();

// Register lightweight offline service worker (works on GitLab Pages HTTPS & localhost)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
