export const THEME_PRESETS = [
  {
    id: "japan-mist",
    name: "Japan Mist & Indigo",
    scheme: "light",
    swatch: ["#e7edea", "#1b3b5f", "#64869e"],
    vars: {
      "--bg": "#e7edea",
      "--surface": "#fafbf8",
      "--surface-2": "#eef3f0",
      "--border": "rgba(27, 59, 95, 0.14)",
      "--text": "#132942",
      "--text-muted": "#4f677d",
      "--accent": "#1b3b5f",
      "--accent-soft": "rgba(27, 59, 95, 0.12)",
      "--accent-ink": "#ffffff",
      "--nav-bg": "rgba(250, 251, 248, 0.92)",
      "--font-display": "'Fraunces', Georgia, serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "20px",
      "--shadow-card": "0 8px 24px rgba(27, 59, 95, 0.08)"
    },
    themeColor: "#e7edea"
  },
  {
    id: "roadtrip-sun",
    name: "Road Trip Sunburst",
    scheme: "light",
    swatch: ["#f6b71d", "#d81b4a", "#fffdf4"],
    vars: {
      "--bg": "#f6b71d",
      "--surface": "#fffdf4",
      "--surface-2": "#fef3c7",
      "--border": "rgba(180, 28, 68, 0.18)",
      "--text": "#2c1810",
      "--text-muted": "#6e4736",
      "--accent": "#d81b4a",
      "--accent-soft": "rgba(216, 27, 74, 0.14)",
      "--accent-ink": "#ffffff",
      "--nav-bg": "rgba(255, 253, 244, 0.94)",
      "--font-display": "'Fredoka', 'Plus Jakarta Sans', sans-serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "24px",
      "--shadow-card": "0 10px 26px rgba(120, 62, 8, 0.14)"
    },
    themeColor: "#f6b71d"
  },
  {
    id: "coastal-airy",
    name: "Coastal Airy",
    scheme: "light",
    swatch: ["#eef9f7", "#f97316", "#0f766e"],
    vars: {
      "--bg": "#eef9f7",
      "--surface": "#ffffff",
      "--surface-2": "#f2fbfa",
      "--border": "rgba(15, 118, 110, 0.12)",
      "--text": "#0f2429",
      "--text-muted": "#537178",
      "--accent": "#f97316",
      "--accent-soft": "rgba(249, 115, 22, 0.14)",
      "--accent-ink": "#ffffff",
      "--nav-bg": "rgba(255, 255, 255, 0.92)",
      "--font-display": "'Plus Jakarta Sans', system-ui, sans-serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "22px",
      "--shadow-card": "0 10px 28px rgba(15, 68, 72, 0.08)"
    },
    themeColor: "#eef9f7"
  },
  {
    id: "meadow-light",
    name: "Meadow Friendly",
    scheme: "light",
    swatch: ["#f4f5f0", "#eb6b2b", "#18221e"],
    vars: {
      "--bg": "#f4f5f0",
      "--surface": "#ffffff",
      "--surface-2": "#f2f4ec",
      "--border": "rgba(24, 34, 30, 0.1)",
      "--text": "#18221e",
      "--text-muted": "#5f6f66",
      "--accent": "#eb6b2b",
      "--accent-soft": "rgba(235, 107, 43, 0.14)",
      "--accent-ink": "#ffffff",
      "--nav-bg": "rgba(255, 255, 255, 0.94)",
      "--font-display": "'Plus Jakarta Sans', system-ui, sans-serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "24px",
      "--shadow-card": "0 8px 24px rgba(24, 34, 30, 0.07)"
    },
    themeColor: "#f4f5f0"
  },
  {
    id: "safari-dark",
    name: "Safari Editorial Dark",
    scheme: "dark",
    swatch: ["#110f0e", "#e07a38", "#2a2320"],
    vars: {
      "--bg": "#110f0e",
      "--surface": "#1d1917",
      "--surface-2": "#28221f",
      "--border": "rgba(255, 232, 214, 0.12)",
      "--text": "#f7f1ea",
      "--text-muted": "#b4a396",
      "--accent": "#e07a38",
      "--accent-soft": "rgba(224, 122, 56, 0.2)",
      "--accent-ink": "#140e0a",
      "--nav-bg": "rgba(24, 20, 18, 0.92)",
      "--font-display": "'Fraunces', Georgia, serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "22px",
      "--shadow-card": "0 12px 32px rgba(0, 0, 0, 0.38)"
    },
    themeColor: "#110f0e"
  },
  {
    id: "midnight-city",
    name: "Midnight City",
    scheme: "dark",
    swatch: ["#0b1120", "#38bdf8", "#1e293b"],
    vars: {
      "--bg": "#0b1120",
      "--surface": "#151f33",
      "--surface-2": "#1e2b45",
      "--border": "rgba(148, 163, 184, 0.18)",
      "--text": "#f1f5f9",
      "--text-muted": "#94a3b8",
      "--accent": "#38bdf8",
      "--accent-soft": "rgba(56, 189, 248, 0.18)",
      "--accent-ink": "#082032",
      "--nav-bg": "rgba(15, 23, 42, 0.92)",
      "--font-display": "'Plus Jakarta Sans', system-ui, sans-serif",
      "--font-body": "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      "--radius-card": "20px",
      "--shadow-card": "0 12px 32px rgba(0, 0, 0, 0.42)"
    },
    themeColor: "#0b1120"
  }
];

