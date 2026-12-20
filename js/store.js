import { extractCoordsFromMapLink, generateId } from "./utils.js";
import { readLocalRaw, registerSyncStore, writeLocalAndScheduleCloud } from "./sync.js";

const listeners = new Set();

export const PERSON_COLORS = [
  "#e11d48", // rose
  "#2563eb", // blue
  "#059669", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#0891b2", // cyan
  "#db2777", // pink
  "#4f46e5"  // indigo
];

export const TODO_CATEGORIES = [
  { id: "tickets", label: "Tickets & Bookings", icon: "🎟️" },
  { id: "packing", label: "Packing List", icon: "🎒" },
  { id: "documents", label: "Docs & Admin", icon: "📄" },
  { id: "before", label: "Before Leaving", icon: "🏡" },
  { id: "general", label: "General", icon: "✅" }
];

function num(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function str(val, fallback = "") {
  return val == null ? fallback : String(val);
}

function strArray(val) {
  return Array.isArray(val) ? [...new Set(val.map(v => String(v || "").trim()).filter(Boolean))] : [];
}

function normalizePerson(raw = {}, idx = 0) {
  return {
    id: str(raw.id || generateId("person")),
    name: str(raw.name, `Traveler ${idx + 1}`),
    color: str(raw.color || PERSON_COLORS[idx % PERSON_COLORS.length])
  };
}

function normalizeStopComment(raw = {}) {
  const ratingNum = Number(raw.rating);
  const rating = Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 5
    ? Math.round(ratingNum)
    : 0;
  return {
    id: str(raw.id || generateId("note")),
    text: str(raw.text).trim(),
    authorId: str(raw.authorId),
    authorName: str(raw.authorName),
    rating,
    createdAt: str(raw.createdAt || new Date().toISOString())
  };
}

function coord(val, min, max) {
  if (val === "" || val == null) return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function resolveCoords(raw = {}) {
  const lat = coord(raw.lat, -90, 90);
  const lng = coord(raw.lng, -180, 180);
  const hasStored = lat != null && lng != null && !(lat === 0 && lng === 0);
  const isManual = Boolean(raw.coordsManual);

  if (isManual && hasStored) {
    return { lat, lng, coordsManual: true };
  }
  const fromLink = extractCoordsFromMapLink(raw.mapLink);
  if (fromLink) {
    return { lat: fromLink.lat, lng: fromLink.lng, coordsManual: false };
  }
  if (hasStored) {
    return { lat, lng, coordsManual: false };
  }
  return { lat: null, lng: null, coordsManual: false };
}

function normalizeStop(raw = {}) {
  const rawComments = Array.isArray(raw.comments)
    ? raw.comments.map(normalizeStopComment).filter(c => c.text)
    : [];
  const { lat, lng, coordsManual } = resolveCoords(raw);
  return {
    id: str(raw.id || generateId("stop")),
    time: str(raw.time),
    duration: str(raw.duration),
    hours: str(raw.hours),
    title: str(raw.title, "Untitled Stop"),
    category: str(raw.category),
    image: str(raw.image),
    mapLink: str(raw.mapLink),
    website: str(raw.website),
    lat,
    lng,
    coordsManual,
    cost: num(raw.cost),
    paid: Boolean(raw.paid),
    starred: Boolean(raw.starred),
    peopleIds: strArray(raw.peopleIds),
    notes: str(raw.notes),
    comments: rawComments
  };
}

function normalizeDay(raw = {}, index = 0) {
  const rawStops = Array.isArray(raw.stops)
    ? raw.stops
    : Array.isArray(raw.activities)
      ? raw.activities
      : [];
  return {
    id: str(raw.id || generateId("day")),
    label: str(raw.label || `Day ${index + 1}`),
    title: str(raw.title),
    date: str(raw.date),
    city: str(raw.city),
    totalDrive: str(raw.totalDrive),
    hotelId: str(raw.hotelId),
    stops: rawStops.map(normalizeStop)
  };
}

function normalizeHotel(raw = {}) {
  const { lat, lng, coordsManual } = resolveCoords(raw);
  return {
    id: str(raw.id || generateId("hotel")),
    name: str(raw.name, "Hotel"),
    city: str(raw.city),
    checkIn: str(raw.checkIn),
    checkOut: str(raw.checkOut),
    dayIds: strArray(raw.dayIds),
    peopleIds: strArray(raw.peopleIds),
    confirmation: str(raw.confirmation),
    image: str(raw.image),
    mapLink: str(raw.mapLink),
    website: str(raw.website),
    lat,
    lng,
    coordsManual,
    cost: num(raw.cost),
    paid: Boolean(raw.paid),
    notes: str(raw.notes)
  };
}

function normalizeFlight(raw = {}) {
  return {
    id: str(raw.id || generateId("flight")),
    departure: str(raw.departure),
    arrival: str(raw.arrival),
    date: str(raw.date),
    dayId: str(raw.dayId),
    peopleIds: strArray(raw.peopleIds),
    flightNumber: str(raw.flightNumber),
    confirmation: str(raw.confirmation),
    cost: num(raw.cost),
    paid: Boolean(raw.paid),
    notes: str(raw.notes)
  };
}

function normalizeSuggestion(raw = {}) {
  const { lat, lng, coordsManual } = resolveCoords(raw);
  return {
    id: str(raw.id || generateId("place")),
    title: str(raw.title, "Saved Place"),
    category: str(raw.category || "food"),
    city: str(raw.city),
    image: str(raw.image),
    mapLink: str(raw.mapLink),
    website: str(raw.website),
    lat,
    lng,
    coordsManual,
    cost: num(raw.cost),
    notes: str(raw.notes)
  };
}

function normalizeExpense(raw = {}) {
  return {
    id: str(raw.id || generateId("exp")),
    title: str(raw.title, "Expense"),
    category: str(raw.category || "misc"),
    amount: num(raw.amount),
    paid: Boolean(raw.paid),
    date: str(raw.date),
    notes: str(raw.notes)
  };
}

function normalizeTodo(raw = {}) {
  return {
    id: str(raw.id || generateId("todo")),
    title: str(raw.title, "Untitled Task"),
    category: str(raw.category || "tickets"),
    done: Boolean(raw.done),
    priority: raw.priority === "high" ? "high" : "normal",
    dueDate: str(raw.dueDate),
    link: str(raw.link),
    peopleIds: strArray(raw.peopleIds),
    notes: str(raw.notes),
    stopId: str(raw.stopId),
    dayId: str(raw.dayId),
    stopTitle: str(raw.stopTitle),
    createdAt: str(raw.createdAt || new Date().toISOString())
  };
}

function normalizeTrip(raw = {}) {
  const days = Array.isArray(raw.days) && raw.days.length
    ? raw.days.map((d, i) => normalizeDay(d, i))
    : [normalizeDay({ label: "Day 1" }, 0)];

  const activeDay = days.find(d => d.id === raw.activeDayId) || days[0];
  const theme = raw.theme && typeof raw.theme === "object" ? raw.theme : {};

  return {
    id: str(raw.id || generateId("trip")),
    title: str(raw.title, "Untitled Trip"),
    destination: str(raw.destination),
    startDate: str(raw.startDate),
    endDate: str(raw.endDate),
    coverImage: str(raw.coverImage),
    theme: {
      preset: str(theme.preset || "coastal-airy"),
      accent: str(theme.accent),
      bg: str(theme.bg),
      surface: str(theme.surface)
    },
    currency: str(raw.currency || "USD"),
    budgetLimit: num(raw.budgetLimit),
    dayLayout: raw.dayLayout === "schedule" ? "schedule" : "timeline",
    activeDayId: activeDay.id,
    days,
    hotels: Array.isArray(raw.hotels) ? raw.hotels.map(normalizeHotel) : [],
    flights: Array.isArray(raw.flights) ? raw.flights.map(normalizeFlight) : [],
    suggestions: Array.isArray(raw.suggestions) ? raw.suggestions.map(normalizeSuggestion) : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses.map(normalizeExpense) : [],
    todos: Array.isArray(raw.todos) ? raw.todos.map(normalizeTodo) : []
  };
}

/**
 * Migrate legacy v1 state ({ cities: [...] }) into v2 multi-trip state.
 */
function migrateV1ToV2(raw) {
  const days = [];
  const hotels = [];
  let dayCounter = 1;

  raw.cities.forEach(city => {
    let hotelId = "";
    if (city.hotel && city.hotel.name) {
      const h = normalizeHotel({
        name: city.hotel.name,
        city: city.name,
        mapLink: city.hotel.mapLink,
        website: city.hotel.website,
        notes: city.hotel.notes
      });
      hotels.push(h);
      hotelId = h.id;
    }

    const cityDays = Array.isArray(city.days) ? city.days : [];
    cityDays.forEach(d => {
      days.push(normalizeDay({
        id: d.id,
        label: `Day ${dayCounter++}`,
        title: city.name,
        city: city.name,
        hotelId,
        stops: Array.isArray(d.activities) ? d.activities : []
      }, days.length));
    });
  });

  const firstCity = raw.cities[0]?.name || "My Trip";
  const trip = normalizeTrip({
    id: "trip_migrated_v1",
    title: firstCity,
    destination: raw.cities.map(c => c.name).filter(Boolean).join(" • "),
    theme: { preset: "japan-mist" },
    dayLayout: "schedule",
    days,
    hotels
  });

  return {
    version: 2,
    activeTripId: trip.id,
    ui: { mode: "preview", activeTab: "itinerary" },
    trips: [trip]
  };
}

function createStarterState() {
  const japanHotelId = "hotel_hiroshima_1";
  const japanTrip = normalizeTrip({
    id: "trip_japan_sample",
    title: "Japan",
    destination: "Tokyo • Hiroshima • Kyoto",
    startDate: "2026-10-08",
    endDate: "2026-10-19",
    coverImage: "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1200&q=80",
    theme: { preset: "japan-mist" },
    currency: "USD",
    budgetLimit: 3500,
    dayLayout: "schedule",
    hotels: [
      {
        id: japanHotelId,
        name: "ANA Crowne Plaza Hiroshima",
        city: "Hiroshima",
        checkIn: "2026-10-11",
        checkOut: "2026-10-12",
        image: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=800&q=80",
        mapLink: "ANA Crowne Plaza Hiroshima",
        website: "https://www.ihg.com/",
        cost: 185,
        paid: true,
        notes: "Check-in 3:00 PM"
      }
    ],
    flights: [
      {
        id: "flt_jp_1",
        departure: "ATL 10:15 AM",
        arrival: "HND 2:30 PM (+1)",
        date: "2026-10-08",
        flightNumber: "DL 295",
        confirmation: "JP84XK",
        cost: 1120,
        paid: true
      }
    ],
    days: [
      {
        id: "day_jp_1",
        label: "Day 1",
        title: "Hiroshima",
        date: "2026-10-11",
        city: "Hiroshima",
        hotelId: japanHotelId,
        stops: [
          {
            id: "stop_jp_1",
            time: "10:00 AM",
            duration: "2 hrs",
            title: "Miyajima & Itsukushima Shrine",
            category: "sightseeing",
            image: "https://images.unsplash.com/photo-1576675466969-38eeae4b41f6?auto=format&fit=crop&w=600&q=80",
            mapLink: "Itsukushima Shrine, Miyajima",
            website: "https://www.itsukushimajinja.jp/en/",
            cost: 12,
            starred: true,
            notes: "Take the ferry across to Miyajima Island."
          },
          {
            id: "stop_jp_2",
            time: "12:30 PM",
            duration: "1 hr",
            title: "Mitchan Sohonten Hatchobori",
            category: "food",
            image: "https://images.unsplash.com/photo-1553621042-f6e147245754?auto=format&fit=crop&w=600&q=80",
            mapLink: "Mitchan Sohonten Hatchobori, Hiroshima",
            cost: 18,
            notes: "Classic Hiroshima-style Okonomiyaki."
          },
          {
            id: "stop_jp_3",
            time: "2:00 PM",
            duration: "1.5 hrs",
            title: "Genbaku Dome & Peace Park",
            category: "sightseeing",
            image: "https://images.unsplash.com/photo-1590559899731-a382839e5549?auto=format&fit=crop&w=600&q=80",
            mapLink: "Atomic Bomb Dome, Hiroshima",
            cost: 0,
            notes: "Walk along the riverfront."
          }
        ]
      }
    ],
    suggestions: [
      {
        id: "sug_jp_1",
        title: "Himeji Castle",
        category: "sightseeing",
        city: "Himeji",
        image: "https://images.unsplash.com/photo-1624253321171-1be53e12f5f4?auto=format&fit=crop&w=600&q=80",
        mapLink: "Himeji Castle, Japan",
        cost: 10,
        notes: "Great half-day stop on the way to Kyoto."
      }
    ],
    todos: [
      {
        id: "todo_jp_1",
        title: "Book Shinkansen bullet train tickets",
        category: "tickets",
        priority: "high",
        dueDate: "2026-10-01",
        notes: "Reserve window seats on the Mt. Fuji side."
      },
      {
        id: "todo_jp_2",
        title: "Set up Japan eSIM / mobile data",
        category: "documents",
        priority: "high",
        notes: "Activate right before landing at Haneda."
      },
      {
        id: "todo_jp_3",
        title: "Pack portable charger & power adapter",
        category: "packing",
        priority: "normal"
      },
      {
        id: "todo_jp_4",
        title: "Download offline Google Maps for Hiroshima & Kyoto",
        category: "before",
        done: true
      }
    ]
  });

  const roadTrip = normalizeTrip({
    id: "trip_roadtrip_sample",
    title: "Road Trip",
    destination: "Gatlinburg & Smoky Mountains",
    startDate: "2026-06-19",
    endDate: "2026-06-25",
    coverImage: "https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1200&q=80",
    theme: { preset: "roadtrip-sun" },
    currency: "USD",
    budgetLimit: 1400,
    dayLayout: "timeline",
    days: [
      {
        id: "day_rt_1",
        label: "Day 1",
        title: "Drive to Gatlinburg",
        date: "2026-06-19",
        city: "Gatlinburg",
        totalDrive: "~11 hrs",
        stops: [
          {
            id: "stop_rt_1",
            time: "9:00 AM",
            duration: "~4hrs 30min",
            title: "World's Largest Peanut Monument",
            category: "sightseeing",
            image: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=600&q=80",
            mapLink: "Peanut Monument Ashburn GA",
            cost: 0,
            starred: true,
            notes: "Quick roadside photo stop."
          },
          {
            id: "stop_rt_2",
            time: "2:00 PM",
            duration: "~4hrs 30min",
            title: "Local Creamery & Ice Cream Stop",
            category: "food",
            image: "https://images.unsplash.com/photo-1501443762994-82bd5dace89a?auto=format&fit=crop&w=600&q=80",
            mapLink: "Gatlinburg Ice Cream",
            cost: 14,
            notes: "Afternoon treat before the mountains."
          }
        ]
      }
    ],
    suggestions: [
      {
        id: "sug_rt_1",
        title: "Goats on the Roof Coaster",
        category: "activity",
        city: "Pigeon Forge",
        image: "https://images.unsplash.com/photo-1513889961551-628c1e5e2ee9?auto=format&fit=crop&w=600&q=80",
        mapLink: "Goats on the Roof of the Smoky Mountains",
        cost: 22,
        notes: "Alpine mountain coaster + feed the goats."
      }
    ],
    todos: [
      {
        id: "todo_rt_1",
        title: "Check tire pressure & oil before drive",
        category: "before",
        priority: "high"
      },
      {
        id: "todo_rt_2",
        title: "Pack cooler, drinks & road snacks",
        category: "packing",
        priority: "normal"
      },
      {
        id: "todo_rt_3",
        title: "Download offline Spotify playlist & maps",
        category: "before",
        done: true
      }
    ]
  });

  return {
    version: 2,
    activeTripId: japanTrip.id,
    ui: { mode: "preview", activeTab: "trips" },
    people: [],
    trips: [japanTrip, roadTrip]
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return createStarterState();

  // Migrate legacy v1 format
  if (Array.isArray(raw.cities) && !Array.isArray(raw.trips)) {
    return { ...migrateV1ToV2(raw), people: [] };
  }

  const trips = Array.isArray(raw.trips) && raw.trips.length
    ? raw.trips.map(normalizeTrip)
    : createStarterState().trips;

  const activeTrip = trips.find(t => t.id === raw.activeTripId) || trips[0];
  const validTabs = ["trips", "itinerary", "map", "todo", "budget"];
  let rawTab = raw.ui?.activeTab;
  if (rawTab === "places") rawTab = "map";
  if (rawTab === "stays") rawTab = "todo";
  const activeTab = validTabs.includes(rawTab) ? rawTab : "trips";
  const people = Array.isArray(raw.people) ? raw.people.map((p, i) => normalizePerson(p, i)) : [];

  return {
    version: 2,
    activeTripId: activeTrip.id,
    ui: {
      mode: raw.ui?.mode === "edit" ? "edit" : "preview",
      activeTab
    },
    people,
    trips
  };
}

let state = createStarterState();

export function getState() {
  return state;
}

export function getActiveTrip() {
  return state.trips.find(t => t.id === state.activeTripId) || state.trips[0] || null;
}

export function getActiveDay(trip = getActiveTrip()) {
  if (!trip || !trip.days.length) return null;
  return trip.days.find(d => d.id === trip.activeDayId) || trip.days[0];
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  listeners.forEach(fn => {
    try { fn(state); } catch (e) { console.error("[Store] subscriber error:", e); }
  });
}

export function commit({ sync = true } = {}) {
  if (sync) writeLocalAndScheduleCloud(state);
  notify();
}

export function initStore() {
  const local = readLocalRaw();
  if (local) {
    state = normalizeState(local);
  }
  registerSyncStore({
    getState: () => state,
    applyRemoteState: (remote) => {
      // Preserve local UI mode/tab while applying remote trip data
      const prevUi = { ...state.ui };
      state = normalizeState(remote);
      state.ui = prevUi;
      notify();
    }
  });
  notify();
}

/* =====================================================================
   UI & NAVIGATION ACTIONS
   ===================================================================== */
export function setActiveTab(tab) {
  state.ui.activeTab = tab;
  commit({ sync: false });
}

export function setMode(mode) {
  state.ui.mode = mode === "edit" ? "edit" : "preview";
  commit({ sync: false });
}

export function toggleMode() {
  setMode(state.ui.mode === "edit" ? "preview" : "edit");
}

export function selectTrip(tripId, openTab = "itinerary") {
  if (!state.trips.some(t => t.id === tripId)) return;
  state.activeTripId = tripId;
  if (openTab) state.ui.activeTab = openTab;
  commit();
}

/* =====================================================================
   TRIP CRUD
   ===================================================================== */
export function createTrip(data = {}) {
  const trip = normalizeTrip({
    ...data,
    id: generateId("trip")
  });
  state.trips.unshift(trip);
  state.activeTripId = trip.id;
  state.ui.activeTab = "itinerary";
  commit();
  return trip;
}

export function updateTrip(tripId, patch = {}) {
  const trip = state.trips.find(t => t.id === tripId);
  if (!trip) return null;
  if (patch.theme) {
    trip.theme = { ...trip.theme, ...patch.theme };
    delete patch.theme;
  }
  Object.assign(trip, patch);
  commit();
  return trip;
}

export function deleteTrip(tripId) {
  if (state.trips.length <= 1) return false;
  state.trips = state.trips.filter(t => t.id !== tripId);
  if (state.activeTripId === tripId) {
    state.activeTripId = state.trips[0].id;
  }
  commit();
  return true;
}

/* =====================================================================
   DAY & STOP CRUD
   ===================================================================== */
export function selectDay(dayId) {
  const trip = getActiveTrip();
  if (!trip || !trip.days.some(d => d.id === dayId)) return;
  trip.activeDayId = dayId;
  commit({ sync: false });
}

export function addDay(data = {}, { select = true } = {}) {
  const trip = getActiveTrip();
  if (!trip) return null;
  const day = normalizeDay({
    ...data,
    id: generateId("day"),
    label: data.label || `Day ${trip.days.length + 1}`
  }, trip.days.length);
  trip.days.push(day);
  if (select) trip.activeDayId = day.id;
  commit();
  return day;
}

export function updateDay(dayId, patch = {}) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  if (!day) return null;
  Object.assign(day, patch);
  commit();
  return day;
}

export function deleteDay(dayId) {
  const trip = getActiveTrip();
  if (!trip || trip.days.length <= 1) return false;
  const removedDay = trip.days.find(d => d.id === dayId);
  const removedStopIds = new Set((removedDay?.stops || []).map(s => s.id));
  trip.days = trip.days.filter(d => d.id !== dayId);
  trip.days.forEach((d, i) => {
    if (/^Day \d+$/.test(d.label)) d.label = `Day ${i + 1}`;
  });
  (trip.todos || []).forEach(t => {
    if (t.dayId === dayId || (t.stopId && removedStopIds.has(t.stopId))) {
      t.stopId = "";
      t.dayId = "";
    }
  });
  if (trip.activeDayId === dayId) trip.activeDayId = trip.days[0].id;
  commit();
  return true;
}

export function saveStop(dayId, stopData) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  if (!day) return null;
  const existing = stopData.id ? day.stops.find(s => s.id === stopData.id) : null;
  if (existing) {
    const merged = { ...existing, ...stopData };
    const locationChanged =
      (stopData.mapLink !== undefined && String(stopData.mapLink || "").trim() !== String(existing.mapLink || "").trim()) ||
      (stopData.title !== undefined && String(stopData.title || "").trim() !== String(existing.title || "").trim());
    const hasNewCoords =
      stopData.lat != null && stopData.lng != null &&
      Number.isFinite(Number(stopData.lat)) && Number.isFinite(Number(stopData.lng)) &&
      !(Number(stopData.lat) === 0 && Number(stopData.lng) === 0);
    if (locationChanged && !stopData.coordsManual && !hasNewCoords) {
      merged.lat = null;
      merged.lng = null;
      merged.coordsManual = false;
    }
    Object.assign(existing, normalizeStop(merged));
    (trip.todos || []).forEach(t => {
      if (t.stopId === existing.id) {
        t.stopTitle = existing.title;
        t.dayId = day.id;
      }
    });
    commit();
    return existing;
  }
  const created = normalizeStop({ ...stopData, id: generateId("stop") });
  day.stops.push(created);
  commit();
  return created;
}

export function deleteStop(dayId, stopId, { removeLinkedTodos = false } = {}) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  if (!day) return;
  day.stops = day.stops.filter(s => s.id !== stopId);
  if (Array.isArray(trip.todos)) {
    if (removeLinkedTodos) {
      trip.todos = trip.todos.filter(t => t.stopId !== stopId);
    } else {
      trip.todos.forEach(t => {
        if (t.stopId === stopId) {
          t.stopId = "";
          t.dayId = "";
        }
      });
    }
  }
  commit();
}

