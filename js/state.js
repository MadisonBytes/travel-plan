import { signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { doc, getDoc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { APP_PASSWORD, COLLECTION_NAME, DEVICE_ID, PASSWORD_UNLOCKED_KEY, SHARED_DOC_ID, STORAGE_KEY, auth, db, isFirebaseConfigured } from "./config.js";
import { generateId } from "./utils.js";

let unsubscribeSnapshot = null;
let saveDebounceTimer = null;
let isApplyingRemote = false;
let cloudConnected = false;
let lastSyncError = "";
let onStateChangeCallback = null;

function createStarterState() {
  const cityId = "city_tokyo";
  const day1Id = "day_1";
  return {
    activeCityId: cityId,
    activeDayId: day1Id,
    cities: [
      {
        id: cityId,
        name: "Tokyo",
        hotel: {
          name: "Shinjuku Granbell Hotel",
          mapLink: "https://maps.google.com/?q=Shinjuku+Granbell+Hotel+Tokyo",
          website: "https://www.granbellhotel.jp/en/shinjuku/",
          notes: "Check-in 3:00 PM"
        },
        days: [
          {
            id: day1Id,
            label: "Day 1",
            activities: [
              {
                id: "act_1",
                time: "9:30 AM",
                title: "Senso-ji Temple",
                mapLink: "https://maps.google.com/?q=Senso-ji+Temple+Tokyo",
                website: "https://www.senso-ji.jp/english/",
                notes: "Walk through Kaminarimon Gate and Nakamise Street."
              },
              {
                id: "act_2",
                time: "1:00 PM",
                title: "Shibuya Crossing & Sky",
                mapLink: "Shibuya Sky, Tokyo",
                website: "https://www.shibuya-scramble-square.com/sky/",
                notes: "Book sunset tickets in advance."
              }
            ]
          }
        ]
      }
    ]
  };
}

export let state = createStarterState();

export function normalizeState(raw) {
  const fallback = createStarterState();
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.cities) || !raw.cities.length) {
    return fallback;
  }

  const cities = raw.cities.map(c => {
    const days = (Array.isArray(c.days) && c.days.length)
      ? c.days.map((d, i) => ({
          id: String(d.id || generateId("day")),
          label: String(d.label || `Day ${i + 1}`),
          activities: Array.isArray(d.activities) ? d.activities : []
        }))
      : [{ id: generateId("day"), label: "Day 1", activities: [] }];

    return {
      id: String(c.id || generateId("city")),
      name: String(c.name || "Untitled City"),
      hotel: {
        name: String(c.hotel?.name || ""),
        mapLink: String(c.hotel?.mapLink || ""),
        website: String(c.hotel?.website || ""),
        notes: String(c.hotel?.notes || "")
      },
      days
    };
  });

  const activeCity = cities.find(c => c.id === raw.activeCityId) || cities[0];
  const activeDay = activeCity.days.find(d => d.id === raw.activeDayId) || activeCity.days[0];

  return {
    activeCityId: activeCity.id,
    activeDayId: activeDay.id,
    cities
  };
}

export function getActiveCity() {
  return state.cities.find(c => c.id === state.activeCityId) || state.cities[0];
}

export function getActiveDay() {
  const city = getActiveCity();
  if (!city) return null;
  return city.days.find(d => d.id === state.activeDayId) || city.days[0];
}

export function setOnStateChange(fn) {
  onStateChangeCallback = fn;
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state = normalizeState(JSON.parse(raw));
    }
  } catch (err) {
    console.error("[State] Failed to load local state:", err);
  }
}

export function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error("[State] localStorage write failed:", err);
  }
  scheduleCloudSave();
}

/* =====================================================================
   FIREBASE CLOUD SYNC
   ===================================================================== */
function setSyncStatus(mode, label, errMsg = "") {
  lastSyncError = errMsg;
  const chip = document.getElementById("sync-status-chip");
  const text = document.getElementById("sync-status-label");
  if (chip) {
    chip.classList.remove("live", "saving");
    if (mode) chip.classList.add(mode);
  }
  if (text) text.textContent = label;
}

export function getSyncSummary() {
  if (!isFirebaseConfigured) {
    return "Firebase is not configured yet. Your trip is saved locally on this browser. Paste your Firebase config into js/config.js to enable real-time cloud sync.";
  }
  if (cloudConnected) {
    return `Connected to Firestore (${COLLECTION_NAME}/${SHARED_DOC_ID}). Changes sync automatically across devices.`;
  }
  return lastSyncError
    ? `Currently in local mode (${lastSyncError}).`
    : "Currently in local mode (not connected to Firestore).";
}

