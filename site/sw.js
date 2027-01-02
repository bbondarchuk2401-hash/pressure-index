// Щоб програма відкривалася без інтернету. Качає лише власні файли з цього ж сервера.
const V = 'planb-1';
const FILES = ['./', 'app.css', 'app.js', 'gps.js', 'decide.js', 'route.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'f/latin-400.woff2', 'f/latin-600.woff2', 'f/latin-800.woff2', 'f/latin-ext-600.woff2', 'f/cyrillic-400.woff2', 'f/cyrillic-600.woff2', 'f/cyrillic-800.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
