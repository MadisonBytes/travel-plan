import { signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { doc, getDoc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import {
  APP_PASSWORD,
  COLLECTION_NAME,
  DEVICE_ID,
  PASSWORD_UNLOCKED_KEY,
  SHARED_DOC_ID,
  STORAGE_KEY,
  auth,
  db,
  isFirebaseConfigured
} from "./config.js";

let unsubscribeSnapshot = null;
let saveDebounceTimer = null;
let isApplyingRemote = false;
let cloudConnected = false;
let lastSyncError = "";

let storeHooks = {
  getState: () => ({}),
  applyRemoteState: () => {}
};

export function registerSyncStore(hooks) {
  storeHooks = { ...storeHooks, ...hooks };
}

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
    return "Firebase is not configured. Trips are saved locally on this device.";
  }
  if (cloudConnected) {
    return `Connected to Firestore (${COLLECTION_NAME}/${SHARED_DOC_ID}). Changes sync automatically across devices.`;
  }
  return lastSyncError
    ? `Local mode (${lastSyncError}).`
    : "Local mode (not connected to Firestore).";
}

function getSharedDocRef() {
  return doc(db, COLLECTION_NAME, SHARED_DOC_ID);
}

export function readLocalRaw() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.error("[Sync] Failed to read local state:", err);
    return null;
  }
}

export function writeLocalAndScheduleCloud(stateSnapshot) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stateSnapshot));
  } catch (err) {
    console.error("[Sync] localStorage write failed:", err);
  }
  scheduleCloudSave();
}

async function pushCloud() {
  if (!isFirebaseConfigured || !cloudConnected) return false;
  try {
    const payload = JSON.parse(JSON.stringify({
      updatedAt: new Date().toISOString(),
      updatedBy: DEVICE_ID,
      state: storeHooks.getState()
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

function scheduleCloudSave() {
  if (isApplyingRemote || !isFirebaseConfigured || !cloudConnected) return;
  setSyncStatus("saving", "Saving…");
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => pushCloud(), 350);
}

function handleRemote(remoteState) {
  isApplyingRemote = true;
  try {
    storeHooks.applyRemoteState(remoteState);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(storeHooks.getState()));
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
      handleRemote(snap.data().state);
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
        handleRemote(s.data().state);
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
  const unlocked = isPasswordUnlocked();
  document.getElementById("password-gate")?.classList.toggle("hidden", unlocked);
  document.body.classList.toggle("app-locked", !unlocked);
  if (!unlocked) {
    setTimeout(() => document.getElementById("gate-password-input")?.focus(), 40);
  }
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