export function moveStop(dayId, stopId, direction) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  if (!day) return;
  const idx = day.stops.findIndex(s => s.id === stopId);
  if (idx < 0) return;
  const targetTimed = Boolean((day.stops[idx].time || "").trim());
  // Find the nearest sibling in the same timed/untimed group
  let next = idx + direction;
  while (next >= 0 && next < day.stops.length) {
    const siblingTimed = Boolean((day.stops[next].time || "").trim());
    if (siblingTimed === targetTimed) break;
    next += direction;
  }
  if (next < 0 || next >= day.stops.length) return;
  [day.stops[idx], day.stops[next]] = [day.stops[next], day.stops[idx]];
  commit();
}

export function saveLocationCoords(kind, id, lat, lng, { dayId = "", silent = false, manual = false } = {}) {
  const trip = getActiveTrip();
  if (!trip) return false;
  let item = null;
  if (kind === "hotel") {
    item = (trip.hotels || []).find(h => h.id === id);
  } else if (kind === "suggestion") {
    item = (trip.suggestions || []).find(s => s.id === id);
  } else if (kind === "stop") {
    const day = dayId
      ? (trip.days || []).find(d => d.id === dayId)
      : (trip.days || []).find(d => (d.stops || []).some(s => s.id === id));
    item = day?.stops?.find(s => s.id === id) || null;
  }
  if (!item) return false;
  if (lat == null || lng == null) {
    item.lat = null;
    item.lng = null;
    item.coordsManual = false;
  } else {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    item.lat = lat;
    item.lng = lng;
    item.coordsManual = Boolean(manual);
  }
  if (silent) {
    writeLocalAndScheduleCloud(state);
  } else {
    commit();
  }
  return true;
}

