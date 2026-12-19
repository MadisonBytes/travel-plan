import {
  computeTripBudget,
  deleteExpense,
  saveExpense,
  updateTrip
} from "../store.js";
import {
  esc,
  formatMoney,
  formatShortDate,
  toast
} from "../utils.js";

const EXPENSE_CATEGORIES = [
  { id: "lodging", label: "Lodging", icon: "🏨", color: "#2b5b84" },
  { id: "transit", label: "Transit & Gas", icon: "✈️", color: "#e67e22" },
  { id: "food", label: "Food & Drink", icon: "🍜", color: "#d61f52" },
  { id: "activity", label: "Activities", icon: "🎢", color: "#2f855a" },
  { id: "shopping", label: "Shopping", icon: "🛍️", color: "#805ad5" },
  { id: "misc", label: "Other", icon: "🧾", color: "#718096" }
];

function getCatMeta(id) {
  return EXPENSE_CATEGORIES.find(c => c.id === id) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
}

/* =====================================================================
   BUDGET GOAL MODAL
   ===================================================================== */
function openBudgetGoalModal(trip, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const sheet = showModal({
    title: "Edit Budget Goal",
    bodyHtml: `
      <form id="budget-goal-form" class="stack">
        <div class="form-grid-2">
          <div class="field">
            <label for="bg-limit">Target Budget</label>
            <input id="bg-limit" type="number" min="0" step="10" class="control" value="${trip.budgetLimit || ""}" placeholder="2500" />
          </div>
          <div class="field">
            <label for="bg-curr">Currency</label>
            <select id="bg-curr" class="control">
              ${["USD", "EUR", "GBP", "JPY", "CAD", "AUD"].map(c => `
                <option value="${c}" ${trip.currency === c ? "selected" : ""}>${c}</option>
              `).join("")}
            </select>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="bg-cancel">Cancel</button>
      <button type="submit" form="budget-goal-form" class="btn btn-primary">Save</button>
    `
  });

  sheet.querySelector("#bg-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelector("#budget-goal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    updateTrip(trip.id, {
      budgetLimit: Number(sheet.querySelector("#bg-limit").value) || 0,
      currency: sheet.querySelector("#bg-curr").value
    });
    closeActiveModal();
    toast("Budget target updated");
  });
}

/* =====================================================================
   EXTRA EXPENSE MODAL
   ===================================================================== */
