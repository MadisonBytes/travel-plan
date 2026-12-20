import {
  TODO_CATEGORIES,
  clearCompletedTodos,
  deleteTodo,
  findStopById,
  getPeople,
  saveTodo,
  toggleTodo
} from "../store.js";
import { esc, formatShortDate, sanitizeUrl, toast } from "../utils.js";

const STARTER_PACKS = [
  {
    id: "transit",
    title: "Transit & Tickets",
    icon: "🎟️",
    desc: "Train passes, seat selection, transfers & passes",
    items: [
      { title: "Book train / transit tickets", category: "tickets", priority: "high" },
      { title: "Confirm airport transfer or rental car", category: "tickets", priority: "normal" },
      { title: "Select seats & check baggage allowance", category: "tickets", priority: "normal" },
      { title: "Save digital boarding passes & confirmations", category: "documents", priority: "normal" }
    ]
  },
  {
    id: "packing",
    title: "Packing Basics",
    icon: "🎒",
    desc: "Chargers, adapter, meds & daily essentials",
    items: [
      { title: "Phone charger & portable power bank", category: "packing", priority: "high" },
      { title: "Universal travel power adapter", category: "packing", priority: "normal" },
      { title: "Medications & travel first-aid basics", category: "packing", priority: "high" },
      { title: "Weather-appropriate layers & rain jacket", category: "packing", priority: "normal" },
      { title: "Reusable water bottle & daypack", category: "packing", priority: "normal" }
    ]
  },
  {
    id: "prep",
    title: "Pre-Departure Prep",
    icon: "📄",
    desc: "Passport, eSIM, offline maps & home prep",
    items: [
      { title: "Check passport expiration & entry requirements", category: "documents", priority: "high" },
      { title: "Set up eSIM or international phone plan", category: "documents", priority: "high" },
      { title: "Download offline Google Maps for destinations", category: "before", priority: "normal" },
      { title: "Notify bank / credit cards of travel dates", category: "documents", priority: "normal" },
      { title: "Arrange mail, plants, or pet care at home", category: "before", priority: "normal" }
    ]
  }
];

let quickCategory = "tickets";
let showTemplates = false;

function getCatMeta(id) {
  return TODO_CATEGORIES.find(c => c.id === id) || TODO_CATEGORIES[0];
}

function renderPeopleBadgesHtml(peopleIds = []) {
  const people = getPeople();
  if (!peopleIds.length || !people.length) return "";
  const matched = peopleIds
    .map(id => people.find(p => p.id === id))
    .filter(Boolean);
  if (!matched.length) return "";
  return `
    <div class="people-badges-row" style="margin:2px 0 0;">
      ${matched.map(p => `
        <span class="person-badge" style="--person-color:${esc(p.color)};">
          <span class="person-dot"></span>${esc(p.name)}
        </span>
      `).join("")}
    </div>
  `;
}