export function resetAutoGeocodedCoords() {
  const trip = getActiveTrip();
  if (!trip) return 0;
  let cleared = 0;
  const clearIfAuto = (item) => {
    if (!item || item.coordsManual) return;
    const fromLink = extractCoordsFromMapLink(item.mapLink);
    if (fromLink) {
      item.lat = fromLink.lat;
      item.lng = fromLink.lng;
      return;
    }
    if (item.lat != null || item.lng != null) {
      item.lat = null;
      item.lng = null;
      cleared++;
    }
  };
  (trip.hotels || []).forEach(clearIfAuto);
  (trip.days || []).forEach(d => (d.stops || []).forEach(clearIfAuto));
  (trip.suggestions || []).forEach(clearIfAuto);
  commit();
  return cleared;
}

export function toggleStopStar(dayId, stopId) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  const stop = day?.stops.find(s => s.id === stopId);
  if (!stop) return;
  stop.starred = !stop.starred;
  commit();
}

export function toggleStopPerson(dayId, stopId, personId) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  const stop = day?.stops.find(s => s.id === stopId);
  if (!stop || !personId) return;
  if (!Array.isArray(stop.peopleIds)) stop.peopleIds = [];
  if (stop.peopleIds.includes(personId)) {
    stop.peopleIds = stop.peopleIds.filter(id => id !== personId);
  } else {
    stop.peopleIds = [...stop.peopleIds, personId];
  }
  commit();
}

