// The build inserts a version derived from the app and an explicit list of its static files.
const prefix = 'servetime-shell-';
const cacheName = prefix + '__VERSION__';
const files = /* shell */ {};
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await Promise.all(
        Object.entries(files).map(async ([path, mime]) => {
          const result = await fetch(path, { cache: 'reload', redirect: 'error' });
          if (!result.ok || result.headers.get('content-type')?.split(';')[0] !== mime)
            throw new Error('Unable to prepare ' + path + ' for offline use');
          await cache.put(path, result);
        }),
      );
    })(),
  );
  // An existing cooking session keeps its current version until the last tab closes.
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!Object.hasOwn(files, path)) return;
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(cacheName)).match(path);
      return cached || fetch(request);
    })(),
  );
});
