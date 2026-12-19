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

export function getThemePreset(presetId) {
  return THEME_PRESETS.find(p => p.id === presetId) || THEME_PRESETS[2];
}

export function applyTripTheme(trip, { neutral = false } = {}) {
  const root = document.documentElement;
  const preset = neutral
    ? getThemePreset("meadow-light")
    : getThemePreset(trip?.theme?.preset);

  root.dataset.themePreset = preset.id;
  root.dataset.colorScheme = preset.scheme;

  Object.entries(preset.vars).forEach(([k, v]) => {
    root.style.setProperty(k, v);
  });

  // Apply optional per-trip custom overrides
  if (!neutral && trip?.theme?.accent) {
    root.style.setProperty("--accent", trip.theme.accent);
    root.style.setProperty("--accent-soft", `${trip.theme.accent}24`);
  }
  if (!neutral && trip?.theme?.bg) {
    root.style.setProperty("--bg", trip.theme.bg);
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", (!neutral && trip?.theme?.bg) || preset.themeColor);
  }
}