export function addStopComment(dayId, stopId, { text, authorId = "", authorName = "", rating = 0 } = {}) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  const stop = day?.stops.find(s => s.id === stopId);
  const cleanText = String(text || "").trim();
  if (!stop || !cleanText) return null;
  if (!Array.isArray(stop.comments)) stop.comments = [];
  const person = authorId ? getPeople().find(p => p.id === authorId) : null;
  const created = normalizeStopComment({
    id: generateId("note"),
    text: cleanText,
    authorId: person ? person.id : "",
    authorName: person ? person.name : String(authorName || "").trim(),
    rating,
    createdAt: new Date().toISOString()
  });
  stop.comments.unshift(created);
  commit();
  return created;
}

export function deleteStopComment(dayId, stopId, commentId) {
  const trip = getActiveTrip();
  const day = trip?.days.find(d => d.id === dayId);
  const stop = day?.stops.find(s => s.id === stopId);
  if (!stop || !Array.isArray(stop.comments)) return;
  stop.comments = stop.comments.filter(c => c.id !== commentId);
  commit();
}

/* =====================================================================
   PEOPLE / TRAVELERS CRUD
   ===================================================================== */
export function getPeople() {
  return Array.isArray(state.people) ? state.people : [];
}

export function savePerson(data = {}) {
  if (!Array.isArray(state.people)) state.people = [];
  const existing = data.id ? state.people.find(p => p.id === data.id) : null;
  if (existing) {
    Object.assign(existing, normalizePerson({ ...existing, ...data }, state.people.indexOf(existing)));
    commit();
    return existing;
  }
  const created = normalizePerson(data, state.people.length);
  state.people.push(created);
  commit();
  return created;
}