function openExpenseModal(trip, expense = null, modalApi) {
  const { showModal, closeActiveModal } = modalApi;
  const isEditing = Boolean(expense);

  const sheet = showModal({
    title: isEditing ? "Edit Expense" : "Add Extra Expense",
    bodyHtml: `
      <form id="expense-form" class="stack">
        <div class="field">
          <label for="exp-title">Expense Name *</label>
          <input id="exp-title" class="control" required placeholder="e.g. Gas, JR Pass, Souvenirs, Travel Insurance" value="${esc(expense?.title || "")}" />
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="exp-cat">Category</label>
            <select id="exp-cat" class="control">
              ${EXPENSE_CATEGORIES.map(c => `
                <option value="${c.id}" ${(expense?.category || "misc") === c.id ? "selected" : ""}>${c.icon} ${c.label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label for="exp-date">Date (optional)</label>
            <input id="exp-date" type="date" class="control" value="${esc(expense?.date || "")}" />
          </div>
        </div>

        <div class="field">
          <label for="exp-amount">Amount (${esc(trip.currency)}) *</label>
          <div class="row">
            <input id="exp-amount" type="number" min="0" step="0.5" required class="control" placeholder="0" value="${expense?.amount ? esc(expense.amount) : ""}" />
            <label class="row small" style="white-space:nowrap; cursor:pointer;">
              <input id="exp-paid" type="checkbox" ${expense?.paid ? "checked" : ""} /> Paid
            </label>
          </div>
        </div>

        <div class="field">
          <label for="exp-notes">Notes</label>
          <textarea id="exp-notes" class="control" placeholder="Split with friends, receipt info…">${esc(expense?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-ghost" id="exp-cancel">Cancel</button>
      <button type="submit" form="expense-form" class="btn btn-primary">${isEditing ? "Save Expense" : "Add Expense"}</button>
    `
  });

  sheet.querySelector("#exp-cancel").addEventListener("click", closeActiveModal);
  sheet.querySelector("#expense-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = sheet.querySelector("#exp-title").value.trim();
    const amount = Number(sheet.querySelector("#exp-amount").value) || 0;
    if (!title) {
      toast("Please enter an expense name", true);
      return;
    }
    saveExpense({
      id: expense?.id,
      title,
      category: sheet.querySelector("#exp-cat").value,
      date: sheet.querySelector("#exp-date").value,
      amount,
      paid: sheet.querySelector("#exp-paid").checked,
      notes: sheet.querySelector("#exp-notes").value.trim()
    });
    closeActiveModal();
    toast(isEditing ? "Expense updated" : "Expense added");
  });
}

/* =====================================================================
   PURE SVG DONUT CHART
   ===================================================================== */
function renderDonutSvg(totals, estimated, currency) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const segments = EXPENSE_CATEGORIES
    .map(c => ({ ...c, value: totals[c.id] || 0 }))
    .filter(s => s.value > 0);

  const circles = segments.length
    ? segments.map(s => {
        const frac = s.value / estimated;
        const dash = frac * circumference;
        const el = `<circle
          cx="68" cy="68" r="${radius}"
          fill="none"
          stroke="${s.color}"
          stroke-width="18"
          stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
        />`;
        offset += dash;
        return el;
      }).join("")
    : `<circle cx="68" cy="68" r="${radius}" fill="none" stroke="var(--border)" stroke-width="18" />`;

  return `
    <div class="donut-wrap">
      <svg viewBox="0 0 136 136" class="donut-svg" aria-hidden="true">
        <g transform="rotate(-90 68 68)">
          ${circles}
        </g>
      </svg>
      <div class="donut-center">
        <span class="small muted">Total</span>
        <strong>${esc(formatMoney(estimated, currency))}</strong>
      </div>
    </div>
  `;
}

/* =====================================================================
   MAIN BUDGET VIEW
   ===================================================================== */
export function renderBudgetView(container, state, trip, modalApi) {
  if (!trip) {
    container.innerHTML = `<div class="empty-state"><h3>No trip selected</h3></div>`;
    return;
  }

  const isEdit = state.ui.mode === "edit";
  const budget = computeTripBudget(trip);
  const { totals, estimated, paid, limit } = budget;
  const unpaid = Math.max(0, estimated - paid);
  const remaining = limit > 0 ? limit - estimated : 0;
  const isOver = limit > 0 && estimated > limit;
  const pctUsed = limit > 0 ? Math.min(100, Math.round((estimated / limit) * 100)) : 0;
  const pctPaid = estimated > 0 ? Math.min(100, Math.round((paid / estimated) * 100)) : 0;

  const dayRows = trip.days.map(d => {
    const dayTotal = d.stops.reduce((sum, s) => sum + (Number(s.cost) || 0), 0);
    return {
      label: d.label,
      title: d.title,
      stopsCount: d.stops.length,
      total: dayTotal
    };
  });
  const maxDayTotal = Math.max(1, ...dayRows.map(d => d.total));

  container.innerHTML = `
    <div class="stack">
      <!-- OVERVIEW CARD -->
      <section class="card budget-hero">
        <div class="row-between" style="align-items:flex-start;">
          <div>
            <span class="small muted">Trip Cost Analysis</span>
            <h2 class="budget-big-num">${esc(formatMoney(estimated, trip.currency))}</h2>
            <p class="small muted">
              ${limit > 0
                ? (isOver
                    ? `Over budget by ${esc(formatMoney(Math.abs(remaining), trip.currency))}`
                    : `${esc(formatMoney(remaining, trip.currency))} remaining of ${esc(formatMoney(limit, trip.currency))} goal`)
                : "No budget target set yet"}
            </p>
          </div>
          ${isEdit ? `<button type="button" class="btn btn-soft btn-sm" id="btn-edit-goal">✎ Goal</button>` : ""}
        </div>

        ${limit > 0 ? `
          <div class="budget-bar-track" style="margin-top:12px;">
            <div class="budget-bar-fill ${isOver ? "over" : ""}" style="width:${pctUsed}%;"></div>
          </div>
          <div class="row-between small muted" style="margin-top:6px;">
            <span>${pctUsed}% of target</span>
            <span>Goal: ${esc(formatMoney(limit, trip.currency))}</span>
          </div>
        ` : ""}

        <div class="budget-stat-grid">
          <div class="budget-stat-box">
            <span class="small muted">Paid So Far</span>
            <strong>${esc(formatMoney(paid, trip.currency))}</strong>
            <span class="small muted">${pctPaid}% paid</span>
          </div>
          <div class="budget-stat-box">
            <span class="small muted">Left to Pay</span>
            <strong>${esc(formatMoney(unpaid, trip.currency))}</strong>
            <span class="small muted">Estimated unpaid</span>
          </div>
        </div>
      </section>

      <!-- CATEGORY BREAKDOWN -->
      <section class="card">
        <h3 class="section-title" style="margin-bottom:12px;">Spending by Category</h3>
        <div class="budget-breakdown-layout">
          ${renderDonutSvg(totals, estimated, trip.currency)}
          <div class="budget-legend">
            ${EXPENSE_CATEGORIES.map(c => {
              const val = totals[c.id] || 0;
              const pct = estimated > 0 ? Math.round((val / estimated) * 100) : 0;
              return `
                <div class="legend-row">
                  <div class="row" style="gap:8px; min-width:0;">
                    <span class="legend-dot" style="background:${c.color};"></span>
                    <span class="legend-label">${c.icon} ${esc(c.label)}</span>
                  </div>
                  <div class="row" style="gap:8px;">
                    <span class="small muted">${pct}%</span>
                    <strong>${esc(formatMoney(val, trip.currency))}</strong>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
        <p class="small muted" style="margin-top:12px;">
          Auto-calculated from your Hotels, Flights, Itinerary stops, and Extra Expenses below.
        </p>
      </section>

      <!-- PER-DAY SPENDING -->
      <section class="card">
        <h3 class="section-title" style="margin-bottom:10px;">Per-Day Itinerary Costs</h3>
        <div class="stack" style="gap:8px;">
          ${dayRows.map(d => {
            const barW = d.total > 0 ? Math.max(4, Math.round((d.total / maxDayTotal) * 100)) : 0;
            return `
              <div class="day-cost-row">
                <div class="row-between" style="margin-bottom:4px;">
                  <span class="small"><strong>${esc(d.label)}</strong>${d.title ? ` — ${esc(d.title)}` : ""}</span>
                  <strong class="small">${esc(formatMoney(d.total, trip.currency))}</strong>
                </div>
                <div class="budget-bar-track" style="height:6px;">
                  <div class="budget-bar-fill" style="width:${barW}%;"></div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </section>

      <!-- STANDALONE EXTRA EXPENSES -->
      <section class="stack">
        <div class="row-between">
          <div>
            <h3 class="section-title">Extra Expenses</h3>
            <p class="small muted">Gas, rail passes, insurance, souvenirs, or anything not in a day stop.</p>
          </div>
          ${isEdit ? `<button type="button" class="btn btn-primary btn-sm" id="btn-add-expense">+ Expense</button>` : ""}
        </div>

        ${trip.expenses.length ? `
          <div class="stack" style="gap:10px;">
            ${trip.expenses.map(e => {
              const cat = getCatMeta(e.category);
              return `
                <article class="card expense-row-card">
                  <div class="row-between" style="align-items:flex-start;">
                    <div class="row" style="align-items:flex-start; gap:10px;">
                      <span class="expense-icon">${cat.icon}</span>
                      <div>
                        <div class="sched-title">${esc(e.title)}</div>
                        <div class="small muted">
                          ${esc([cat.label, e.date ? formatShortDate(e.date) : ""].filter(Boolean).join(" • "))}
                        </div>
                        ${e.notes ? `<p class="small muted" style="margin-top:4px;">${esc(e.notes)}</p>` : ""}
                      </div>
                    </div>
                    <div style="text-align:right;">
                      <strong>${esc(formatMoney(e.amount, trip.currency))}</strong>
                      <div>
                        <span class="pill ${e.paid ? "pill-accent" : ""}" style="margin-top:4px;">${e.paid ? "Paid ✓" : "Unpaid"}</span>
                      </div>
                    </div>
                  </div>
                  ${isEdit ? `
                    <div class="stop-edit-bar">
                      <button type="button" class="btn btn-ghost btn-sm" data-toggle-paid="${esc(e.id)}">${e.paid ? "Mark Unpaid" : "Mark Paid"}</button>
                      <button type="button" class="btn btn-soft btn-sm" data-edit-exp="${esc(e.id)}">✎ Edit</button>
                      <button type="button" class="btn btn-danger btn-sm" data-delete-exp="${esc(e.id)}">✕</button>
                    </div>
                  ` : ""}
                </article>
              `;
            }).join("")}
          </div>
        ` : `
          <div class="empty-state">
            <h3>No extra expenses yet</h3>
            <p class="small">${isEdit ? "Tap + Expense to track gas, passes, souvenirs, or other costs." : "Switch to Edit mode to add extra trip expenses."}</p>
          </div>
        `}
      </section>
    </div>
  `;

  // Wire events
  container.querySelector("#btn-edit-goal")?.addEventListener("click", () => {
    openBudgetGoalModal(trip, modalApi);
  });

  container.querySelector("#btn-add-expense")?.addEventListener("click", () => {
    openExpenseModal(trip, null, modalApi);
  });

  container.querySelectorAll("[data-toggle-paid]").forEach(btn => {
    btn.addEventListener("click", () => {
      const exp = trip.expenses.find(x => x.id === btn.dataset.togglePaid);
      if (exp) saveExpense({ ...exp, paid: !exp.paid });
    });
  });

  container.querySelectorAll("[data-edit-exp]").forEach(btn => {
    btn.addEventListener("click", () => {
      const exp = trip.expenses.find(x => x.id === btn.dataset.editExp);
      if (exp) openExpenseModal(trip, exp, modalApi);
    });
  });

  container.querySelectorAll("[data-delete-exp]").forEach(btn => {
    btn.addEventListener("click", () => {
      const exp = trip.expenses.find(x => x.id === btn.dataset.deleteExp);
      if (exp && confirm(`Delete "${exp.title}"?`)) {
        deleteExpense(exp.id);
        toast("Expense deleted");
      }
    });
  });
}
