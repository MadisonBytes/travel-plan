/* =====================================================================
   LIGHTWEIGHT SERVICE WORKER FOR GITLAB PAGES PWA
   Network-first for same-origin app shell so updates apply immediately
   when online, with automatic offline fallback on trips.
   ===================================================================== */
const CACHE_NAME = "travel-atlas-v12";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon.svg",
  "./css/tokens.css",
  "./css/layout.css",
  "./css/components.css",
  "./js/main.js",
  "./js/config.js",
  "./js/ai.js",
  "./js/sync.js",
  "./js/store.js",
  "./js/themes.js",
  "./js/utils.js",
  "./js/google-links.js",
  "./js/views/trips.js",
  "./js/views/itinerary.js",
  "./js/views/locations.js",
  "./js/views/todo.js",
  "./js/views/budget.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Only cache same-origin requests (never intercept Firebase/Firestore or external APIs)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
  );
});
