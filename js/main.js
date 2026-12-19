import {
  applyGateVisibility,
  bindCloudSync,
  getSyncSummary,
  lockDevice,
  unlockWithPassword
} from "./sync.js";
import {
  getActiveTrip,
  getState,
  initStore,
  setActiveTab,
  setMode,
  subscribe
} from "./store.js";
import { applyTripTheme } from "./themes.js";
import { esc, toast } from "./utils.js";
import { renderTripsView } from "./views/trips.js";
import { renderItineraryView } from "./views/itinerary.js";
import { renderPlacesView } from "./views/places.js";
import { renderStaysView } from "./views/stays.js";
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
   SYNC & DEVICE LOCK MODAL
   ===================================================================== */
function openSyncModal() {
  const sheet = showModal({
    title: "Sync & Security",
    bodyHtml: `
      <div class="stack">
        <p class="small muted">${esc(getSyncSummary())}</p>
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
  sheet.querySelector("#btn-sync-close")?.addEventListener("click", closeActiveModal);
  sheet.querySelector("#btn-lock-device")?.addEventListener("click", () => {
    closeActiveModal();
    lockDevice();
    toast("Device locked");
  });
}

const modalApi = { showModal, closeActiveModal };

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

  if (tab === "places") {
    renderPlacesView(viewRoot, state, trip, modalApi);
    return;
  }

  if (tab === "stays") {
    renderStaysView(viewRoot, state, trip, modalApi);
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

  // Sync status chip
  document.getElementById("sync-status-chip")?.addEventListener("click", openSyncModal);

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