export function openTodoModal(trip, todo = null, modalApi) {
  const { showModal, closeActiveModal, openPeopleModal } = modalApi;
  const isEditing = Boolean(todo);
  let priority = todo?.priority === "high" ? "high" : "normal";
  const selectedPeopleIds = new Set(todo?.peopleIds || []);
  const people = getPeople();
  const daysWithStops = (trip?.days || []).filter(d => Array.isArray(d.stops) && d.stops.length > 0);

  const sheet = showModal({
    title: isEditing ? "Edit To-Do" : "Add To-Do",
    bodyHtml: `
      <form id="todo-form" class="stack">
        <div class="field">
          <label for="todo-title">Task *</label>
          <input
            id="todo-title"
            class="control"
            required
            placeholder="e.g. Book Shinkansen tickets, Pack rain jacket…"
            value="${esc(todo?.title || "")}"
          />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="todo-cat">Category</label>
            <select id="todo-cat" class="control">
              ${TODO_CATEGORIES.map(c => `
                <option value="${c.id}" ${(todo?.category || quickCategory) === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="todo-due">Due Date (optional)</label>
            <input id="todo-due" type="date" class="control" value="${esc(todo?.dueDate || "")}" />
          </div>
        </div>

        <div class="field">
          <label>Priority</label>
          <div class="priority-toggle" role="group" aria-label="Task priority">
            <button type="button" class="priority-btn ${priority === "normal" ? "active" : ""}" data-todo-prio="normal">Normal</button>
            <button type="button" class="priority-btn ${priority === "high" ? "active must" : ""}" data-todo-prio="high">⚡ High Priority</button>
          </div>
        </div>

        <div class="field">
          <div class="row-between">
            <label>Assign To (optional)</label>
            <button type="button" class="btn btn-ghost btn-sm" id="todo-manage-people" style="padding:3px 8px; font-size:11.5px;">+ People</button>
          </div>
          ${people.length ? `
            <div class="people-picker-row">
              ${people.map(p => `
                <button
                  type="button"
                  class="person-chip ${selectedPeopleIds.has(p.id) ? "active" : ""}"
                  style="--person-color:${esc(p.color)};"
                  data-todo-person="${esc(p.id)}"
                >
                  <span class="person-dot"></span>${esc(p.name)}
                </button>
              `).join("")}
            </div>
          ` : `<p class="small muted">No people added yet. Tap "+ People" to assign tasks to travelers.</p>`}
        </div>

        <div class="field">
          <label for="todo-link">Reference / Booking Link (optional)</label>
          <input id="todo-link" class="control" placeholder="https://…" value="${esc(todo?.link || "")}" />
        </div>

        ${daysWithStops.length ? `
          <div class="field">
            <label for="todo-stop">Linked Activity (optional)</label>
            <select id="todo-stop" class="control">
              <option value="">— Not linked to a specific activity —</option>
              ${daysWithStops.map(d => `
                <optgroup label="${esc([d.label, d.title].filter(Boolean).join(" • "))}">
                  ${d.stops.map(s => `
                    <option value="${esc(s.id)}" ${todo?.stopId === s.id ? "selected" : ""}>${esc(s.title)}</option>
                  `).join("")}
                </optgroup>
              `).join("")}
            </select>
          </div>
        ` : ""}

        <div class="field">
          <label for="todo-notes">Notes (optional)</label>
          <textarea id="todo-notes" class="control" placeholder="Confirmation #, quantity, reminder…">${esc(todo?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      ${isEditing ? `<button type="button" class="btn btn-danger" id="btn-delete-todo-modal" style="margin-right:auto;">Delete</button>` : ""}
      <button type="button" class="btn btn-ghost" id="todo-cancel">Cancel</button>
      <button type="submit" form="todo-form" class="btn btn-primary">${isEditing ? "Save" : "Add Task"}</button>
    `
  });

  sheet.querySelectorAll("[data-todo-prio]").forEach(btn => {
    btn.addEventListener("click", () => {
      priority = btn.dataset.todoPrio;
      sheet.querySelectorAll("[data-todo-prio]").forEach(b => {
        const active = b.dataset.todoPrio === priority;
        b.classList.toggle("active", active);
        b.classList.toggle("must", active && priority === "high");
      });
    });
  });

  sheet.querySelectorAll("[data-todo-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.todoPerson;
      if (selectedPeopleIds.has(id)) selectedPeopleIds.delete(id);
      else selectedPeopleIds.add(id);
      btn.classList.toggle("active", selectedPeopleIds.has(id));
    });
  });

  sheet.querySelector("#todo-manage-people")?.addEventListener("click", () => {
    openPeopleModal?.({ onDone: () => openTodoModal(trip, todo, modalApi) });
  });

  sheet.querySelector("#todo-cancel")?.addEventListener("click", closeActiveModal);

  sheet.querySelector("#btn-delete-todo-modal")?.addEventListener("click", () => {
    if (todo && confirm(`Delete "${todo.title}"?`)) {
      deleteTodo(todo.id);
      closeActiveModal();
      toast("Task deleted");
    }
  });

  sheet.querySelector("#todo-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = sheet.querySelector("#todo-title").value.trim();
    if (!title) {
      toast("Please enter a task", true);
      return;
    }
    const category = sheet.querySelector("#todo-cat").value;
    const selectedStopId = sheet.querySelector("#todo-stop")?.value || "";
    const linkedMatch = selectedStopId ? findStopById(trip, selectedStopId) : null;
    quickCategory = category;
    saveTodo({
      id: todo?.id,
      title,
      category,
      dueDate: sheet.querySelector("#todo-due").value,
      priority,
      peopleIds: [...selectedPeopleIds],
      link: sheet.querySelector("#todo-link").value.trim(),
      notes: sheet.querySelector("#todo-notes").value.trim(),
      stopId: linkedMatch ? linkedMatch.stop.id : "",
      dayId: linkedMatch ? linkedMatch.day.id : "",
      stopTitle: linkedMatch ? linkedMatch.stop.title : "",
      done: todo?.done || false
    });
    closeActiveModal();
    toast(isEditing ? "Task updated" : "Task added");
  });
}

function renderStarterPacksHtml() {
  return `
    <section class="card stack todo-packs-card" style="gap:12px;">
      <div class="row-between">
        <div>
          <strong style="display:block; font-size:15px;">Quick-Start Checklists</strong>
          <span class="small muted">Tap a pack to add common travel tasks to your trip.</span>
        </div>
      </div>
      <div class="todo-packs-grid">
        ${STARTER_PACKS.map(pack => `
          <button type="button" class="todo-pack-btn" data-apply-pack="${esc(pack.id)}">
            <span class="todo-pack-icon">${pack.icon}</span>
            <span class="todo-pack-info">
              <strong>${esc(pack.title)}</strong>
              <span class="small muted">${esc(pack.desc)}</span>
            </span>
            <span class="todo-pack-plus">+${pack.items.length}</span>
          </button>
        `).join("")}
      </div>
    </section>
  `;
}

export function renderTodoView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  const isEdit = state.ui.mode === "edit";
  const todos = Array.isArray(trip.todos) ? trip.todos : [];
  const totalCount = todos.length;
  const doneCount = todos.filter(t => t.done).length;
  const remainingCount = totalCount - doneCount;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  // Group todos by category in defined order
  const groups = TODO_CATEGORIES
    .map(cat => {
      const items = todos
        .filter(t => (t.category || "general") === cat.id)
        .sort((a, b) => {
          if (a.done !== b.done) return a.done ? 1 : -1;
          if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
          return 0;
        });
      return { cat, items };
    })
    .filter(g => g.items.length > 0);

  container.innerHTML = `
    <div class="stack">
      <!-- Header & Readiness Progress Card -->
      <section class="card stack" style="gap:12px;">
        <div class="row-between" style="flex-wrap:wrap; gap:10px;">
          <div>
            <h2 class="section-title">Trip To-Do</h2>
            <p class="small muted">
              ${totalCount === 0
                ? "Track tickets, packing, docs & activity to-dos (auto-synced from your itinerary)."
                : remainingCount === 0
                  ? "All caught up — you're ready to go!"
                  : `${remainingCount} ${remainingCount === 1 ? "task" : "tasks"} remaining • Activity to-dos sync here automatically`}
            </p>
          </div>
          <div class="row" style="gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-sm" id="btn-toggle-packs">
              ${showTemplates ? "Hide Packs" : "✨ Starter Packs"}
            </button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-new-todo">+ Add Task</button>
          </div>
        </div>

        ${totalCount > 0 ? `
          <div class="stack" style="gap:6px;">
            <div class="row-between small">
              <span class="muted"><strong>${doneCount}</strong> of <strong>${totalCount}</strong> completed</span>
              <strong style="color:var(--accent);">${pct}%</strong>
            </div>
            <div class="budget-bar-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
              <div class="budget-bar-fill" style="width:${pct}%;"></div>
            </div>
          </div>
        ` : ""}

        <!-- Quick-Add Bar -->
        <form id="todo-quick-add" class="todo-quick-form">
          <select id="todo-quick-cat" class="control todo-quick-cat" aria-label="Task category">
            ${TODO_CATEGORIES.map(c => `
              <option value="${c.id}" ${quickCategory === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
            `).join("")}
          </select>
          <input
            id="todo-quick-input"
            class="control todo-quick-input"
            placeholder="Quick add (e.g. Train tickets, Pack adapter…)"
            autocomplete="off"
          />
          <button type="submit" class="btn btn-soft btn-sm todo-quick-submit">Add</button>
        </form>
      </section>

      <!-- Starter Packs (auto-shown when empty or toggled) -->
      ${(totalCount === 0 || showTemplates) ? renderStarterPacksHtml() : ""}

      <!-- Categorized Checklist Sections -->
      ${groups.length ? groups.map(({ cat, items }) => {
        const catDone = items.filter(i => i.done).length;
        return `
          <section class="card stack todo-group-card" style="gap:10px;">
            <div class="row-between">
              <div class="row" style="gap:8px;">
                <span class="todo-group-icon" aria-hidden="true">${cat.icon}</span>
                <h3 class="todo-group-title">${esc(cat.label)}</h3>
              </div>
              <span class="pill ${catDone === items.length ? "pill-accent" : ""}">
                ${catDone}/${items.length}
              </span>
            </div>

            <div class="todo-list">
              ${items.map(item => {
                const safeLink = sanitizeUrl(item.link);
                const linkedStop = item.stopId ? findStopById(trip, item.stopId) : null;
                return `
                  <div class="todo-item ${item.done ? "is-done" : ""} ${item.priority === "high" && !item.done ? "is-high" : ""}">
                    <button
                      type="button"
                      class="todo-checkbox ${item.done ? "checked" : ""}"
                      data-toggle-todo="${esc(item.id)}"
                      role="checkbox"
                      aria-checked="${item.done ? "true" : "false"}"
                      aria-label="Mark ${esc(item.title)} as ${item.done ? "incomplete" : "complete"}"
                    >
                      ${item.done ? "✓" : ""}
                    </button>

                    <div class="todo-item-body" data-edit-todo="${esc(item.id)}">
                      <div class="todo-item-title-row">
                        <span class="todo-item-title">${esc(item.title)}</span>
                        ${item.priority === "high" && !item.done ? `<span class="todo-prio-pill">High</span>` : ""}
                      </div>

                      ${(linkedStop || item.dueDate || safeLink) ? `
                        <div class="todo-item-meta">
                          ${linkedStop ? `
                            <button
                              type="button"
                              class="link-chip todo-activity-chip"
                              data-open-linked-stop="${esc(linkedStop.stop.id)}"
                              data-open-linked-day="${esc(linkedStop.day.id)}"
                              title="Open activity in Itinerary"
                            >📍 ${esc(linkedStop.day.label)} • ${esc(linkedStop.stop.title)}</button>
                          ` : ""}
                          ${item.dueDate ? `<span class="small muted">📅 ${esc(formatShortDate(item.dueDate))}</span>` : ""}
                          ${safeLink ? `<a class="link-chip" href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" style="padding:2px 8px; font-size:11px;">🔗 Link</a>` : ""}
                        </div>
                      ` : ""}

                      ${renderPeopleBadgesHtml(item.peopleIds)}
                      ${item.notes ? `<p class="small muted todo-item-notes">${esc(item.notes)}</p>` : ""}
                    </div>

                    <div class="todo-item-actions">
                      <button type="button" class="todo-action-btn" data-edit-todo="${esc(item.id)}" title="Edit task" aria-label="Edit task">✎</button>
                      ${isEdit ? `<button type="button" class="todo-action-btn danger" data-delete-todo="${esc(item.id)}" title="Delete task" aria-label="Delete task">✕</button>` : ""}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </section>
        `;
      }).join("") : `
        <div class="empty-state">
          <h3>Your trip checklist is empty</h3>
          <p class="small">Add a task above or tap a Quick-Start Checklist to get rolling.</p>
        </div>
      `}

      ${doneCount > 0 ? `
        <div class="row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-completed">
            Clear ${doneCount} Completed
          </button>
        </div>
      ` : ""}
    </div>
  `;

  // Wire events
  container.querySelector("#btn-new-todo")?.addEventListener("click", () => {
    openTodoModal(trip, null, modalApi);
  });

  container.querySelector("#btn-toggle-packs")?.addEventListener("click", () => {
    showTemplates = !showTemplates;
    renderTodoView(container, state, trip, modalApi);
  });

  container.querySelector("#todo-quick-cat")?.addEventListener("change", (e) => {
    quickCategory = e.target.value;
  });

  container.querySelector("#todo-quick-add")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = container.querySelector("#todo-quick-input");
    const cat = container.querySelector("#todo-quick-cat")?.value || quickCategory;
    const title = (input?.value || "").trim();
    if (!title) {
      input?.focus();
      return;
    }
    quickCategory = cat;
    saveTodo({ title, category: cat });
    toast("Task added");
  });

  container.querySelectorAll("[data-apply-pack]").forEach(btn => {
    btn.addEventListener("click", () => {
      const pack = STARTER_PACKS.find(p => p.id === btn.dataset.applyPack);
      if (!pack) return;
      const existingTitles = new Set(todos.map(t => t.title.trim().toLowerCase()));
      let added = 0;
      pack.items.forEach(item => {
        if (!existingTitles.has(item.title.trim().toLowerCase())) {
          saveTodo(item);
          added++;
        }
      });
      if (added > 0) {
        showTemplates = false;
        toast(`Added ${added} ${added === 1 ? "task" : "tasks"} from ${pack.title}`);
      } else {
        toast("Those tasks are already on your list");
      }
    });
  });

  container.querySelectorAll("[data-toggle-todo]").forEach(btn => {
    btn.addEventListener("click", () => {
      toggleTodo(btn.dataset.toggleTodo);
    });
  });

  container.querySelectorAll("[data-open-linked-stop]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const stopId = btn.dataset.openLinkedStop;
      const dayId = btn.dataset.openLinkedDay;
      if (stopId && dayId) {
        modalApi.openStopDetail?.(trip.id, dayId, stopId);
      }
    });
  });

  container.querySelectorAll("[data-edit-todo]").forEach(el => {
    el.addEventListener("click", (e) => {
      if (e.target.closest("a, button") && el.classList.contains("todo-item-body")) return;
      const target = todos.find(t => t.id === el.dataset.editTodo);
      if (target) openTodoModal(trip, target, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-todo]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = todos.find(t => t.id === btn.dataset.deleteTodo);
      if (target && confirm(`Delete "${target.title}"?`)) {
        deleteTodo(target.id);
        toast("Task deleted");
      }
    });
  });

  container.querySelector("#btn-clear-completed")?.addEventListener("click", () => {
    if (confirm(`Remove all ${doneCount} completed tasks?`)) {
      clearCompletedTodos();
      toast("Cleared completed tasks");
    }
  });
}