function getSharedDocRef() {
  return doc(db, COLLECTION_NAME, SHARED_DOC_ID);
}

async function pushCloud() {
  if (!isFirebaseConfigured || !cloudConnected) return false;
  try {
    const payload = JSON.parse(JSON.stringify({
      updatedAt: new Date().toISOString(),
      updatedBy: DEVICE_ID,
      state
    }));
    await setDoc(getSharedDocRef(), payload, { merge: true });
    setSyncStatus("live", "Synced");
    return true;
  } catch (err) {
    console.error("[Sync] pushCloud failed:", err);
    cloudConnected = false;
    setSyncStatus("", "Local", err?.code || err?.message || "Sync failed");
    return false;
  }
}

/* =====================================================================
   PASSWORD GATE (SAVED ON DEVICE ONCE ENTERED)
   ===================================================================== */
export function isPasswordUnlocked() {
  return localStorage.getItem(PASSWORD_UNLOCKED_KEY) === "1";
}

export function applyGateVisibility() {
  document.getElementById("password-gate")?.classList.toggle("hidden", isPasswordUnlocked());
}

export function unlockWithPassword(input) {
  const val = String(input || "").trim();
  if (!val) return false;
  if (APP_PASSWORD && val !== APP_PASSWORD) return false;
  localStorage.setItem(PASSWORD_UNLOCKED_KEY, "1");
  applyGateVisibility();
  bindCloudSync();
  return true;
}

export function lockDevice() {
  localStorage.removeItem(PASSWORD_UNLOCKED_KEY);
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  cloudConnected = false;
  setSyncStatus("", "Local");
  applyGateVisibility();
}

function scheduleCloudSave() {
  if (isApplyingRemote || !isFirebaseConfigured || !cloudConnected) return;
  setSyncStatus("saving", "Saving…");
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => pushCloud(), 350);
}

function applyRemoteState(remote) {
  isApplyingRemote = true;
  try {
    state = normalizeState(remote);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (onStateChangeCallback) onStateChangeCallback();
  } finally {
    isApplyingRemote = false;
  }
}

export async function bindCloudSync() {
  if (!isPasswordUnlocked() || !isFirebaseConfigured || !auth || !db) {
    setSyncStatus("", "Local");
    return false;
  }

  setSyncStatus("saving", "Syncing…");
  try {
    if (!auth.currentUser) {
      await signInAnonymously(auth);
    }

    const ref = getSharedDocRef();
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.state) {
      applyRemoteState(snap.data().state);
    } else {
      cloudConnected = true;
      await pushCloud();
    }

    cloudConnected = true;
    setSyncStatus("live", "Synced");

    if (unsubscribeSnapshot) unsubscribeSnapshot();
    unsubscribeSnapshot = onSnapshot(ref, (s) => {
      cloudConnected = true;
      if (s.exists() && s.data()?.updatedBy !== DEVICE_ID && s.data()?.state) {
        applyRemoteState(s.data().state);
      }
      setSyncStatus("live", "Synced");
    }, (err) => {
      console.error("[Sync] onSnapshot error:", err);
      cloudConnected = false;
      setSyncStatus("", "Local", err?.code || err?.message || "Disconnected");
    });

    return true;
  } catch (err) {
    console.error("[Sync] bindCloudSync failed:", err);
    cloudConnected = false;
    setSyncStatus("", "Local", err?.code || err?.message || "Connection failed");
    return false;
  }
}

/* =====================================================================
   PASSWORD GATE (SAVED ON DEVICE ONCE ENTERED)
   ===================================================================== */
export function isPasswordUnlocked() {
  return localStorage.getItem(PASSWORD_UNLOCKED_KEY) === "1";
}

export function applyGateVisibility() {
  document.getElementById("password-gate")?.classList.toggle("hidden", isPasswordUnlocked());
}

export function unlockWithPassword(input) {
  const val = String(input || "").trim();
  if (!val) return false;
  if (APP_PASSWORD && val !== APP_PASSWORD) return false;
  localStorage.setItem(PASSWORD_UNLOCKED_KEY, "1");
  applyGateVisibility();
  bindCloudSync();
  return true;
}

export function lockDevice() {
  localStorage.removeItem(PASSWORD_UNLOCKED_KEY);
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  cloudConnected = false;
  setSyncStatus("", "Local");
  applyGateVisibility();
}
