// Keeps the app and its libraries on the device so Tilly opens and scans offline.
// Always asks the network first and skips the browser's HTTP cache, so a new version
// never mixes with pieces of an old one.
const CACHE = 'tilly-202612230515';
const PRECACHE = [
  './', 'index.html', 'boot.js', 'app.css', 'app.js', 'engrave.js', 'scan.js', 'reader.js', 'docs.css', 'docs.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'terms.html', 'privacy.html', 'licenses.html',
  'vendor/capacitor.js', 'vendor/qrcode.js', 'vendor/supabase.js', 'vendor/reader/find.bin', 'vendor/reader/read.bin', 'vendor/reader/reader-fma.wasm', 'vendor/reader/reader-simd.wasm',
  'fonts/dm-mono-latin-400-normal.woff2', 'fonts/dm-mono-latin-500-normal.woff2', 'fonts/imbue-latin-opsz-normal.woff2', 'fonts/public-sans-latin-wght-normal.woff2',
];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' }))))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match(e.request, { ignoreSearch: true })))
  );
});
