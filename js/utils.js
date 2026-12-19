export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") ? parsed.toString() : "";
  } catch (_) {
    return "";
  }
}

/**
 * If the user pasted an http(s) map URL, return it directly.
 * Otherwise treat it as an address/place name and build a Google Maps directions URL.
 */
export function buildMapUrl(input, cityName = "") {
  const raw = String(input || "").trim();
  if (!raw) return "";
  const direct = sanitizeUrl(raw);
  if (direct) return direct;
  const query = cityName ? `${raw}, ${cityName}` : raw;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

export function toast(msg, isError = false) {
  const box = document.getElementById("toast-box");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  document.body.classList.add("modal-open");
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
  const anyOpen = Array.from(document.querySelectorAll(".modal-backdrop"))
    .some(m => !m.classList.contains("hidden"));
  if (!anyOpen) document.body.classList.remove("modal-open");
}

export function formatShortDate(iso) {
  if (!iso) return "";
  const parts = String(iso).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateRange(start, end) {
  if (!start && !end) return "Dates TBD";
  if (start && !end) return formatShortDate(start);
  if (!start && end) return formatShortDate(end);
  const s = formatShortDate(start);
  const e = formatShortDate(end);
  return s === e ? s : `${s} – ${e}`;
}

export function formatMoney(amount, currency = "USD") {
  const val = Number(amount) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: val % 1 === 0 ? 0 : 2
    }).format(val);
  } catch (_) {
    return `$${val.toFixed(0)}`;
  }
}

/**
 * Compress a user-selected image file to a lightweight JPEG data URL
 * so it stays fast and well within Firestore's 1MB document limit.
 */
export function compressImageFile(file, maxWidth = 960, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
