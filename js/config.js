import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, initializeFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

/**
 * Paste your Firebase web app config here (from Firebase Console -> Project Settings -> Your apps).
 * Until these placeholders are replaced, the app runs in Local mode using localStorage.
 */
const firebaseConfig = {
  apiKey: "AIzaSyAFUxfAJ5hOjMYViDX825bPkGQeffxft5k",
  authDomain: "meal-prep-d66ed.firebaseapp.com",
  projectId: "meal-prep-d66ed",
  storageBucket: "meal-prep-d66ed.firebasestorage.app",
  messagingSenderId: "1019197084580",
  appId: "1:1019197084580:web:cd1b38f435610760672731"
};

export const COLLECTION_NAME = "travel_plan";
export const SHARED_DOC_ID = "shared_trip_v1";
export const STORAGE_KEY = "travel_plan_v1_state";
export const GEMINI_KEY_STORAGE = "travel_plan_gemini_api_key_v1";
export const PASSWORD_UNLOCKED_KEY = "travel_plan_password_unlocked_v1";
export const APP_PASSWORD = ""; // Optional: set a specific password string here, or leave "" to accept any non-empty password like meal-prep
export const DEVICE_ID = "dev_" + Math.random().toString(36).slice(2, 10);

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  !firebaseConfig.apiKey.startsWith("YOUR_") &&
  firebaseConfig.projectId &&
  !firebaseConfig.projectId.startsWith("YOUR_")
);

let authInstance = null;
let dbInstance = null;

if (isFirebaseConfigured) {
  const firebaseApp = initializeApp(firebaseConfig);
  authInstance = getAuth(firebaseApp);
  try {
    dbInstance = initializeFirestore(firebaseApp, {
      experimentalAutoDetectLongPolling: true
    });
  } catch (_) {
    dbInstance = getFirestore(firebaseApp);
  }
}

export const auth = authInstance;
export const db = dbInstance;
