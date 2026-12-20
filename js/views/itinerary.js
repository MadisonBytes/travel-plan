import {
  PERSON_COLORS,
  TODO_CATEGORIES,
  addDay,
  addHotelToDay,
  addStopComment,
  copyHotelStopToDay,
  deleteDay,
  deleteFlight,
  deleteStop,
  deleteStopComment,
  deleteTodo,
  ensureNextDay,
  getActiveDay,
  getFlightsForDay,
  getHotelsForDay,
  getPeople,
  getTodosForStop,
  moveStop,
  savePerson,
  saveStop,
  saveTodo,
  selectDay,
  setActiveTab,
  syncStopTodos,
  toggleStopPerson,
  toggleStopStar,
  toggleTodo,
  transferStopsToDay,
  updateDay
} from "../store.js";
import { autofillStopWithAI, getGeminiKey } from "../ai.js";
import {
  buildMapUrl,
  compressImageFile,
  esc,
  formatDateRange,
  formatMoney,
  formatShortDate,
  parseTimeToMinutes,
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
  { id: "flight", label: "Flight", icon: "✈️" },
  { id: "shopping", label: "Shopping", icon: "🛍️" },
  { id: "hotel", label: "Stay / Hotel", icon: "🏨" }
];

let activeDetailStop = null; // { tripId, dayId, stopId } | null
let showInlineAddPerson = false;
let inlinePersonColor = PERSON_COLORS[0];
let newNoteRating = 0;
let newNoteAuthorId = "";
let detailTodoCategory = "tickets";

