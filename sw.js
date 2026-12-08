// Offline-Cache für die App-Dateien. Daten selbst liegen in IndexedDB.
const CACHE = 'fitcoach-v7';
const FILES = ['./', 'index.html', 'style.css', 'db.js', 'calc.js', 'coach.js', 'training.js', 'training-ui.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'vendor/zxing-browser.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // Lebensmittel-Datenbank immer live
  // Netzwerk zuerst (für Updates), sonst Cache
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
