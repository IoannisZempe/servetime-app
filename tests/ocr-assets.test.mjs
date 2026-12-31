import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { brotliDecompressSync } from 'node:zlib';
import { withOcrAssets } from '../scripts/ocr-assets.mjs';
import { productionServer } from '../scripts/production.mjs';

const origin = 'https://kitchen.example';
const assets = {
  '/ocr/v1/ort.mjs': 'text/javascript',
  '/ocr/v1/ort-wasm-simd-threaded.mjs': 'text/javascript',
  '/ocr/v1/ort-wasm-simd-threaded.wasm': 'application/wasm',
  '/ocr/v1/det.onnx': 'application/octet-stream',
  '/ocr/v1/rec.onnx': 'application/octet-stream',
  '/ocr/v1/dict.json': 'application/json',
};
const request = (path, method = 'GET') => new Request(new URL(path, origin), { method });
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'servetime-ocr-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const app = withOcrAssets(
    {
      fetch(req, bindings) {
        return new Response(bindings.page + new URL(req.url).pathname);
      },
    },
    dir,
  );
  return { dir, app, get: (path, method) => app.fetch(request(path, method), { page: 'app ' }) };
}

test('only allowlisted reader files stream on demand with matching GET and HEAD metadata', async (t) => {
  const { dir, get } = await fixture(t);
  const data = Buffer.alloc(160000, 17);
  for (const [path, mime] of Object.entries(assets)) {
    await writeFile(join(dir, path.split('/').at(-1)), data);
    const head = await get(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.get('content-type'), mime);
    assert.equal(head.headers.get('content-length'), String(data.length));
    assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
    assert.match(head.headers.get('cache-control'), /immutable/);
    const res = await get(path);
    assert.deepEqual([...res.headers], [...head.headers]);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);
  }
  assert.equal((await get('/ocr/v1/det.onnx', 'POST')).status, 405);
  assert.equal(await (await get('/menu-reader.js')).text(), 'app /menu-reader.js');
});

test('production negotiates streaming Brotli for WASM only, retaining the raw fallback', async (t) => {
  const { dir, app } = await fixture(t);
  const wasm = '/ocr/v1/ort-wasm-simd-threaded.wasm';
  const data = Buffer.alloc(250000, 32);
  await writeFile(join(dir, wasm.split('/').at(-1)), data);
  await writeFile(join(dir, 'det.onnx'), data);
  const host = new URL(origin).host;
  const server = productionServer(
    { SERVETIME_DOMAIN: host, PORT: '8000', RAILWAY_VOLUME_MOUNT_PATH: dir },
    app,
  );
  const get = (url, encoding, method = 'GET') =>
    server.handle({
      url,
      method,
      headers: { host, 'accept-encoding': encoding },
    });
  try {
    const response = await get(wasm, 'gzip, br');
    assert.equal(response.headers.get('content-type'), 'application/wasm');
    assert.equal(response.headers.get('content-encoding'), 'br');
    assert.equal(response.headers.get('vary'), 'Accept-Encoding');
    assert.ok(!response.headers.has('content-length'));
    assert.deepEqual(brotliDecompressSync(await response.arrayBuffer()), data);
    const head = await get(wasm, 'br;q=0.8', 'HEAD');
    assert.deepEqual([...head.headers], [...response.headers]);
    assert.equal(head.body, null);
    for (const raw of [await get(wasm, 'gzip, br;q=0'), await get('/ocr/v1/det.onnx', 'br')]) {
      assert.equal(raw.headers.get('content-encoding'), null);
      assert.deepEqual(Buffer.from(await raw.arrayBuffer()), data);
    }
    assert.equal((await server.handle({ url: wasm, headers: { host: 'other.example' } })).status, 403);
  } finally {
    server.close();
  }
});

test('missing, empty and unlisted reader files stay unavailable without blocking the app', async (t) => {
  const { dir, get } = await fixture(t);
  await writeFile(join(dir, 'private.txt'), 'unlisted');
  await writeFile(join(dir, 'dict.json'), '');
  for (const path of ['/ocr/v1/det.onnx', '/ocr/v1/dict.json', '/ocr/v1/private.txt', '/ocr/v2/ort.mjs']) {
    const res = await get(path);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.body, null);
  }
  assert.equal(await (await get('/')).text(), 'app /');
});

// Exercise the real service worker with in-memory storage and a stub transport.
async function serviceWorker(fetch, unavailable) {
  const listeners = {};
  const storage = new Map();
  const self = {
    location: { origin },
    clients: { claim() {} },
    addEventListener(name, fn) {
      listeners[name] = fn;
    },
  };
  const caches = {
    keys: async () => [...storage.keys()],
    delete: async (name) => storage.delete(name),
    async open(name) {
      if (unavailable === 'open') throw Error('Storage disabled');
      if (!storage.has(name)) storage.set(name, new Map());
      const cache = storage.get(name);
      return {
        match: async (path) => cache.get(path)?.clone(),
        async put(path, result) {
          if (unavailable === 'put') throw Error('Storage full');
          cache.set(path, result);
        },
      };
    },
  };
  const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  runInNewContext(source.replace('/* shell */ {}', '{"/":"text/html"}'), { self, caches, fetch, URL });
  return async (name, request) => {
    let response;
    const waits = [];
    listeners[name]({
      request,
      waitUntil: (promise) => waits.push(promise),
      respondWith: (promise) => {
        response = promise;
      },
    });
    await Promise.all(waits);
    return response;
  };
}

test('install skips OCR and only requested same-origin assets persist across shell updates', async () => {
  const calls = [];
  const dispatch = await serviceWorker(async (req) => {
    const path = typeof req === 'string' ? req : new URL(req.url).pathname;
    calls.push(path);
    return new Response(path, { headers: { 'content-type': assets[path] ?? 'text/html' } });
  });
  await dispatch('install');
  assert.deepEqual(calls, ['/']);
  const paths = Object.keys(assets);
  for (const path of paths) assert.equal(await (await dispatch('fetch', request(path))).text(), path);
  assert.deepEqual(calls, ['/', ...paths]);
  await dispatch('activate');
  for (const path of paths) assert.equal(await (await dispatch('fetch', request(path))).text(), path);
  for (const req of [
    request('/ocr/v1/private.txt'),
    request('https://other.example' + paths[0]),
    request(paths[0], 'POST'),
    request('/api/insights'),
  ])
    assert.equal(await dispatch('fetch', req), undefined);
  assert.deepEqual(calls, ['/', ...paths]);
});

test('failed or wrong-type downloads are retried and storage errors do not prevent reading online', async () => {
  const path = '/ocr/v1/det.onnx';
  const req = request(path);
  const ok = () => new Response('model', { headers: { 'content-type': assets[path] } });
  const results = [
    new Response(null, { status: 404, headers: { 'content-type': assets[path] } }),
    new Response('error page', { headers: { 'content-type': 'text/html' } }),
    ok(),
  ];
  const dispatch = await serviceWorker(async () => results.shift());
  assert.equal((await dispatch('fetch', req)).status, 404);
  assert.equal(await (await dispatch('fetch', req)).text(), 'error page');
  assert.equal(await (await dispatch('fetch', req)).text(), 'model');
  for (const failure of ['open', 'put']) {
    const noCache = await serviceWorker(ok, failure);
    assert.equal(await (await noCache('fetch', req)).text(), 'model');
  }
});
