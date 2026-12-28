// Pirate Hexwars: The Age of Booty service worker. Lets the game be installed to the home screen and start fast.
// It only ever caches this site's own files. The live game itself (WebSocket, /health) always goes to the network.
const VERSION = 'pirate-hexwars-sw-1';
const SHELL = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/health')) return;
  const hashed = /\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css|png|svg|woff2)$/.test(url.pathname);
  if (hashed) {                                   // built files never change under the same name: cache first
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; })));
    return;
  }
  e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; }).catch(() => caches.match(req).then(hit => hit || caches.match('./'))));   // everything else: network first, cache when offline
});