export function deletePerson(personId) {
  if (!Array.isArray(state.people)) return;
  state.people = state.people.filter(p => p.id !== personId);
  state.trips.forEach(t => {
    t.days.forEach(d => {
      d.stops.forEach(s => {
        if (Array.isArray(s.peopleIds)) {
          s.peopleIds = s.peopleIds.filter(id => id !== personId);
        }
      });
    });
    t.hotels.forEach(h => {
      if (Array.isArray(h.peopleIds)) {
        h.peopleIds = h.peopleIds.filter(id => id !== personId);
      }
    });
    t.flights.forEach(f => {
      if (Array.isArray(f.peopleIds)) {
        f.peopleIds = f.peopleIds.filter(id => id !== personId);
      }
    });
    (t.todos || []).forEach(td => {
      if (Array.isArray(td.peopleIds)) {
        td.peopleIds = td.peopleIds.filter(id => id !== personId);
      }
    });
  });
  commit();
}

/* =====================================================================
   DAY-LEVEL HOTEL & FLIGHT MATCHING (SUPPORTS MULTI-DAY & MULTIPLE ITEMS)
   ===================================================================== */
export function getHotelsForDay(trip, day) {
  if (!trip || !day) return [];
  const results = [];
  const seen = new Set();

  trip.hotels.forEach(h => {
    let status = "";
    const linkedByDayId = Array.isArray(h.dayIds) && h.dayIds.includes(day.id);
    const linkedLegacy = day.hotelId && day.hotelId === h.id;

    if (day.date && h.checkIn) {
      if (h.checkOut && h.checkOut > h.checkIn) {
        if (day.date === h.checkIn) status = "check-in";
        else if (day.date === h.checkOut) status = "check-out";
        else if (day.date > h.checkIn && day.date < h.checkOut) status = "staying";
      } else if (day.date === h.checkIn) {
        status = "check-in";
      }
    }

    if (!status && (linkedByDayId || linkedLegacy)) {
      if (linkedByDayId && h.dayIds.length > 1) {
        const dayIndices = h.dayIds
          .map(id => trip.days.findIndex(d => d.id === id))
          .filter(i => i >= 0)
          .sort((a, b) => a - b);
        const curIdx = trip.days.findIndex(d => d.id === day.id);
        if (curIdx === dayIndices[0]) status = "check-in";
        else if (curIdx === dayIndices[dayIndices.length - 1]) status = "check-out";
        else status = "staying";
      } else {
        status = "staying";
      }
    }

    if (status && !seen.has(h.id)) {
      seen.add(h.id);
      results.push({ hotel: h, status });
    }
  });

  return results;
}

