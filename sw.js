const CACHE_NAME = 'mindy-reader-shell-v46';
const ASSETS = ['./', './index.html', './styles.css?v=46', './app.js?v=46', './manifest.json', './icon.svg'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', ev => {
  const url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  ev.respondWith(
    fetch(ev.request, { cache: 'no-store' })
      .then(res => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(ev.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(ev.request))
  );
});
