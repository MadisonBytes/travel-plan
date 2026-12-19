import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, initializeFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

/**
 * Paste your Firebase web app config here (from Firebase Console -> Project Settings -> Your apps).
 * Until these placeholders are replaced, the app runs in Local mode using localStorage.
 */
export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

export const COLLECTION_NAME = "travel_plan";
export const SHARED_DOC_ID = "shared_trip_v1";
export const STORAGE_KEY = "travel_plan_v1_state";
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