export function getFlightsForDay(trip, day) {
  if (!trip || !day) return [];
  return trip.flights.filter(f => {
    if (f.dayId) return f.dayId === day.id;
    if (day.date && f.date) return f.date === day.date;
    return false;
  });
}

function nextIsoDate(iso) {
  if (!iso) return "";
  const parts = String(iso).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
  const d = new Date(parts[0], parts[1] - 1, parts[2] + 1);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Ensure a day exists right after sourceDayId (creating it if needed with next date).
 */
export function ensureNextDay(sourceDayId, { select = false } = {}) {
  const trip = getActiveTrip();
  if (!trip) return { day: null, created: false };
  const idx = trip.days.findIndex(d => d.id === sourceDayId);
  if (idx < 0) return { day: null, created: false };
  if (idx + 1 < trip.days.length) {
    return { day: trip.days[idx + 1], created: false };
  }
  const sourceDay = trip.days[idx];
  const created = addDay({
    label: `Day ${trip.days.length + 1}`,
    date: nextIsoDate(sourceDay.date),
    city: sourceDay.city || ""
  }, { select });
  return { day: created, created: Boolean(created) };
}

/**
 * Extend an existing trip.hotels entry so it also covers targetDayId.
 */
export function addHotelToDay(hotelId, targetDayId) {
  const trip = getActiveTrip();
  if (!trip) return false;
  const hotel = trip.hotels.find(h => h.id === hotelId);
  const targetDay = trip.days.find(d => d.id === targetDayId);
  if (!hotel || !targetDay) return false;

  const existingDayIds = new Set(Array.isArray(hotel.dayIds) ? hotel.dayIds : []);
  // Preserve any days already matched via dates or legacy hotelId
  trip.days.forEach(d => {
    if (getHotelsForDay(trip, d).some(m => m.hotel.id === hotel.id)) {
      existingDayIds.add(d.id);
    }
  });
  existingDayIds.add(targetDay.id);
  hotel.dayIds = [...existingDayIds];

  // Keep check-in / check-out date range aligned when both have ISO dates
  if (targetDay.date && hotel.checkIn) {
    if (targetDay.date > (hotel.checkOut || hotel.checkIn)) {
      hotel.checkOut = targetDay.date;
    } else if (targetDay.date < hotel.checkIn) {
      hotel.checkIn = targetDay.date;
    }
  }

  commit();
  return true;
}

/**
 * Copy a hotel-category stop from sourceDayId onto targetDayId
 * (zeroes cost/paid on the copy to avoid double-counting a multi-night stay in Budget).
 */
export function copyHotelStopToDay(sourceDayId, stopId, targetDayId) {
  const trip = getActiveTrip();
  if (!trip || sourceDayId === targetDayId) return null;
  const sourceDay = trip.days.find(d => d.id === sourceDayId);
  const targetDay = trip.days.find(d => d.id === targetDayId);
  const stop = sourceDay?.stops.find(s => s.id === stopId);
  if (!stop || !targetDay) return null;

  const duplicate = normalizeStop({
    ...stop,
    id: generateId("stop"),
    category: "hotel",
    time: "",
    cost: 0,
    paid: false,
    comments: []
  });
  targetDay.stops.push(duplicate);
  commit();
  return duplicate;
}

/**
 * Copy or move one or more stops/ideas ({ sourceDayId, stopId }) to targetDayId in a single commit.
 */
export function transferStopsToDay(items = [], targetDayId, { mode = "copy", asIdea = false } = {}) {
  const trip = getActiveTrip();
  if (!trip || !targetDayId || !Array.isArray(items) || !items.length) return 0;
  const targetDay = trip.days.find(d => d.id === targetDayId);
  if (!targetDay) return 0;

  let count = 0;
  items.forEach(({ sourceDayId, stopId }) => {
    if (!sourceDayId || !stopId || sourceDayId === targetDayId) return;
    const sourceDay = trip.days.find(d => d.id === sourceDayId);
    if (!sourceDay) return;
    const idx = sourceDay.stops.findIndex(s => s.id === stopId);
    if (idx < 0) return;
    const orig = sourceDay.stops[idx];

    if (mode === "move") {
      sourceDay.stops.splice(idx, 1);
      if (asIdea) orig.time = "";
      targetDay.stops.push(orig);
      (trip.todos || []).forEach(td => {
        if (td.stopId === orig.id) td.dayId = targetDay.id;
      });
      count++;
    } else {
      const cloned = normalizeStop({
        ...orig,
        id: generateId("stop"),
        time: asIdea ? "" : orig.time,
        comments: []
      });
      targetDay.stops.push(cloned);
      count++;
    }
  });

  if (count > 0) commit();
  return count;
}

/**
 * Copy or move mixed itinerary items (stops, trip hotels, trip flights) to targetDayId in a single commit.
 * Each item:
 *   - { kind: "stop", sourceDayId, stopId }
 *   - { kind: "hotel", hotelId, sourceDayId? }
 *   - { kind: "flight", flightId, sourceDayId? }
 */
export function transferItemsToDay(items = [], targetDayId, { mode = "copy" } = {}) {
  const trip = getActiveTrip();
  if (!trip || !targetDayId || !Array.isArray(items) || !items.length) return 0;
  const targetDay = trip.days.find(d => d.id === targetDayId);
  if (!targetDay) return 0;

  let count = 0;

  items.forEach(item => {
    if (!item || !item.kind) return;

    if (item.kind === "stop") {
      const { sourceDayId, stopId } = item;
      if (!sourceDayId || !stopId || sourceDayId === targetDayId) return;
      const sourceDay = trip.days.find(d => d.id === sourceDayId);
      if (!sourceDay) return;
      const idx = sourceDay.stops.findIndex(s => s.id === stopId);
      if (idx < 0) return;
      const orig = sourceDay.stops[idx];

      if (mode === "move") {
        sourceDay.stops.splice(idx, 1);
        targetDay.stops.push(orig);
        (trip.todos || []).forEach(td => {
          if (td.stopId === orig.id) td.dayId = targetDay.id;
        });
        count++;
      } else {
        const cloned = normalizeStop({
          ...orig,
          id: generateId("stop"),
          comments: [],
          ...(orig.category === "hotel" ? { cost: 0, paid: false } : {})
        });
        targetDay.stops.push(cloned);
        count++;
      }
      return;
    }

    if (item.kind === "hotel") {
      const hotel = trip.hotels.find(h => h.id === item.hotelId);
      if (!hotel) return;

      const currentDayIds = new Set(Array.isArray(hotel.dayIds) ? hotel.dayIds : []);
      trip.days.forEach(d => {
        if (getHotelsForDay(trip, d).some(m => m.hotel.id === hotel.id)) {
          currentDayIds.add(d.id);
        }
      });

      if (mode === "move") {
        if (item.sourceDayId && item.sourceDayId === targetDay.id) return;
        if (item.sourceDayId) {
          currentDayIds.delete(item.sourceDayId);
          const srcDay = trip.days.find(d => d.id === item.sourceDayId);
          if (srcDay && srcDay.hotelId === hotel.id) srcDay.hotelId = "";
        } else {
          trip.days.forEach(d => {
            if (d.id !== targetDay.id && d.hotelId === hotel.id) d.hotelId = "";
          });
          currentDayIds.clear();
        }
        currentDayIds.add(targetDay.id);
        hotel.dayIds = [...currentDayIds];

        // Keep checkIn / checkOut consistent with remaining assigned days
        const dated = trip.days
          .filter(d => currentDayIds.has(d.id) && d.date)
          .map(d => d.date)
          .sort();
        if (dated.length) {
          hotel.checkIn = dated[0];
          hotel.checkOut = dated.length > 1 ? dated[dated.length - 1] : "";
        } else {
          hotel.checkIn = "";
          hotel.checkOut = "";
        }
        count++;
      } else {
        if (currentDayIds.has(targetDay.id)) return;
        currentDayIds.add(targetDay.id);
        hotel.dayIds = [...currentDayIds];
        if (targetDay.date && hotel.checkIn) {
          if (targetDay.date > (hotel.checkOut || hotel.checkIn)) {
            hotel.checkOut = targetDay.date;
          } else if (targetDay.date < hotel.checkIn) {
            hotel.checkIn = targetDay.date;
          }
        }
        count++;
      }
      return;
    }

    if (item.kind === "flight") {
      const flight = trip.flights.find(f => f.id === item.flightId);
      if (!flight) return;
      const alreadyOnTarget = getFlightsForDay(trip, targetDay).some(f => f.id === flight.id);

      if (mode === "move") {
        if (alreadyOnTarget) return;
        flight.dayId = targetDay.id;
        if (targetDay.date) flight.date = targetDay.date;
        count++;
      } else {
        if (alreadyOnTarget) return;
        const cloned = normalizeFlight({
          ...flight,
          id: generateId("flight"),
          dayId: targetDay.id,
          date: targetDay.date || flight.date
        });
        trip.flights.push(cloned);
        count++;
      }
    }
  });

  if (count > 0) commit();
  return count;
}

/* =====================================================================
   HOTELS, FLIGHTS, SUGGESTIONS & EXPENSES CRUD
   ===================================================================== */
function upsertCollectionItem(collectionKey, normalizer, itemData) {
  const trip = getActiveTrip();
  if (!trip) return null;
  const list = trip[collectionKey];
  const existing = itemData.id ? list.find(x => x.id === itemData.id) : null;
  if (existing) {
    const merged = { ...existing, ...itemData };
    if (collectionKey === "hotels" || collectionKey === "suggestions") {
      const locationChanged =
        (itemData.mapLink !== undefined && String(itemData.mapLink || "").trim() !== String(existing.mapLink || "").trim()) ||
        (itemData.name !== undefined && String(itemData.name || "").trim() !== String(existing.name || "").trim()) ||
        (itemData.title !== undefined && String(itemData.title || "").trim() !== String(existing.title || "").trim()) ||
        (itemData.city !== undefined && String(itemData.city || "").trim() !== String(existing.city || "").trim());
      if (locationChanged && !itemData.coordsManual) {
        merged.lat = null;
        merged.lng = null;
        merged.coordsManual = false;
      }
    }
    Object.assign(existing, normalizer(merged));
    commit();
    return existing;
  }
  const created = normalizer(itemData);
  list.push(created);
  commit();
  return created;
}

function removeCollectionItem(collectionKey, id) {
  const trip = getActiveTrip();
  if (!trip) return;
  trip[collectionKey] = trip[collectionKey].filter(x => x.id !== id);
  commit();
}

export const saveHotel = (data) => upsertCollectionItem("hotels", normalizeHotel, data);
export const deleteHotel = (id) => removeCollectionItem("hotels", id);

export const saveFlight = (data) => upsertCollectionItem("flights", normalizeFlight, data);
export const deleteFlight = (id) => removeCollectionItem("flights", id);

export const saveSuggestion = (data) => upsertCollectionItem("suggestions", normalizeSuggestion, data);
export const deleteSuggestion = (id) => removeCollectionItem("suggestions", id);

export const saveExpense = (data) => upsertCollectionItem("expenses", normalizeExpense, data);
export const deleteExpense = (id) => removeCollectionItem("expenses", id);

export const saveTodo = (data) => upsertCollectionItem("todos", normalizeTodo, data);
export const deleteTodo = (id) => removeCollectionItem("todos", id);

export function getTodosForStop(trip, stopId) {
  if (!trip || !stopId || !Array.isArray(trip.todos)) return [];
  return trip.todos.filter(t => t.stopId === stopId);
}

export function findStopById(trip, stopId) {
  if (!trip || !stopId || !Array.isArray(trip.days)) return null;
  for (const day of trip.days) {
    const stop = (day.stops || []).find(s => s.id === stopId);
    if (stop) return { day, stop };
  }
  return null;
}

export function syncStopTodos(
  dayId,
  stopId,
  todoDrafts = [],
  { stopTitle = "", defaultLink = "", defaultPeopleIds = [] } = {}
) {
  const trip = getActiveTrip();
  if (!trip || !stopId) return { createdCount: 0, updatedCount: 0, removedCount: 0 };
  if (!Array.isArray(trip.todos)) trip.todos = [];

  const cleanDrafts = (Array.isArray(todoDrafts) ? todoDrafts : [])
    .map(d => ({
      ...d,
      title: String(d?.title || "").trim()
    }))
    .filter(d => d.title);

  const keepIds = new Set(cleanDrafts.map(d => d.id).filter(Boolean));
  const beforeCount = trip.todos.length;
  trip.todos = trip.todos.filter(t => t.stopId !== stopId || keepIds.has(t.id));
  const removedCount = beforeCount - trip.todos.length;

  let createdCount = 0;
  let updatedCount = 0;

  cleanDrafts.forEach(draft => {
    const existing = draft.id ? trip.todos.find(t => t.id === draft.id) : null;
    if (existing) {
      Object.assign(existing, normalizeTodo({
        ...existing,
        title: draft.title,
        category: draft.category || existing.category || "tickets",
        priority: draft.priority === "high" ? "high" : "normal",
        dueDate: draft.dueDate !== undefined ? draft.dueDate : existing.dueDate,
        notes: draft.notes !== undefined ? draft.notes : existing.notes,
        link: draft.link !== undefined ? draft.link : (existing.link || defaultLink),
        done: draft.done !== undefined ? Boolean(draft.done) : existing.done,
        stopId,
        dayId: dayId || existing.dayId,
        stopTitle: stopTitle || existing.stopTitle
      }));
      updatedCount++;
    } else {
      const created = normalizeTodo({
        title: draft.title,
        category: draft.category || "tickets",
        priority: draft.priority === "high" ? "high" : "normal",
        dueDate: draft.dueDate || "",
        notes: draft.notes || "",
        link: draft.link || defaultLink,
        peopleIds: Array.isArray(draft.peopleIds) && draft.peopleIds.length ? draft.peopleIds : defaultPeopleIds,
        done: Boolean(draft.done),
        stopId,
        dayId,
        stopTitle
      });
      trip.todos.push(created);
      createdCount++;
    }
  });

  if (createdCount > 0 || updatedCount > 0 || removedCount > 0) {
    commit();
  }
  return { createdCount, updatedCount, removedCount };
}

export function toggleTodo(todoId) {
  const trip = getActiveTrip();
  const item = trip?.todos?.find(t => t.id === todoId);
  if (!item) return;
  item.done = !item.done;
  commit();
}

export function clearCompletedTodos() {
  const trip = getActiveTrip();
  if (!trip || !Array.isArray(trip.todos)) return;
  trip.todos = trip.todos.filter(t => !t.done);
  commit();
}

export function promoteSuggestionToDay(suggestionId, dayId) {
  const trip = getActiveTrip();
  const sug = trip?.suggestions.find(s => s.id === suggestionId);
  if (!sug) return null;
  return saveStop(dayId || trip.activeDayId, {
    title: sug.title,
    category: sug.category,
    image: sug.image,
    mapLink: sug.mapLink,
    website: sug.website,
    cost: sug.cost,
    notes: sug.notes
  });
}

/* =====================================================================
   BUDGET AGGREGATION HELPER
   ===================================================================== */
export function computeTripBudget(trip = getActiveTrip()) {
  const totals = { lodging: 0, transit: 0, food: 0, activity: 0, shopping: 0, misc: 0 };
  let estimated = 0;
  let paid = 0;

  if (!trip) return { totals, estimated, paid, limit: 0 };

  const add = (cat, amount, isPaid) => {
    const a = num(amount);
    if (!a) return;
    const key = totals[cat] !== undefined ? cat : "misc";
    totals[key] += a;
    estimated += a;
    if (isPaid) paid += a;
  };

  trip.hotels.forEach(h => add("lodging", h.cost, h.paid));
  trip.flights.forEach(f => add("transit", f.cost, f.paid));
  trip.days.forEach(d => {
    d.stops.forEach(s => {
      const mapCat = s.category === "food" || s.category === "coffee"
        ? "food"
        : s.category === "transit" || s.category === "flight"
          ? "transit"
          : s.category === "shopping"
            ? "shopping"
            : s.category === "hotel"
              ? "lodging"
              : "activity";
      add(mapCat, s.cost, s.paid);
    });
  });
  trip.expenses.forEach(e => add(e.category, e.amount, e.paid));

  return { totals, estimated, paid, limit: num(trip.budgetLimit) };
}
