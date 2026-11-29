// sw.js - Radiation Dose Simulation (PWA)
// Network-first: always fresh when online, works offline from the cache.
// Bump CACHE_VERSION when the file list below changes.
const CACHE_VERSION = 'dose-simulator-v3';
const ASSETS = [
  "./",
  "index.html",
  "css/tokens.css",
  "css/base.css",
  "css/components.css",
  "js/app.js",
  "js/data.js",
  "js/dispersed-chart.js",
  "js/i18n.js",
  "js/interpolation.js",
  "js/pdd-chart.js",
  "vendor/chart.umd.js",
  "fonts/inter-latin-400-normal.woff2",
  "fonts/inter-latin-500-normal.woff2",
  "fonts/inter-latin-700-normal.woff2",
  "fonts/noto-sans-arabic-arabic-400-normal.woff2",
  "fonts/noto-sans-arabic-arabic-500-normal.woff2",
  "fonts/noto-sans-arabic-arabic-700-normal.woff2",
  "locales/ar.json",
  "locales/en.json",
  "data/references.json",
  "data/anthropometry.json",
  "js/csv-import.js",
  "data/datasets/index.json",
  "data/datasets/benghazi-6mv-10x10.json",
  "data/datasets/ibrahim-6mv-10x10.json",
  "data/dispersed/index.json",
  "data/dispersed/left-lung-6mv-ornl.json",
  "data/dispersed/colon-6mv-ornl.json",
  "data/dispersed/liver-6mv-ornl.json",
  "data/dispersed/brain-6mv-ornl.json",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((hit) => {
          if (hit) return hit;
          if (request.mode === 'navigate') return caches.match('index.html');
          return Response.error();
        })
      )
  );
});
// end of sw.js