function normalizeHex(val) {
  const s = String(val || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return "";
}

function hexToRgb(hex) {
  const h = normalizeHex(hex);
  if (!h) return null;
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16)
  };
}

function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;
  const toLinear = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function isDarkColor(hex) {
  return relativeLuminance(hex) < 0.36;
}

function mixHex(hexA, hexB, weightB = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return hexA || hexB || "#ffffff";
  const w = Math.max(0, Math.min(1, weightB));
  const ch = (x, y) => Math.round(x * (1 - w) + y * w).toString(16).padStart(2, "0");
  return `#${ch(a.r, b.r)}${ch(a.g, b.g)}${ch(a.b, b.b)}`;
}

function rgbaFromHex(hex, alpha = 1) {
  const rgb = hexToRgb(hex);
  if (!rgb) return "";
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function getThemePreset(presetId) {
  return THEME_PRESETS.find(p => p.id === presetId) || THEME_PRESETS[2];
}

export function getThemeDisplayName(theme) {
  if (theme?.preset === "custom") return "Custom Theme";
  return getThemePreset(theme?.preset).name;
}

export function getPresetBaseColors(presetId) {
  const preset = getThemePreset(presetId);
  return {
    bg: normalizeHex(preset.vars["--bg"]) || "#eef9f7",
    surface: normalizeHex(preset.vars["--surface"]) || "#ffffff",
    accent: normalizeHex(preset.vars["--accent"]) || "#f97316"
  };
}

export function applyTripTheme(trip, { neutral = false } = {}) {
  const root = document.documentElement;
  const isCustomPreset = !neutral && trip?.theme?.preset === "custom";
  const preset = neutral
    ? getThemePreset("meadow-light")
    : getThemePreset(isCustomPreset ? "coastal-airy" : trip?.theme?.preset);

  root.dataset.themePreset = isCustomPreset ? "custom" : preset.id;
  root.dataset.colorScheme = preset.scheme;

  Object.entries(preset.vars).forEach(([k, v]) => {
    root.style.setProperty(k, v);
  });

  const customBg = !neutral ? normalizeHex(trip?.theme?.bg) : "";
  const customSurface = !neutral ? normalizeHex(trip?.theme?.surface) : "";
  const customAccent = !neutral ? normalizeHex(trip?.theme?.accent) : "";

  const resolvedBg = customBg || normalizeHex(preset.vars["--bg"]) || "#eef9f7";
  const resolvedSurface = customSurface || normalizeHex(preset.vars["--surface"]) || "#ffffff";
  const resolvedAccent = customAccent || normalizeHex(preset.vars["--accent"]) || "#f97316";

  if (!neutral && (isCustomPreset || customBg || customSurface || customAccent)) {
    const surfaceDark = isDarkColor(resolvedSurface);
    const bgDark = isDarkColor(resolvedBg);
    const accentDark = isDarkColor(resolvedAccent);

    if (isCustomPreset || customBg) {
      root.style.setProperty("--bg", resolvedBg);
      root.style.setProperty(
        "--shadow-card",
        bgDark ? "0 12px 32px rgba(0, 0, 0, 0.38)" : "0 8px 24px rgba(15, 23, 42, 0.08)"
      );
    }

    if (isCustomPreset || customSurface) {
      const surface2 = surfaceDark
        ? mixHex(resolvedSurface, "#ffffff", 0.08)
        : (resolvedSurface === resolvedBg
          ? mixHex(resolvedSurface, "#000000", 0.04)
          : mixHex(resolvedSurface, resolvedBg, 0.35));

      root.style.setProperty("--surface", resolvedSurface);
      root.style.setProperty("--surface-2", surface2);
      root.style.setProperty(
        "--border",
        surfaceDark ? "rgba(255, 255, 255, 0.14)" : "rgba(18, 28, 38, 0.12)"
      );
      root.style.setProperty("--text", surfaceDark ? "#f4f6f9" : "#14202b");
      root.style.setProperty(
        "--text-muted",
        surfaceDark ? "rgba(244, 246, 249, 0.68)" : "rgba(20, 32, 43, 0.62)"
      );
      root.style.setProperty("--nav-bg", rgbaFromHex(resolvedSurface, 0.92));
    }

    if (isCustomPreset || customAccent) {
      root.style.setProperty("--accent", resolvedAccent);
      root.style.setProperty("--accent-soft", rgbaFromHex(resolvedAccent, surfaceDark ? 0.22 : 0.14));
      root.style.setProperty("--accent-ink", accentDark ? "#ffffff" : "#111827");
    }

    if (isCustomPreset) {
      root.dataset.colorScheme = (bgDark || surfaceDark) ? "dark" : "light";
    }
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", (!neutral && customBg) || preset.themeColor);
  }
}
