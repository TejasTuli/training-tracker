const CACHE = 'train-v5';
const FILES = ['./', './index.html', './style.css', './app.js', './logic.js', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Network first so updates arrive when online. The cached copy is used when offline, when the
// server returns an error, and when the signal is too weak to answer within WAIT.
const WAIT = 3000;
let weakUntil = 0; // after one timeout, stop waiting for a minute, so the page's other files don't each take 3 s
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  let answered = false;
  const network = fetch(e.request).finally(() => { answered = true; });
  e.waitUntil(network.then(async (r) => { if (r.ok) { const copy = r.clone(); await (await caches.open(CACHE)).put(e.request, copy); } }).catch(() => {}));
  const slow = new Promise((res) => setTimeout(res, Date.now() < weakUntil ? 0 : WAIT)).then(cached).then((c) => {
    if (c && !answered) weakUntil = Date.now() + 60000;
    return c || network;
  });
  e.respondWith(Promise.race([network.then(async (r) => (r.ok ? r : (await cached()) || r)), slow]).catch(cached));
});
