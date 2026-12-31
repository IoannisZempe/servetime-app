// The build inserts a version derived from the app and an explicit list of its static files.
const prefix = 'servetime-shell-';
const cacheName = prefix + '__VERSION__';
const files = /* shell */ {};
// These larger assets are downloaded only when someone uses the menu reader.
// Keep this cache through unrelated updates to the cooking app.
const readerPrefix = 'servetime-ocr-';
const readerCache = readerPrefix + 'v1';
const readerFiles = {
  '/ocr/v1/ort.mjs': 'text/javascript',
  '/ocr/v1/ort-wasm-simd-threaded.mjs': 'text/javascript',
  '/ocr/v1/ort-wasm-simd-threaded.wasm': 'application/wasm',
  '/ocr/v1/det.onnx': 'application/octet-stream',
  '/ocr/v1/rec.onnx': 'application/octet-stream',
  '/ocr/v1/dict.json': 'application/json',
};

async function loadReaderFile(request, path) {
  let cache;
  try {
    cache = await caches.open(readerCache);
    const cached = await cache.match(path);
    if (cached) return { response: cached };
  } catch {
    // Private browsing or a full device can make storage unavailable.
  }
  const response = await fetch(request);
  if (
    cache &&
    response.status === 200 &&
    !response.redirected &&
    response.headers.get('content-type')?.split(';')[0] === readerFiles[path]
  ) {
    return { response, saved: cache.put(path, response.clone()).catch(() => {}) };
  }
  return { response };
}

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
        if (
          (key.startsWith(prefix) && key !== cacheName) ||
          (key.startsWith(readerPrefix) && key !== readerCache)
        )
          await caches.delete(key);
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
  if (Object.hasOwn(readerFiles, path)) {
    const result = loadReaderFile(request, path);
    event.respondWith(result.then(({ response }) => response));
    event.waitUntil(
      result.then(
        ({ saved }) => saved,
        () => {},
      ),
    );
    return;
  }
  if (!Object.hasOwn(files, path)) return;
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(cacheName)).match(path);
      return cached || fetch(request);
    })(),
  );
});