export function focusStopDetail(tripId, dayId, stopId) {
  activeDetailStop = { tripId, dayId, stopId };
  showInlineAddPerson = false;
  newNoteRating = 0;
  selectDay(dayId);
  setActiveTab("itinerary");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function formatCommentDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function renderStarsDisplay(rating) {
  if (!rating || rating < 1) return "";
  const filled = "★".repeat(Math.min(5, rating));
  const empty = "☆".repeat(Math.max(0, 5 - rating));
  return `<span class="review-stars-display" aria-label="${rating} out of 5 stars">${filled}<span class="review-stars-empty">${empty}</span></span>`;
}

function getCatMeta(id) {
  return STOP_CATEGORIES.find(c => c.id === id) || null;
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

export function openStopModal(trip, day, stop = null, modalApi, { defaultAsIdea = false, focusTime = false, defaultCategory = "" } = {}) {
  const { showModal, closeActiveModal, openSettingsModal, openPeopleModal } = modalApi;
  const isEditing = Boolean(stop);
  const initialCategory = isEditing ? (stop?.category || "") : defaultCategory;
  let imageUrl = stop?.image || "";
  let isStarred = isEditing ? Boolean(stop?.starred) : !defaultAsIdea && false;
  const selectedPeopleIds = new Set(stop?.peopleIds || []);
  let preAutofillSnapshot = null;
  let linkedTodos = stop
    ? getTodosForStop(trip, stop.id).map(t => ({
        id: t.id,
        title: t.title,
        category: t.category || "tickets",
        priority: t.priority === "high" ? "high" : "normal",
        dueDate: t.dueDate || "",
        notes: t.notes || "",
        done: Boolean(t.done),
        fromAI: false
      }))
    : [];

  const people = getPeople();
  const hasGeminiKey = Boolean(getGeminiKey());

  const sheet = showModal({
    title: isEditing ? "Edit Stop" : (defaultAsIdea ? `Add Idea to ${day.label}` : `Add Stop to ${day.label}`),
    bodyHtml: `
      <form id="stop-form" class="stack">
        ${renderGoogleQuickFillHtml({ idPrefix: "stop-gqf" })}

        <!-- AI Auto-Fill Bar -->
        <div class="ai-fill-bar">
          <div style="min-width:0; flex:1;">
            <strong class="small" style="display:block;">✦ Gemini AI Auto-Fill</strong>
            <span id="ai-fill-hint" class="small muted">
              ${hasGeminiKey
                ? "Type a place name or rough idea below, then let AI fill details & any needed to-dos."
                : "Add your Gemini API key in Settings to auto-fill stop details & to-dos."}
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
              <option value="" ${!initialCategory ? "selected" : ""}>— Select category —</option>
              ${STOP_CATEGORIES.map(c => `
                <option value="${c.id}" ${initialCategory === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="stop-time">Time (blank = Suggested Idea)</label>
            <input id="stop-time" class="control" placeholder="e.g. 10:30 AM (or leave blank)" value="${esc(stop?.time || "")}" />
          </div>
        </div>

        <div class="field">
          <label for="stop-hours">Open / Closed Hours (optional)</label>
          <input id="stop-hours" class="control" placeholder="e.g. 9:00 AM – 5:00 PM (Closed Mon)" value="${esc(stop?.hours || "")}" />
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

        <!-- Linked To-Do Items (Auto-synced to Trip To-Do List) -->
        <div class="field stop-todos-section">
          <div class="row-between" style="flex-wrap:wrap; gap:6px;">
            <label style="margin:0;">Activity To-Do Items</label>
            <span class="pill pill-accent" style="font-size:11px; padding:2px 8px;">Auto-added to To-Do list</span>
          </div>
          <p class="small muted" style="margin:0;">
            Any to-dos here are automatically added to your Trip To-Do tab (AI Auto-Fill can suggest them too).
          </p>
          <div id="stop-linked-todos-list" class="stack" style="gap:8px; margin-top:4px;"></div>
          <div class="stop-todo-draft-add">
            <select id="stop-new-todo-cat" class="control stop-todo-cat-select" aria-label="New to-do category">
              ${TODO_CATEGORIES.map(c => `
                <option value="${c.id}">${c.icon} ${c.label}</option>
              `).join("")}
            </select>
            <input
              id="stop-new-todo-input"
              class="control"
              placeholder="e.g. Book timed tickets, Make reservation…"
              autocomplete="off"
            />
            <button type="button" class="btn btn-soft btn-sm" id="btn-add-stop-todo-draft">+ Add</button>
          </div>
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
  const hoursEl = sheet.querySelector("#stop-hours");
  const durEl = sheet.querySelector("#stop-duration");
  const costEl = sheet.querySelector("#stop-cost");
  const mapEl = sheet.querySelector("#stop-map");
  const webEl = sheet.querySelector("#stop-web");
  const notesEl = sheet.querySelector("#stop-notes");
  const imgInput = sheet.querySelector("#stop-img-url");
  const undoBtn = sheet.querySelector("#btn-undo-ai");
  const todosListEl = sheet.querySelector("#stop-linked-todos-list");
  const newTodoInputEl = sheet.querySelector("#stop-new-todo-input");
  const newTodoCatEl = sheet.querySelector("#stop-new-todo-cat");

  let stopLat = stop?.lat ?? null;
  let stopLng = stop?.lng ?? null;

  mapEl.addEventListener("input", () => {
    stopLat = null;
    stopLng = null;
  });

  if (focusTime && timeEl) {
    setTimeout(() => timeEl.focus(), 60);
  }

  const renderLinkedTodoDrafts = () => {
    if (!todosListEl) return;
    if (!linkedTodos.length) {
      todosListEl.innerHTML = "";
      return;
    }
    todosListEl.innerHTML = linkedTodos.map((td, idx) => `
      <div class="stop-todo-draft-row ${td.done ? "is-done" : ""}" data-draft-idx="${idx}">
        <div class="row" style="gap:6px; align-items:center;">
          <input
            type="text"
            class="control stop-todo-draft-title"
            data-draft-title="${idx}"
            value="${esc(td.title)}"
            placeholder="To-do title…"
          />
          <button
            type="button"
            class="btn btn-sm ${td.priority === "high" ? "btn-star-active" : "btn-ghost"}"
            data-draft-prio="${idx}"
            title="${td.priority === "high" ? "High priority (click to make normal)" : "Normal priority (click to mark high)"}"
          >⚡</button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            data-draft-remove="${idx}"
            title="Remove to-do"
            aria-label="Remove to-do"
          >✕</button>
        </div>
        <div class="row-between" style="gap:6px; flex-wrap:wrap; margin-top:6px;">
          <div class="row" style="gap:6px; flex-wrap:wrap;">
            <select class="control stop-todo-draft-cat" data-draft-cat="${idx}" aria-label="Category">
              ${TODO_CATEGORIES.map(c => `
                <option value="${c.id}" ${td.category === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
            ${td.fromAI ? `<span class="pill pill-accent" style="font-size:10.5px; padding:2px 7px;">✦ AI</span>` : ""}
            ${td.done ? `<span class="pill" style="font-size:10.5px; padding:2px 7px;">✓ Done</span>` : ""}
          </div>
          ${td.notes ? `<span class="small muted" style="flex:1; min-width:140px;">${esc(td.notes)}</span>` : ""}
        </div>
      </div>
    `).join("");

    todosListEl.querySelectorAll("[data-draft-title]").forEach(inp => {
      inp.addEventListener("input", () => {
        const i = Number(inp.dataset.draftTitle);
        if (linkedTodos[i]) linkedTodos[i].title = inp.value;
      });
    });

    todosListEl.querySelectorAll("[data-draft-cat]").forEach(sel => {
      sel.addEventListener("change", () => {
        const i = Number(sel.dataset.draftCat);
        if (linkedTodos[i]) linkedTodos[i].category = sel.value;
      });
    });

    todosListEl.querySelectorAll("[data-draft-prio]").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.draftPrio);
        if (!linkedTodos[i]) return;
        linkedTodos[i].priority = linkedTodos[i].priority === "high" ? "normal" : "high";
        renderLinkedTodoDrafts();
      });
    });

    todosListEl.querySelectorAll("[data-draft-remove]").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.draftRemove);
        linkedTodos.splice(i, 1);
        renderLinkedTodoDrafts();
      });
    });
  };

  const appendDraftFromInput = () => {
    const val = (newTodoInputEl?.value || "").trim();
    if (!val) return false;
    linkedTodos.push({
      id: "",
      title: val,
      category: newTodoCatEl?.value || "tickets",
      priority: "normal",
      dueDate: "",
      notes: "",
      done: false,
      fromAI: false
    });
    if (newTodoInputEl) newTodoInputEl.value = "";
    renderLinkedTodoDrafts();
    return true;
  };

  sheet.querySelector("#btn-add-stop-todo-draft")?.addEventListener("click", () => {
    if (!appendDraftFromInput()) newTodoInputEl?.focus();
  });

  newTodoInputEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      appendDraftFromInput();
    }
  });

  renderLinkedTodoDrafts();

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
    hours: hoursEl.value.trim(),
    duration: durEl.value.trim(),
    cost: costEl.value,
    mapLink: mapEl.value.trim(),
    website: webEl.value.trim(),
    lat: stopLat,
    lng: stopLng,
    image: imgInput.value.trim(),
    notes: notesEl.value.trim(),
    linkedTodos: linkedTodos.map(t => ({ ...t }))
  });

  const applySnapshot = (snap) => {
    titleEl.value = snap.title ?? "";
    catEl.value = snap.category ?? "";
    timeEl.value = snap.time ?? "";
    hoursEl.value = snap.hours ?? "";
    durEl.value = snap.duration ?? "";
    costEl.value = snap.cost !== "" && snap.cost != null ? String(snap.cost) : "";
    mapEl.value = snap.mapLink ?? "";
    webEl.value = snap.website ?? "";
    stopLat = snap.lat ?? null;
    stopLng = snap.lng ?? null;
    imageUrl = snap.image ?? "";
    imgInput.value = imageUrl;
    gqf.updatePreview(imageUrl);
    notesEl.value = snap.notes ?? "";
    if (Array.isArray(snap.linkedTodos)) {
      linkedTodos = snap.linkedTodos.map(t => ({ ...t }));
      renderLinkedTodoDrafts();
    }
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
      const existingTitles = new Set(linkedTodos.map(t => t.title.trim().toLowerCase()));
      const aiTodosAdded = [];
      if (Array.isArray(f.todos)) {
        f.todos.forEach(td => {
          const cleanTitle = String(td?.title || "").trim();
          if (cleanTitle && !existingTitles.has(cleanTitle.toLowerCase())) {
            existingTitles.add(cleanTitle.toLowerCase());
            aiTodosAdded.push({
              id: "",
              title: cleanTitle,
              category: td.category || "tickets",
              priority: td.priority === "high" ? "high" : "normal",
              dueDate: "",
              notes: td.notes || "",
              done: false,
              fromAI: true
            });
          }
        });
      }

      const gotAiCoords = f.lat != null && f.lng != null;
      applySnapshot({
        title: snap.title || f.title,
        category: snap.category || f.category,
        time: snap.time,
        hours: snap.hours || f.hours,
        duration: snap.duration || f.duration,
        cost: snap.cost !== "" ? snap.cost : (f.cost > 0 ? f.cost : ""),
        mapLink: snap.mapLink || f.mapLink,
        website: snap.website || f.website,
        lat: snap.lat != null && snap.lng != null ? snap.lat : f.lat,
        lng: snap.lat != null && snap.lng != null ? snap.lng : f.lng,
        image: snap.image || f.image,
        notes: snap.notes || f.notes,
        linkedTodos: [...linkedTodos, ...aiTodosAdded]
      });
      undoBtn?.classList.remove("hidden");

      const extras = [];
      if (gotAiCoords && (snap.lat == null || snap.lng == null)) extras.push("map pin");
      if (f.image && !snap.image) extras.push("photo");
      if (aiTodosAdded.length > 0) {
        extras.push(`${aiTodosAdded.length} ${aiTodosAdded.length === 1 ? "to-do" : "to-dos"}`);
      }
      toast(extras.length ? `Filled with Gemini AI + ${extras.join(" & ")}` : "Filled with Gemini AI");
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
    // Include any un-clicked draft typed in the quick-add input
    appendDraftFromInput();

    const saved = saveStop(day.id, {
      id: stop?.id,
      title,
      category: catEl.value,
      time: timeEl.value.trim(),
      hours: hoursEl.value.trim(),
      duration: durEl.value.trim(),
      cost: Number(costEl.value) || 0,
      paid: sheet.querySelector("#stop-paid").checked,
      starred: isStarred,
      peopleIds: [...selectedPeopleIds],
      mapLink: mapEl.value.trim() || title,
      website: webEl.value.trim(),
      lat: stopLat,
      lng: stopLng,
      image: imageUrl,
      notes: notesEl.value.trim()
    });

    let createdTodoCount = 0;
    if (saved) {
      const syncRes = syncStopTodos(day.id, saved.id, linkedTodos, {
        stopTitle: saved.title,
        defaultLink: saved.website,
        defaultPeopleIds: saved.peopleIds
      });
      createdTodoCount = syncRes.createdCount;
    }

    closeActiveModal();
    if (createdTodoCount > 0) {
      const todoWord = createdTodoCount === 1 ? "to-do" : "to-dos";
      toast(`${isEditing ? "Stop updated" : "Stop added"} + ${createdTodoCount} ${todoWord} added to To-Do list`);
    } else {
      toast(isEditing ? "Stop updated" : "Stop added");
    }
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
                <button type="button" class="btn btn-danger btn-sm" data-delete-day-flight="${esc(f.id)}">✕</button>
              </div>
            ` : ""}
          </div>
        </article>
      `).join("")}
    </section>
  `;
}

function renderDayHotelQuickLinks(trip, day) {
  const matchedHotels = getHotelsForDay(trip, day);
  const hotelStops = (day.stops || []).filter(s => s.category === "hotel");

  const items = [];
  const seenNames = new Set();

  matchedHotels.forEach(({ hotel, status }) => {
    const mapHref = buildMapUrl(hotel.mapLink || hotel.name, hotel.city || day.city || trip.destination);
    const statusShort = status === "check-in" ? "Check-in" : status === "check-out" ? "Check-out" : "Staying";
    seenNames.add(hotel.name.trim().toLowerCase());
    items.push({
      targetId: `day-hotel-${hotel.id}`,
      name: hotel.name,
      badge: statusShort,
      mapHref
    });
  });

  hotelStops.forEach(s => {
    const key = s.title.trim().toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
    items.push({
      targetId: `day-stop-${s.id}`,
      name: s.title,
      badge: s.time || "Stay",
      mapHref
    });
  });

  if (!items.length) return "";

  return `
    <div class="day-hotel-quickbar" aria-label="Hotels for this day">
      ${items.map(item => `
        <div class="hotel-quick-group">
          <button type="button" class="hotel-quick-btn" data-jump-hotel="${esc(item.targetId)}" title="Jump to ${esc(item.name)}">
            <span aria-hidden="true">🏨</span>
            <span class="hotel-quick-name">${esc(item.name)}</span>
            ${item.badge ? `<span class="hotel-quick-tag">${esc(item.badge)}</span>` : ""}
          </button>
          <a class="hotel-quick-map" href="${esc(item.mapHref)}" target="_blank" rel="noopener noreferrer" title="Directions to ${esc(item.name)}" aria-label="Directions to ${esc(item.name)}">
            📍
          </a>
        </div>
      `).join("")}
    </div>
  `;
}

/* =====================================================================
   QUICK ADD: KEEP SAME HOTEL & CARRY OVER IDEAS BETWEEN DAYS
   ===================================================================== */
function getDayHotelRefs(trip, day) {
  if (!trip || !day) return [];
  const refs = [];
  const seen = new Set();

  getHotelsForDay(trip, day).forEach(({ hotel }) => {
    const key = hotel.name.trim().toLowerCase();
    seen.add(key);
    refs.push({
      key: `hotel:${hotel.id}`,
      kind: "hotel",
      id: hotel.id,
      sourceDayId: day.id,
      name: hotel.name,
      city: hotel.city || day.city || "",
      image: hotel.image || "",
      notes: hotel.notes || ""
    });
  });

  (day.stops || [])
    .filter(s => s.category === "hotel")
    .forEach(s => {
      const key = s.title.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({
        key: `stop:${day.id}:${s.id}`,
        kind: "stop",
        id: s.id,
        sourceDayId: day.id,
        name: s.title,
        city: day.city || "",
        image: s.image || "",
        notes: s.notes || ""
      });
    });

  return refs;
}

function getAllTripHotelRefs(trip) {
  if (!trip) return [];
  const refs = [];
  const seen = new Set();

  (trip.hotels || []).forEach(hotel => {
    const key = hotel.name.trim().toLowerCase();
    seen.add(key);
    refs.push({
      key: `hotel:${hotel.id}`,
      kind: "hotel",
      id: hotel.id,
      sourceDayId: "",
      name: hotel.name,
      city: hotel.city || "",
      image: hotel.image || "",
      notes: hotel.notes || ""
    });
  });

  (trip.days || []).forEach(d => {
    (d.stops || [])
      .filter(s => s.category === "hotel")
      .forEach(s => {
        const key = s.title.trim().toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        refs.push({
          key: `stop:${d.id}:${s.id}`,
          kind: "stop",
          id: s.id,
          sourceDayId: d.id,
          name: s.title,
          city: d.city || "",
          image: s.image || "",
          notes: s.notes || ""
        });
      });
  });

  return refs;
}

function isHotelRefOnDay(trip, day, hotelRef) {
  if (!trip || !day || !hotelRef) return false;
  const targetName = String(hotelRef.name || "").trim().toLowerCase();
  if (hotelRef.kind === "hotel") {
    if (getHotelsForDay(trip, day).some(m => m.hotel.id === hotelRef.id)) return true;
  }
  if (getHotelsForDay(trip, day).some(m => m.hotel.name.trim().toLowerCase() === targetName)) return true;
  return (day.stops || []).some(s => s.category === "hotel" && s.title.trim().toLowerCase() === targetName);
}

function applyHotelRefToDay(trip, hotelRef, targetDay) {
  if (!trip || !hotelRef || !targetDay) return false;
  if (isHotelRefOnDay(trip, targetDay, hotelRef)) return false;
  if (hotelRef.kind === "hotel") {
    return addHotelToDay(hotelRef.id, targetDay.id);
  }
  return Boolean(copyHotelStopToDay(hotelRef.sourceDayId, hotelRef.id, targetDay.id));
}

function keepHotelForNextDay(trip, currentDay, hotelRef) {
  const { day: nextDay, created } = ensureNextDay(currentDay.id, { select: false });
  if (!nextDay) return false;
  if (isHotelRefOnDay(trip, nextDay, hotelRef)) {
    toast(`"${hotelRef.name}" is already on ${nextDay.label}`);
    return false;
  }
  const ok = applyHotelRefToDay(trip, hotelRef, nextDay);
  if (ok) {
    toast(created
      ? `Created ${nextDay.label} & kept "${hotelRef.name}"`
      : `Kept "${hotelRef.name}" for ${nextDay.label}`);
  }
  return ok;
}

function formatDayOptionLabel(d) {
  const extra = [d.title, d.date ? formatShortDate(d.date) : ""].filter(Boolean).join(" • ");
  return extra ? `${d.label} — ${extra}` : d.label;
}

function openQuickAddModal(trip, day, modalApi, {
  initialTab = "hotel",
  preselectSourceDayId = "",
  preselectTargetDayId = "",
  preselectStopKey = ""
} = {}) {
  const { showModal, closeActiveModal } = modalApi;
  const initIdx = trip.days.findIndex(d => d.id === day.id);
  const initPrevDay = initIdx > 0 ? trip.days[initIdx - 1] : null;
  const initNextDay = initIdx >= 0 && initIdx + 1 < trip.days.length ? trip.days[initIdx + 1] : null;

  let activeTab = initialTab === "ideas" ? "ideas" : "hotel";

  // Hotel tab state
  const allHotels = getAllTripHotelRefs(trip);
  let selectedHotelKey = allHotels[0]?.key || "";
  const initCurHasHotel = getDayHotelRefs(trip, day).length > 0;
  let hotelTargetDayId = initCurHasHotel
    ? (initNextDay ? initNextDay.id : "__new__")
    : day.id;

  // Ideas tab state
  const otherDays = trip.days.filter(d => d.id !== day.id);
  const defaultFromDay = preselectSourceDayId
    || (initPrevDay && (initPrevDay.stops || []).some(s => !(s.time || "").trim()) ? initPrevDay.id : "")
    || (otherDays.find(d => (d.stops || []).some(s => !(s.time || "").trim()))?.id || "")
    || (otherDays.length ? "__all__" : day.id);

  let fromDayId = defaultFromDay;
  let toDayId = preselectTargetDayId
    || (preselectSourceDayId && preselectSourceDayId === day.id
      ? (initNextDay ? initNextDay.id : (otherDays[0]?.id || "__new__"))
      : day.id);
  let includeScheduled = false;
  let transferMode = "copy"; // "copy" | "move"
  const selectedStopKeys = new Set(preselectStopKey ? [preselectStopKey] : []);

  const getCandidateStops = () => {
    const sourceDays = fromDayId === "__all__"
      ? trip.days.filter(d => d.id !== toDayId)
      : trip.days.filter(d => d.id === fromDayId);

    const rows = [];
    sourceDays.forEach(sd => {
      (sd.stops || []).forEach(s => {
        const isIdea = !(s.time || "").trim();
        if (!includeScheduled && !isIdea) return;
        rows.push({
          key: `${sd.id}::${s.id}`,
          sourceDay: sd,
          stop: s,
          isIdea
        });
      });
    });
    return rows;
  };

  const renderModal = () => {
    const curIdx = trip.days.findIndex(d => d.id === day.id);
    const prevDay = curIdx > 0 ? trip.days[curIdx - 1] : null;
    const nextDay = curIdx >= 0 && curIdx + 1 < trip.days.length ? trip.days[curIdx + 1] : null;
    const curDayHotels = getDayHotelRefs(trip, day);
    const prevDayHotels = prevDay ? getDayHotelRefs(trip, prevDay) : [];
    const missingPrevHotels = prevDayHotels.filter(h => !isHotelRefOnDay(trip, day, h));
    const refreshedAllHotels = getAllTripHotelRefs(trip);
    if (refreshedAllHotels.length && !refreshedAllHotels.some(h => h.key === selectedHotelKey)) {
      selectedHotelKey = refreshedAllHotels[0].key;
    }

    const candidates = getCandidateStops();
    const validKeySet = new Set(candidates.map(c => c.key));
    for (const k of [...selectedStopKeys]) {
      if (!validKeySet.has(k)) selectedStopKeys.delete(k);
    }

    const targetDayObj = trip.days.find(d => d.id === toDayId) || null;
    const targetTitles = new Set(
      (targetDayObj?.stops || []).map(s => s.title.trim().toLowerCase())
    );
    const toDayLabel = targetDayObj ? targetDayObj.label : `Day ${trip.days.length + 1}`;
    const selectedCount = selectedStopKeys.size;

    const hotelTabHtml = `
      <div class="stack" style="gap:12px;">
        ${missingPrevHotels.length ? `
          <div class="qa-section">
            <div class="qa-section-label">From ${esc(prevDay.label)} &rarr; ${esc(day.label)}</div>
            <div class="stack" style="gap:8px;">
              ${missingPrevHotels.map(h => `
                <div class="qa-hotel-row">
                  <div class="qa-hotel-thumb">
                    ${h.image ? `<img src="${esc(h.image)}" alt="${esc(h.name)}" />` : `<span>🏨</span>`}
                  </div>
                  <div class="qa-hotel-info">
                    <div class="qa-hotel-name">${esc(h.name)}</div>
                    ${h.city ? `<div class="small muted">${esc(h.city)}</div>` : ""}
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" data-qa-keep-prev="${esc(h.key)}">
                    + Keep Today
                  </button>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}

        ${curDayHotels.length ? `
          <div class="qa-section">
            <div class="qa-section-label">Keep ${esc(day.label)}'s hotel for ${esc(nextDay ? nextDay.label : `Day ${trip.days.length + 1} (New Day)`)}</div>
            <div class="stack" style="gap:8px;">
              ${curDayHotels.map(h => {
                const alreadyOnNext = nextDay ? isHotelRefOnDay(trip, nextDay, h) : false;
                return `
                  <div class="qa-hotel-row">
                    <div class="qa-hotel-thumb">
                      ${h.image ? `<img src="${esc(h.image)}" alt="${esc(h.name)}" />` : `<span>🏨</span>`}
                    </div>
                    <div class="qa-hotel-info">
                      <div class="qa-hotel-name">${esc(h.name)}</div>
                      ${h.city ? `<div class="small muted">${esc(h.city)}</div>` : ""}
                    </div>
                    ${alreadyOnNext
                      ? `<span class="pill pill-accent">✓ On ${esc(nextDay.label)}</span>`
                      : `<button type="button" class="btn btn-primary btn-sm" data-qa-keep-next="${esc(h.key)}">
                          🏨 Keep for ${esc(nextDay ? nextDay.label : `Day ${trip.days.length + 1}`)}
                        </button>`
                    }
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        ` : ""}

        ${refreshedAllHotels.length ? `
          <div class="qa-section">
            <div class="qa-section-label">Copy any trip hotel to another day</div>
            <div class="form-grid-2">
              <div class="field">
                <label for="qa-hotel-pick">Hotel</label>
                <select id="qa-hotel-pick" class="control">
                  ${refreshedAllHotels.map(h => `
                    <option value="${esc(h.key)}" ${h.key === selectedHotelKey ? "selected" : ""}>${esc(h.name)}</option>
                  `).join("")}
                </select>
              </div>
              <div class="field">
                <label for="qa-hotel-day">Target Day</label>
                <select id="qa-hotel-day" class="control">
                  ${trip.days.map(d => `
                    <option value="${esc(d.id)}" ${d.id === hotelTargetDayId ? "selected" : ""}>${esc(formatDayOptionLabel(d))}</option>
                  `).join("")}
                  <option value="__new__" ${hotelTargetDayId === "__new__" ? "selected" : ""}>+ Create Day ${trip.days.length + 1}</option>
                </select>
              </div>
            </div>
            <div class="row" style="justify-content:flex-end; margin-top:4px;">
              <button type="button" class="btn btn-soft btn-sm" id="qa-apply-hotel-any">🏨 Add Hotel to Selected Day</button>
            </div>
          </div>
        ` : `
          <div class="empty-state" style="padding:24px 16px;">
            <h3>No hotels added yet</h3>
            <p class="small">Add a Stay / Hotel to ${esc(day.label)} first, then you can carry it over to the next day with one tap.</p>
            <button type="button" class="btn btn-primary btn-sm" id="qa-add-first-hotel" style="margin-top:10px;">+ Add Hotel to ${esc(day.label)}</button>
          </div>
        `}
      </div>
    `;

    const ideasTabHtml = `
      <div class="stack" style="gap:12px;">
        <div class="form-grid-2">
          <div class="field">
            <label for="qa-from-day">From Day</label>
            <select id="qa-from-day" class="control">
              ${trip.days.length > 1 ? `<option value="__all__" ${fromDayId === "__all__" ? "selected" : ""}>All Other Days</option>` : ""}
              ${trip.days.map(d => {
                const ideaCnt = (d.stops || []).filter(s => !(s.time || "").trim()).length;
                return `
                  <option value="${esc(d.id)}" ${d.id === fromDayId ? "selected" : ""}>
                    ${esc(d.label)}${d.title ? ` — ${esc(d.title)}` : ""} (${ideaCnt} ${ideaCnt === 1 ? "idea" : "ideas"})
                  </option>
                `;
              }).join("")}
            </select>
          </div>
          <div class="field">
            <label for="qa-to-day">To Day</label>
            <select id="qa-to-day" class="control">
              ${trip.days.map(d => `
                <option value="${esc(d.id)}" ${d.id === toDayId ? "selected" : ""}>${esc(formatDayOptionLabel(d))}</option>
              `).join("")}
              <option value="__new__" ${toDayId === "__new__" ? "selected" : ""}>+ Create Day ${trip.days.length + 1}</option>
            </select>
          </div>
        </div>

        <div class="row-between" style="flex-wrap:wrap; gap:8px;">
          <div class="layout-switch" role="group" aria-label="Filter items">
            <button type="button" class="layout-btn ${!includeScheduled ? "active" : ""}" data-qa-scope="ideas">💡 Ideas Only</button>
            <button type="button" class="layout-btn ${includeScheduled ? "active" : ""}" data-qa-scope="all">📋 All Stops</button>
          </div>

          <div class="layout-switch" role="group" aria-label="Copy or move">
            <button type="button" class="layout-btn ${transferMode === "copy" ? "active" : ""}" data-qa-mode="copy">📋 Copy</button>
            <button type="button" class="layout-btn ${transferMode === "move" ? "active" : ""}" data-qa-mode="move">⇄ Move</button>
          </div>
        </div>

        ${fromDayId === toDayId ? `
          <div class="ideas-empty-hint">
            <span class="small muted">Pick two different days (or "+ Create Day ${trip.days.length + 1}") to carry ideas over.</span>
          </div>
        ` : candidates.length ? `
          <div class="stack" style="gap:8px;">
            <div class="row-between">
              <span class="small muted">${candidates.length} ${candidates.length === 1 ? "item" : "items"} available</span>
              <button type="button" class="btn btn-ghost btn-sm" id="qa-toggle-select-all" style="padding:3px 9px; font-size:11.5px;">
                ${selectedCount === candidates.length ? "Clear All" : "Select All"}
              </button>
            </div>
            <div class="qa-ideas-list">
              ${candidates.map(({ key, sourceDay, stop: s, isIdea }) => {
                const cat = getCatMeta(s.category);
                const checked = selectedStopKeys.has(key);
                const alreadyThere = targetTitles.has(s.title.trim().toLowerCase());
                return `
                  <label class="qa-idea-row ${checked ? "is-selected" : ""}">
                    <input type="checkbox" class="qa-idea-check" data-qa-pick-stop="${esc(key)}" ${checked ? "checked" : ""} />
                    <div class="qa-hotel-thumb" style="width:40px; height:40px; border-radius:11px;">
                      ${s.image ? `<img src="${esc(s.image)}" alt="${esc(s.title)}" />` : `<span>${cat ? cat.icon : "💡"}</span>`}
                    </div>
                    <div class="qa-hotel-info">
                      <div class="qa-hotel-name">${esc(s.title)}</div>
                      <div class="row" style="gap:6px; flex-wrap:wrap; margin-top:2px;">
                        ${fromDayId === "__all__" ? `<span class="pill" style="font-size:10.5px; padding:1px 7px;">${esc(sourceDay.label)}</span>` : ""}
                        ${isIdea ? `<span class="pill" style="font-size:10.5px; padding:1px 7px;">💡 Idea</span>` : `<span class="pill" style="font-size:10.5px; padding:1px 7px;">🕒 ${esc(s.time)}</span>`}
                        ${cat ? `<span class="small muted">${cat.icon} ${esc(cat.label)}</span>` : ""}
                        ${alreadyThere ? `<span class="pill pill-accent" style="font-size:10.5px; padding:1px 7px;">Already on ${esc(toDayLabel)}</span>` : ""}
                      </div>
                    </div>
                  </label>
                `;
              }).join("")}
            </div>
          </div>
        ` : `
          <div class="ideas-empty-hint">
            <span class="small muted">
              ${includeScheduled
                ? "No stops found on the selected source day."
                : "No untimed ideas on the selected day. Switch to \"All Stops\" or pick another day."}
            </span>
          </div>
        `}
      </div>
    `;

    const sheet = showModal({
      title: "Quick Add",
      bodyHtml: `
        <div class="stack" style="gap:14px;">
          <div class="qa-tabs" role="tablist">
            <button type="button" class="qa-tab ${activeTab === "hotel" ? "active" : ""}" data-qa-tab="hotel" role="tab" aria-selected="${activeTab === "hotel"}">
              🏨 Same Hotel
            </button>
            <button type="button" class="qa-tab ${activeTab === "ideas" ? "active" : ""}" data-qa-tab="ideas" role="tab" aria-selected="${activeTab === "ideas"}">
              💡 Carry Over Ideas
            </button>
          </div>
          ${activeTab === "hotel" ? hotelTabHtml : ideasTabHtml}
        </div>
      `,
      footerHtml: activeTab === "ideas"
        ? `
          <button type="button" class="btn btn-ghost" id="qa-close">Cancel</button>
          <button type="button" class="btn btn-primary" id="qa-submit-ideas" ${selectedCount === 0 || fromDayId === toDayId ? "disabled" : ""}>
            ${transferMode === "move" ? "Move" : "Add"} ${selectedCount || ""} ${selectedCount === 1 ? "Item" : "Items"} to ${esc(toDayLabel)}
          </button>
        `
        : `<button type="button" class="btn btn-ghost" id="qa-close">Done</button>`
    });

    sheet.querySelector("#qa-close")?.addEventListener("click", closeActiveModal);

    sheet.querySelectorAll("[data-qa-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.qaTab;
        renderModal();
      });
    });

    // Hotel tab handlers
    sheet.querySelectorAll("[data-qa-keep-prev]").forEach(btn => {
      btn.addEventListener("click", () => {
        const ref = prevDayHotels.find(h => h.key === btn.dataset.qaKeepPrev);
        if (ref && applyHotelRefToDay(trip, ref, day)) {
          toast(`Kept "${ref.name}" for ${day.label}`);
          renderModal();
        }
      });
    });

    sheet.querySelectorAll("[data-qa-keep-next]").forEach(btn => {
      btn.addEventListener("click", () => {
        const ref = curDayHotels.find(h => h.key === btn.dataset.qaKeepNext);
        if (ref && keepHotelForNextDay(trip, day, ref)) {
          closeActiveModal();
        }
      });
    });

    sheet.querySelector("#qa-hotel-pick")?.addEventListener("change", (e) => {
      selectedHotelKey = e.target.value;
    });

    sheet.querySelector("#qa-hotel-day")?.addEventListener("change", (e) => {
      hotelTargetDayId = e.target.value;
    });

    sheet.querySelector("#qa-apply-hotel-any")?.addEventListener("click", () => {
      const ref = refreshedAllHotels.find(h => h.key === selectedHotelKey);
      if (!ref) return;
      let target = trip.days.find(d => d.id === hotelTargetDayId);
      let createdNew = false;
      if (hotelTargetDayId === "__new__") {
        const res = ensureNextDay(trip.days[trip.days.length - 1].id, { select: false });
        target = res.day;
        createdNew = res.created;
      }
      if (!target) return;
      if (isHotelRefOnDay(trip, target, ref)) {
        toast(`"${ref.name}" is already on ${target.label}`);
        return;
      }
      if (applyHotelRefToDay(trip, ref, target)) {
        toast(createdNew
          ? `Created ${target.label} & added "${ref.name}"`
          : `Added "${ref.name}" to ${target.label}`);
        closeActiveModal();
      }
    });

    sheet.querySelector("#qa-add-first-hotel")?.addEventListener("click", () => {
      openStopModal(trip, day, null, modalApi, { defaultCategory: "hotel" });
    });

    // Ideas tab handlers
    sheet.querySelector("#qa-from-day")?.addEventListener("change", (e) => {
      fromDayId = e.target.value;
      selectedStopKeys.clear();
      renderModal();
    });

    sheet.querySelector("#qa-to-day")?.addEventListener("change", (e) => {
      toDayId = e.target.value;
      renderModal();
    });

    sheet.querySelectorAll("[data-qa-scope]").forEach(btn => {
      btn.addEventListener("click", () => {
        includeScheduled = btn.dataset.qaScope === "all";
        renderModal();
      });
    });

    sheet.querySelectorAll("[data-qa-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        transferMode = btn.dataset.qaMode === "move" ? "move" : "copy";
        renderModal();
      });
    });

    sheet.querySelector("#qa-toggle-select-all")?.addEventListener("click", () => {
      if (selectedStopKeys.size === candidates.length) {
        selectedStopKeys.clear();
      } else {
        candidates.forEach(c => selectedStopKeys.add(c.key));
      }
      renderModal();
    });

    sheet.querySelectorAll("[data-qa-pick-stop]").forEach(chk => {
      chk.addEventListener("change", () => {
        const key = chk.dataset.qaPickStop;
        if (chk.checked) selectedStopKeys.add(key);
        else selectedStopKeys.delete(key);
        renderModal();
      });
    });

    sheet.querySelector("#qa-submit-ideas")?.addEventListener("click", () => {
      if (!selectedStopKeys.size || fromDayId === toDayId) return;
      let target = trip.days.find(d => d.id === toDayId);
      let createdNew = false;
      if (toDayId === "__new__") {
        const res = ensureNextDay(trip.days[trip.days.length - 1].id, { select: false });
        target = res.day;
        createdNew = res.created;
      }
      if (!target) return;

      const items = [...selectedStopKeys].map(k => {
        const [sourceDayId, stopId] = k.split("::");
        return { sourceDayId, stopId };
      });

      const count = transferStopsToDay(items, target.id, {
        mode: transferMode,
        asIdea: !includeScheduled
      });

      closeActiveModal();
      if (count > 0) {
        const verb = transferMode === "move" ? "Moved" : "Added";
        const noun = count === 1 ? "idea" : "ideas";
        toast(createdNew
          ? `Created ${target.label} & ${verb.toLowerCase()} ${count} ${noun}`
          : `${verb} ${count} ${noun} to ${target.label}`);
      }
    });
  };

  renderModal();
}

function renderDayHotels(trip, day, isEdit) {
  const matchedHotels = getHotelsForDay(trip, day);
  if (!matchedHotels.length) return "";

  const curIdx = trip.days.findIndex(d => d.id === day.id);
  const nextDay = curIdx >= 0 && curIdx + 1 < trip.days.length ? trip.days[curIdx + 1] : null;
  const nextLabel = nextDay ? nextDay.label : `Day ${trip.days.length + 1}`;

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
        const hotelRef = { kind: "hotel", id: hotel.id, name: hotel.name, sourceDayId: day.id };
        const alreadyOnNext = nextDay ? isHotelRefOnDay(trip, nextDay, hotelRef) : false;
        return `
          <article class="card hotel-anchor" id="day-hotel-${esc(hotel.id)}">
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
                ${isEdit ? (alreadyOnNext
                  ? `<span class="pill pill-accent" style="font-size:11px; padding:3px 9px;">✓ On ${esc(nextLabel)}</span>`
                  : `<button type="button" class="link-chip link-chip-btn" data-keep-hotel-next="${esc(hotel.id)}" title="Keep ${esc(hotel.name)} for ${esc(nextLabel)}">🏨 Keep for ${esc(nextLabel)}</button>`
                ) : ""}
              </div>
            </div>
          </article>
        `;
      }).join("")}
    </section>
  `;
}

/* =====================================================================
   TIMELINE STOPS (TIME-ORDERED SCHEDULE + UNTIMED SUGGESTED IDEAS)
   ===================================================================== */
function renderStopCardHtml(trip, day, s, isEdit, { isIdea = false, groupIdx = 0, groupLen = 1 } = {}) {
  const cat = getCatMeta(s.category);
  const mapHref = buildMapUrl(s.mapLink || s.title, day.city || trip.destination);
  const webHref = sanitizeUrl(s.website);
  const noteCount = Array.isArray(s.comments) ? s.comments.length : 0;
  const stopTodos = getTodosForStop(trip, s.id);
  const pendingTodos = stopTodos.filter(t => !t.done);

  return `
    <article class="stop-card stop-card-clickable card ${s.starred ? "is-must" : "is-suggestion"} ${isIdea ? "is-flexible-idea" : ""}" id="day-stop-${esc(s.id)}" data-open-stop="${esc(s.id)}">
      <div class="row-between" style="margin-bottom:6px; gap:8px;">
        <div class="row" style="gap:6px; flex-wrap:wrap;">
          ${s.duration ? `<span class="stop-duration-tag" style="margin-bottom:0;">🚗 ${esc(s.duration)}</span>` : ""}
          <span class="priority-pill ${s.starred ? "must" : ""}">
            ${s.starred ? "★ Must-Do" : (isIdea ? "💡 Idea" : "☆ Suggestion")}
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
        <div class="stop-medallion">
          ${s.image
            ? `<img src="${esc(s.image)}" alt="${esc(s.title)}" loading="lazy" />`
            : `<span class="stop-medallion-fallback">${cat ? cat.icon : "📍"}</span>`
          }
        </div>

        <div class="stop-info">
          <div class="stop-meta-row">
            ${s.time ? `<span class="stop-time">🕒 ${esc(s.time)}</span>` : `<span class="stop-anytime-pill">Anytime</span>`}
            ${cat ? `<span class="pill">${cat.icon} ${esc(cat.label)}</span>` : ""}
            ${s.cost > 0 ? `<span class="pill pill-accent">${esc(formatMoney(s.cost, trip.currency))}${s.paid ? " ✓" : ""}</span>` : ""}
          </div>
          <h4 class="stop-title">${esc(s.title)}</h4>
          ${s.hours ? `
            <div class="stop-hours-row">
              <span class="hours-pill ${/^closed\b/i.test(s.hours.trim()) ? "is-closed" : ""}">
                ${/^closed\b/i.test(s.hours.trim()) ? "⚠️" : "🕐"} ${esc(s.hours)}
              </span>
            </div>
          ` : ""}
          ${renderPeopleBadgesHtml(s.peopleIds)}
          ${s.notes ? `<p class="stop-notes">${esc(s.notes)}</p>` : ""}
          ${stopTodos.length > 0 ? `
            <div class="stop-todo-preview-row">
              <span class="stop-todo-chip ${pendingTodos.length === 0 ? "is-done" : ""}">
                ${pendingTodos.length === 0
                  ? `✅ ${stopTodos.length} ${stopTodos.length === 1 ? "To-Do" : "To-Dos"} done`
                  : pendingTodos.length === 1
                    ? `☑ To-Do: ${esc(pendingTodos[0].title)}`
                    : `☑ ${pendingTodos.length} To-Dos: ${esc(pendingTodos[0].title)} +${pendingTodos.length - 1}`}
              </span>
            </div>
          ` : ""}
          <div class="stop-links-row">
            <a class="link-chip" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Maps</a>
            ${webHref ? `<a class="link-chip" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Website</a>` : ""}
            ${noteCount > 0 ? `<span class="stop-note-count-chip">💬 ${noteCount} ${noteCount === 1 ? "note" : "notes"}</span>` : ""}
          </div>
        </div>
      </div>

      ${isEdit ? (() => {
        const curIdx = trip.days.findIndex(d => d.id === day.id);
        const nextDay = curIdx >= 0 && curIdx + 1 < trip.days.length ? trip.days[curIdx + 1] : null;
        const nextLabel = nextDay ? nextDay.label : `Day ${trip.days.length + 1}`;
        const isHotelStop = s.category === "hotel";
        const hotelAlreadyOnNext = isHotelStop && nextDay
          ? isHotelRefOnDay(trip, nextDay, { kind: "stop", id: s.id, name: s.title, sourceDayId: day.id })
          : false;
        return `
        <div class="stop-edit-bar">
          ${isHotelStop ? (hotelAlreadyOnNext
            ? `<span class="pill pill-accent" style="font-size:11px; padding:3px 9px; margin-right:auto;">✓ On ${esc(nextLabel)}</span>`
            : `<button type="button" class="btn btn-ghost btn-sm" style="margin-right:auto;" data-keep-hotel-stop-next="${esc(s.id)}">🏨 Keep for ${esc(nextLabel)}</button>`
          ) : ""}
          ${isIdea ? `
            <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="-1" ${groupIdx <= 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="btn btn-ghost btn-sm" data-move-stop="${esc(s.id)}" data-dir="1" ${groupIdx >= groupLen - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="btn btn-ghost btn-sm" data-send-idea="${esc(s.id)}" title="Copy or move this idea to another day">⇄ To Day</button>
            <button type="button" class="btn btn-ghost btn-sm" data-set-stop-time="${esc(s.id)}">🕒 Set Time</button>
          ` : ""}
          <button type="button" class="btn btn-soft btn-sm" data-edit-stop="${esc(s.id)}">✎ Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete-stop="${esc(s.id)}">✕</button>
        </div>
        `;
      })() : ""}
    </article>
  `;
}

function renderTimelineStops(trip, day, stops, isEdit) {
  if (!stops.length) {
    return `
      <div class="empty-state">
        <h3>No stops planned for ${esc(day.label)}</h3>
        <p class="small">${isEdit ? "Tap + Add to schedule a stop, or ⚡ Quick Add to keep your hotel or pull ideas from another day." : "Switch to Edit mode to add timed stops, flexible ideas, and Google Maps links."}</p>
      </div>
    `;
  }

  // Split into timed stops (sorted chronologically) and untimed suggested ideas
  const timedStops = stops
    .map((s, origIdx) => ({ stop: s, origIdx, mins: parseTimeToMinutes(s.time) }))
    .filter(item => Boolean((item.stop.time || "").trim()))
    .sort((a, b) => {
      if (a.mins != null && b.mins != null) {
        return a.mins !== b.mins ? a.mins - b.mins : a.origIdx - b.origIdx;
      }
      if (a.mins != null) return -1;
      if (b.mins != null) return 1;
      return a.origIdx - b.origIdx;
    })
    .map(item => item.stop);

  const ideaStops = stops.filter(s => !(s.time || "").trim());

  const timedHtml = timedStops.length ? `
    <section class="stack" style="gap:10px;">
      <div class="itinerary-group-head">
        <div class="row" style="gap:8px;">
          <span class="itinerary-group-title">🕒 Scheduled Timeline</span>
          <span class="pill">${timedStops.length}</span>
        </div>
        <span class="small muted">Ordered by time</span>
      </div>
      <div class="route-timeline">
        ${timedStops.map((s, idx) => `
          <div class="timeline-item">
            <div class="timeline-rail">
              <span class="timeline-dot ${s.starred ? "must" : "suggestion"}"></span>
              ${idx < timedStops.length - 1 ? `<span class="timeline-line"></span>` : ""}
            </div>
            ${renderStopCardHtml(trip, day, s, isEdit, { isIdea: false, groupIdx: idx, groupLen: timedStops.length })}
          </div>
        `).join("")}
      </div>
    </section>
  ` : "";

  const otherDaysHaveIdeas = trip.days.some(d => d.id !== day.id && (d.stops || []).some(s => !(s.time || "").trim()));

  const ideasHtml = (ideaStops.length || isEdit) ? `
    <section class="stack ideas-section" style="gap:10px;">
      <div class="itinerary-group-head">
        <div class="row" style="gap:8px; flex-wrap:wrap;">
          <span class="itinerary-group-title">💡 Suggested Ideas</span>
          <span class="pill">${ideaStops.length}</span>
          <span class="small muted">No specific time</span>
        </div>
        ${isEdit ? `
          <div class="row" style="gap:6px; flex-wrap:wrap;">
            ${otherDaysHaveIdeas ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-import-ideas">⇄ From Other Day</button>` : ""}
            <button type="button" class="btn btn-soft btn-sm" id="btn-add-idea">+ Add Idea</button>
          </div>
        ` : ""}
      </div>
      ${ideaStops.length ? `
        <div class="stack" style="gap:10px;">
          ${ideaStops.map((s, idx) => renderStopCardHtml(trip, day, s, isEdit, { isIdea: true, groupIdx: idx, groupLen: ideaStops.length })).join("")}
        </div>
      ` : `
        <div class="ideas-empty-hint">
          <span class="small muted">Add flexible places or backup ideas here — leave the time blank and schedule them anytime.</span>
        </div>
      `}
    </section>
  ` : "";

  return `
    <div class="stack" style="gap:18px;">
      ${timedHtml}
      ${ideasHtml}
    </div>
  `;
}

/* =====================================================================
   FULL-PAGE STOP DETAIL VIEW
   ===================================================================== */
function renderStopDetailPage(container, state, trip, day, stop, modalApi) {
  const isEdit = state.ui.mode === "edit";
  const cat = getCatMeta(stop.category);
  const mapHref = buildMapUrl(stop.mapLink || stop.title, day.city || trip.destination);
  const webHref = sanitizeUrl(stop.website);
  const people = getPeople();
  const assignedIds = new Set(stop.peopleIds || []);
  const comments = Array.isArray(stop.comments) ? stop.comments : [];
  const stopTodos = getTodosForStop(trip, stop.id);
  const stopTodosDone = stopTodos.filter(t => t.done).length;

  if (newNoteAuthorId && !people.some(p => p.id === newNoteAuthorId)) {
    newNoteAuthorId = "";
  }

  container.innerHTML = `
    <div class="stack stop-detail-page">
      <!-- Top Bar: Back + Actions -->
      <div class="row-between stop-detail-topbar">
        <button type="button" class="btn btn-ghost btn-sm" id="btn-detail-back">
          &larr; Back to ${esc(day.label)}
        </button>
        <div class="row" style="gap:6px;">
          <button
            type="button"
            class="btn btn-sm ${stop.starred ? "btn-star-active" : "btn-ghost"}"
            id="btn-detail-star"
            title="${stop.starred ? "Starred as Must-Do" : "Mark as Must-Do"}"
          >
            ${stop.starred ? "★ Must-Do" : "☆ Suggestion"}
          </button>
          ${isEdit ? `
            <button type="button" class="btn btn-soft btn-sm" id="btn-detail-edit">✎ Edit</button>
            <button type="button" class="btn btn-danger btn-sm" id="btn-detail-delete" title="Delete stop">✕</button>
          ` : ""}
        </div>
      </div>

      <!-- Hero Photo / Banner (no hyperlink) -->
      ${stop.image ? `
        <div class="stop-detail-hero">
          <img src="${esc(stop.image)}" alt="${esc(stop.title)}" />
          <div class="stop-detail-hero-scrim"></div>
          <div class="stop-detail-hero-badges">
            ${cat ? `<span class="stop-detail-cat-badge">${cat.icon} ${esc(cat.label)}</span>` : ""}
            ${day.city ? `<span class="stop-detail-cat-badge">📍 ${esc(day.city)}</span>` : ""}
          </div>
        </div>
      ` : `
        <div class="stop-detail-hero stop-detail-hero-empty">
          <span class="stop-detail-hero-icon">${cat ? cat.icon : "📍"}</span>
          <div class="stop-detail-hero-badges">
            ${cat ? `<span class="stop-detail-cat-badge">${cat.icon} ${esc(cat.label)}</span>` : ""}
            ${day.city ? `<span class="stop-detail-cat-badge">📍 ${esc(day.city)}</span>` : ""}
          </div>
        </div>
      `}

      <!-- Main Details Card -->
      <section class="card stack" style="gap:12px;">
        <div>
          <div class="stop-meta-row" style="margin-bottom:6px;">
            ${stop.time ? `<span class="stop-time" style="font-size:13px;">🕒 ${esc(stop.time)}</span>` : ""}
            ${stop.hours ? `<span class="hours-pill ${/^closed\b/i.test(stop.hours.trim()) ? "is-closed" : ""}">${/^closed\b/i.test(stop.hours.trim()) ? "⚠️" : "🕐"} ${esc(stop.hours)}</span>` : ""}
            ${stop.duration ? `<span class="pill">🚗 ${esc(stop.duration)}</span>` : ""}
            ${stop.cost > 0 ? `<span class="pill pill-accent">${esc(formatMoney(stop.cost, trip.currency))}${stop.paid ? " • Paid ✓" : ""}</span>` : ""}
          </div>
          <h2 class="stop-detail-title">${esc(stop.title)}</h2>
          <p class="small muted">
            ${esc([day.label, day.date ? formatShortDate(day.date) : "", day.title].filter(Boolean).join(" • "))}
          </p>
        </div>

        <div class="stop-links-row" style="margin-top:0;">
          <a class="btn btn-soft btn-sm" href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer">📍 Open in Google Maps</a>
          ${webHref ? `<a class="btn btn-ghost btn-sm" href="${esc(webHref)}" target="_blank" rel="noopener noreferrer">🌐 Visit Website</a>` : ""}
        </div>

        ${stop.notes ? `
          <div class="stop-detail-overview">
            <strong class="small muted" style="display:block; margin-bottom:4px;">Overview</strong>
            <p class="stop-detail-overview-text">${esc(stop.notes)}</p>
          </div>
        ` : ""}
      </section>

      <!-- Linked To-Do Items Section (Synced with Trip To-Do list) -->
      <section class="card stack" style="gap:10px;">
        <div class="row-between" style="flex-wrap:wrap; gap:8px;">
          <div>
            <h3 class="stop-detail-section-title">
              To-Do Items
              ${stopTodos.length ? `<span class="pill ${stopTodosDone === stopTodos.length ? "pill-accent" : ""}" style="margin-left:6px;">${stopTodosDone}/${stopTodos.length}</span>` : ""}
            </h3>
            <p class="small muted">Automatically synced with your Trip To-Do list.</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-detail-open-todo-tab">
            Open To-Do Tab &rarr;
          </button>
        </div>

        ${stopTodos.length ? `
          <div class="todo-list">
            ${stopTodos.map(td => {
              const catMeta = TODO_CATEGORIES.find(c => c.id === td.category) || TODO_CATEGORIES[0];
              return `
                <div class="todo-item ${td.done ? "is-done" : ""} ${td.priority === "high" && !td.done ? "is-high" : ""}">
                  <button
                    type="button"
                    class="todo-checkbox ${td.done ? "checked" : ""}"
                    data-detail-toggle-todo="${esc(td.id)}"
                    role="checkbox"
                    aria-checked="${td.done ? "true" : "false"}"
                    aria-label="Mark ${esc(td.title)} as ${td.done ? "incomplete" : "complete"}"
                  >${td.done ? "✓" : ""}</button>
                  <div class="todo-item-body" style="cursor:default;">
                    <div class="todo-item-title-row">
                      <span class="todo-item-title">${esc(td.title)}</span>
                      ${td.priority === "high" && !td.done ? `<span class="todo-prio-pill">High</span>` : ""}
                      <span class="pill" style="font-size:10.5px; padding:1px 7px;">${catMeta.icon} ${esc(catMeta.label)}</span>
                    </div>
                    ${td.dueDate ? `<span class="small muted">📅 ${esc(formatShortDate(td.dueDate))}</span>` : ""}
                    ${td.notes ? `<p class="small muted todo-item-notes">${esc(td.notes)}</p>` : ""}
                  </div>
                  <div class="todo-item-actions">
                    <button type="button" class="todo-action-btn danger" data-detail-delete-todo="${esc(td.id)}" title="Delete task" aria-label="Delete task">✕</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `
          <p class="small muted">No to-dos for this activity yet. Add one below and it will also appear in your Trip To-Do list.</p>
        `}

        <form id="detail-add-todo-form" class="stop-todo-draft-add">
          <select id="detail-todo-cat" class="control stop-todo-cat-select" aria-label="Task category">
            ${TODO_CATEGORIES.map(c => `
              <option value="${c.id}" ${detailTodoCategory === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
            `).join("")}
          </select>
          <input
            id="detail-todo-input"
            class="control"
            placeholder="Add a to-do (e.g. Book tickets, Reserve table…)"
            autocomplete="off"
          />
          <button type="submit" class="btn btn-soft btn-sm">+ Add</button>
        </form>
      </section>

      <!-- Travelers / People Section (works in BOTH Preview and Edit mode) -->
      <section class="card stack" style="gap:10px;">
        <div class="row-between" style="flex-wrap:wrap; gap:8px;">
          <div>
            <h3 class="stop-detail-section-title">People</h3>
            <p class="small muted">
              ${assignedIds.size === 0
                ? "Everyone is included. Tap a person to assign specific travelers."
                : `${assignedIds.size} ${assignedIds.size === 1 ? "person" : "people"} assigned. Tap to toggle.`}
            </p>
          </div>
          <button type="button" class="btn btn-soft btn-sm" id="btn-detail-toggle-add-person">
            ${showInlineAddPerson ? "Close" : "+ Add Person"}
          </button>
        </div>

        ${people.length ? `
          <div class="people-picker-row">
            ${people.map(p => `
              <button
                type="button"
                class="person-chip ${assignedIds.has(p.id) ? "active" : ""}"
                style="--person-color:${esc(p.color)};"
                data-detail-toggle-person="${esc(p.id)}"
              >
                <span class="person-dot"></span>${esc(p.name)}
              </button>
            `).join("")}
          </div>
        ` : `
          <p class="small muted">No people added yet. Tap "+ Add Person" to add a traveler right here.</p>
        `}

        ${showInlineAddPerson ? `
          <form id="detail-add-person-form" class="inline-person-form stack" style="gap:10px;">
            <div class="row">
              <input
                id="detail-new-person-name"
                class="control"
                placeholder="Person's name (e.g. Madison, Alex…)"
                autocomplete="off"
                required
              />
              <button type="submit" class="btn btn-primary btn-sm" style="white-space:nowrap;">Add</button>
            </div>
            <div class="person-color-picker">
              ${PERSON_COLORS.map(c => `
                <button
                  type="button"
                  class="person-swatch ${inlinePersonColor === c ? "active" : ""}"
                  style="background:${c};"
                  data-detail-pick-color="${c}"
                  aria-label="Color ${c}"
                ></button>
              `).join("")}
            </div>
          </form>
        ` : ""}
      </section>

      <!-- Personal Notes / Reviews Section (works in BOTH Preview and Edit mode) -->
      <section class="card stack" style="gap:14px;">
        <div class="row-between">
          <div>
            <h3 class="stop-detail-section-title">
              Personal Notes
              ${comments.length ? `<span class="pill" style="margin-left:6px;">${comments.length}</span>` : ""}
            </h3>
            <p class="small muted">Jot down personal notes, tips, or mini-reviews for this spot.</p>
          </div>
        </div>

        <!-- Add Note Composer -->
        <form id="detail-note-form" class="note-composer stack" style="gap:10px;">
          <div class="row-between" style="flex-wrap:wrap; gap:8px;">
            <div class="row" style="gap:6px;">
              <span class="small muted">Rating:</span>
              <div class="review-star-picker" role="group" aria-label="Optional rating">
                ${[1, 2, 3, 4, 5].map(n => `
                  <button
                    type="button"
                    class="review-star-btn ${n <= newNoteRating ? "active" : ""}"
                    data-pick-rating="${n}"
                    title="${n} ${n === 1 ? "star" : "stars"}"
                    aria-label="${n} ${n === 1 ? "star" : "stars"}"
                  >${n <= newNoteRating ? "★" : "☆"}</button>
                `).join("")}
              </div>
              ${newNoteRating > 0 ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-rating" style="padding:2px 7px; font-size:11px;">Clear</button>` : ""}
            </div>

            ${people.length ? `
              <select id="detail-note-author" class="control note-author-select" aria-label="Note author">
                <option value="">Personal Note</option>
                ${people.map(p => `
                  <option value="${esc(p.id)}" ${newNoteAuthorId === p.id ? "selected" : ""}>By ${esc(p.name)}</option>
                `).join("")}
              </select>
            ` : ""}
          </div>

          <textarea
            id="detail-note-text"
            class="control"
            placeholder="Write a personal note, review, must-try dish, or reminder…"
            rows="3"
          ></textarea>

          <div class="row" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-sm">Post Note</button>
          </div>
        </form>

        <!-- Notes Feed -->
        ${comments.length ? `
          <div class="notes-feed stack" style="gap:10px;">
            ${comments.map(c => {
              const authorPerson = c.authorId ? people.find(p => p.id === c.authorId) : null;
              const displayName = authorPerson?.name || c.authorName || "Personal Note";
              const avatarColor = authorPerson?.color || "";
              const initial = authorPerson?.name ? authorPerson.name.trim().charAt(0).toUpperCase() : "";
              const dateLabel = formatCommentDate(c.createdAt);
              return `
                <article class="note-review-card">
                  <div class="row-between" style="align-items:flex-start; gap:8px;">
                    <div class="row" style="gap:10px; min-width:0;">
                      <div class="note-avatar" ${avatarColor ? `style="background:${esc(avatarColor)}; color:#ffffff;"` : ""}>
                        ${initial ? esc(initial) : "📝"}
                      </div>
                      <div style="min-width:0;">
                        <div class="note-author-name">${esc(displayName)}</div>
                        <div class="row" style="gap:8px; flex-wrap:wrap;">
                          ${c.rating > 0 ? renderStarsDisplay(c.rating) : ""}
                          ${dateLabel ? `<span class="small muted">${esc(dateLabel)}</span>` : ""}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="note-delete-btn"
                      data-delete-note="${esc(c.id)}"
                      title="Delete note"
                      aria-label="Delete note"
                    >&times;</button>
                  </div>
                  <p class="note-review-body">${esc(c.text)}</p>
                </article>
              `;
            }).join("")}
          </div>
        ` : `
          <div class="notes-empty">
            <p class="small muted">No personal notes yet. Add one above!</p>
          </div>
        `}
      </section>
    </div>
  `;

  // Wire Detail Page Events
  container.querySelector("#btn-detail-back")?.addEventListener("click", () => {
    activeDetailStop = null;
    showInlineAddPerson = false;
    newNoteRating = 0;
    renderItineraryView(container, state, trip, modalApi);
  });

  container.querySelector("#btn-detail-star")?.addEventListener("click", () => {
    toggleStopStar(day.id, stop.id);
  });

  container.querySelector("#btn-detail-edit")?.addEventListener("click", () => {
    openStopModal(trip, day, stop, modalApi);
  });

  container.querySelector("#btn-detail-delete")?.addEventListener("click", () => {
    const linked = getTodosForStop(trip, stop.id);
    const msg = linked.length
      ? `Remove "${stop.title}"? Its ${linked.length} linked ${linked.length === 1 ? "to-do" : "to-dos"} will remain in your To-Do list.`
      : `Remove "${stop.title}"?`;
    if (confirm(msg)) {
      activeDetailStop = null;
      deleteStop(day.id, stop.id);
      toast("Stop removed");
    }
  });

  container.querySelector("#btn-detail-open-todo-tab")?.addEventListener("click", () => {
    setActiveTab("todo");
  });

  container.querySelectorAll("[data-detail-toggle-todo]").forEach(btn => {
    btn.addEventListener("click", () => {
      toggleTodo(btn.dataset.detailToggleTodo);
    });
  });

  container.querySelectorAll("[data-detail-delete-todo]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = stopTodos.find(t => t.id === btn.dataset.detailDeleteTodo);
      if (target && confirm(`Delete "${target.title}"?`)) {
        deleteTodo(target.id);
        toast("Task deleted");
      }
    });
  });

  container.querySelector("#detail-todo-cat")?.addEventListener("change", (e) => {
    detailTodoCategory = e.target.value;
  });

  container.querySelector("#detail-add-todo-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = container.querySelector("#detail-todo-input");
    const cat = container.querySelector("#detail-todo-cat")?.value || detailTodoCategory;
    const title = (inp?.value || "").trim();
    if (!title) {
      inp?.focus();
      return;
    }
    detailTodoCategory = cat;
    saveTodo({
      title,
      category: cat,
      stopId: stop.id,
      dayId: day.id,
      stopTitle: stop.title,
      link: stop.website || "",
      peopleIds: Array.isArray(stop.peopleIds) ? [...stop.peopleIds] : []
    });
    toast("Added to activity & To-Do list");
  });

  container.querySelectorAll("[data-detail-toggle-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      toggleStopPerson(day.id, stop.id, btn.dataset.detailTogglePerson);
    });
  });

  container.querySelector("#btn-detail-toggle-add-person")?.addEventListener("click", () => {
    showInlineAddPerson = !showInlineAddPerson;
    if (showInlineAddPerson) {
      inlinePersonColor = PERSON_COLORS[getPeople().length % PERSON_COLORS.length];
    }
    renderStopDetailPage(container, state, trip, day, stop, modalApi);
    if (showInlineAddPerson) {
      container.querySelector("#detail-new-person-name")?.focus();
    }
  });

  container.querySelectorAll("[data-detail-pick-color]").forEach(btn => {
    btn.addEventListener("click", () => {
      inlinePersonColor = btn.dataset.detailPickColor;
      container.querySelectorAll("[data-detail-pick-color]").forEach(b => {
        b.classList.toggle("active", b === btn);
      });
    });
  });

  container.querySelector("#detail-add-person-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const nameInput = container.querySelector("#detail-new-person-name");
    const name = (nameInput?.value || "").trim();
    if (!name) {
      toast("Enter a name first", true);
      return;
    }
    const created = savePerson({ name, color: inlinePersonColor });
    showInlineAddPerson = false;
    if (created) {
      toggleStopPerson(day.id, stop.id, created.id);
    }
    toast(`Added ${name}`);
  });

  container.querySelectorAll("[data-pick-rating]").forEach(btn => {
    btn.addEventListener("click", () => {
      const picked = Number(btn.dataset.pickRating);
      newNoteRating = newNoteRating === picked ? 0 : picked;
      const draft = container.querySelector("#detail-note-text")?.value || "";
      renderStopDetailPage(container, state, trip, day, stop, modalApi);
      const nextText = container.querySelector("#detail-note-text");
      if (nextText) nextText.value = draft;
    });
  });

  container.querySelector("#btn-clear-rating")?.addEventListener("click", () => {
    newNoteRating = 0;
    const draft = container.querySelector("#detail-note-text")?.value || "";
    renderStopDetailPage(container, state, trip, day, stop, modalApi);
    const nextText = container.querySelector("#detail-note-text");
    if (nextText) nextText.value = draft;
  });

  container.querySelector("#detail-note-author")?.addEventListener("change", (e) => {
    newNoteAuthorId = e.target.value;
  });

  container.querySelector("#detail-note-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const textEl = container.querySelector("#detail-note-text");
    const text = (textEl?.value || "").trim();
    if (!text) {
      toast("Write a note first", true);
      textEl?.focus();
      return;
    }
    const authorId = container.querySelector("#detail-note-author")?.value || "";
    addStopComment(day.id, stop.id, {
      text,
      authorId,
      rating: newNoteRating
    });
    newNoteRating = 0;
    toast("Note added");
  });

  container.querySelectorAll("[data-delete-note]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (confirm("Delete this personal note?")) {
        deleteStopComment(day.id, stop.id, btn.dataset.deleteNote);
        toast("Note deleted");
      }
    });
  });
}

/* =====================================================================
   MAIN ITINERARY VIEW
   ===================================================================== */
export function renderItineraryView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  // If a stop detail page is open for this trip, render it full-page
  if (activeDetailStop && activeDetailStop.tripId === trip.id) {
    const detailDay = trip.days.find(d => d.id === activeDetailStop.dayId);
    const detailStop = detailDay?.stops.find(s => s.id === activeDetailStop.stopId);
    if (detailDay && detailStop) {
      renderStopDetailPage(container, state, trip, detailDay, detailStop, modalApi);
      return;
    }
    activeDetailStop = null;
  } else if (activeDetailStop) {
    activeDetailStop = null;
  }

  const isEdit = state.ui.mode === "edit";
  const day = getActiveDay(trip);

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
        <div class="row-between" style="flex-wrap:wrap; gap:8px;">
          <div>
            <h3 class="section-title">${esc(day.title || day.label)}</h3>
            <p class="small muted">
              ${esc([day.label, day.date ? formatShortDate(day.date) : "", day.city].filter(Boolean).join(" • "))}
            </p>
          </div>
          ${isEdit ? `
            <div class="row" style="flex-wrap:wrap; gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" id="btn-edit-day">✎ Day</button>
              <button type="button" class="btn btn-soft btn-sm" id="btn-quick-add">⚡ Quick Add</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-add-stop">+ Add</button>
            </div>
          ` : ""}
        </div>

        ${day.totalDrive ? `
          <div style="margin-top:10px;">
            <span class="pill pill-accent">🚗 Total Drive: ${esc(day.totalDrive)}</span>
          </div>
        ` : ""}

        ${renderDayHotelQuickLinks(trip, day)}
      </div>

      <!-- Flights for this Day -->
      ${renderDayFlights(trip, day, isEdit)}

      <!-- Day Stops (Timeline Only) -->
      ${renderTimelineStops(trip, day, day.stops, isEdit)}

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

  container.querySelector("#btn-edit-day")?.addEventListener("click", () => {
    openDayModal(trip, day, modalApi);
  });

  container.querySelector("#btn-quick-add")?.addEventListener("click", () => {
    openQuickAddModal(trip, day, modalApi, { initialTab: "hotel" });
  });

  container.querySelector("#btn-add-stop")?.addEventListener("click", () => {
    openStopModal(trip, day, null, modalApi);
  });

  container.querySelector("#btn-add-idea")?.addEventListener("click", () => {
    openStopModal(trip, day, null, modalApi, { defaultAsIdea: true });
  });

  container.querySelector("#btn-import-ideas")?.addEventListener("click", () => {
    openQuickAddModal(trip, day, modalApi, { initialTab: "ideas" });
  });

  container.querySelectorAll("[data-keep-hotel-next]").forEach(btn => {
    btn.addEventListener("click", () => {
      const hotel = trip.hotels.find(h => h.id === btn.dataset.keepHotelNext);
      if (!hotel) return;
      keepHotelForNextDay(trip, day, {
        kind: "hotel",
        id: hotel.id,
        name: hotel.name,
        sourceDayId: day.id
      });
    });
  });

  container.querySelectorAll("[data-keep-hotel-stop-next]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = day.stops.find(s => s.id === btn.dataset.keepHotelStopNext);
      if (!target) return;
      keepHotelForNextDay(trip, day, {
        kind: "stop",
        id: target.id,
        name: target.title,
        sourceDayId: day.id
      });
    });
  });

  container.querySelectorAll("[data-send-idea]").forEach(btn => {
    btn.addEventListener("click", () => {
      const stopId = btn.dataset.sendIdea;
      openQuickAddModal(trip, day, modalApi, {
        initialTab: "ideas",
        preselectSourceDayId: day.id,
        preselectStopKey: `${day.id}::${stopId}`
      });
    });
  });

  container.querySelectorAll("[data-jump-hotel]").forEach(btn => {
    btn.addEventListener("click", () => {
      const el = document.getElementById(btn.dataset.jumpHotel);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("hotel-jump-highlight");
      // Force reflow so repeat clicks replay the highlight pulse
      void el.offsetWidth;
      el.classList.add("hotel-jump-highlight");
      setTimeout(() => el.classList.remove("hotel-jump-highlight"), 1500);
    });
  });

  container.querySelectorAll("[data-set-stop-time]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = day.stops.find(s => s.id === btn.dataset.setStopTime);
      if (target) openStopModal(trip, day, target, modalApi, { focusTime: true });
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

  container.querySelectorAll("[data-open-stop]").forEach(card => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) return;
      activeDetailStop = {
        tripId: trip.id,
        dayId: day.id,
        stopId: card.dataset.openStop
      };
      showInlineAddPerson = false;
      newNoteRating = 0;
      renderItineraryView(container, state, trip, modalApi);
      window.scrollTo({ top: 0, behavior: "smooth" });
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
      if (!target) return;
      const linked = getTodosForStop(trip, target.id);
      const msg = linked.length
        ? `Remove "${target.title}"? Its ${linked.length} linked ${linked.length === 1 ? "to-do" : "to-dos"} will remain in your To-Do list.`
        : `Remove "${target.title}"?`;
      if (confirm(msg)) {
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
