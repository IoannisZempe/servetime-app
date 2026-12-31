import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { productionServer } from '../scripts/production.mjs';
import worker from '../worker/index.mjs';

const domain = 'meals.example';
const origin = 'https://' + domain;
const secret = () => randomBytes(32).toString('base64url');
// Individual tests must close SQLite before Windows can remove the directory.
const root = mkdtempSync(join(tmpdir(), 'servetime-production-'));
after(() => rmSync(root, { recursive: true, force: true }));
function settings() {
  const mount = mkdtempSync(join(root, 'db-'));
  return {
    RAILWAY_PUBLIC_DOMAIN: domain,
    PORT: '8080',
    RAILWAY_VOLUME_MOUNT_PATH: mount,
    SERVETIME_ADMIN_PASSWORD: secret(),
  };
}
const credentials = (password, name = 'owner') => ({
  authorization: 'Basic ' + Buffer.from(name + ':' + password).toString('base64'),
});
function request(url, headers = {}, body) {
  return Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    url,
    method: body ? 'POST' : 'GET',
    headers: {
      host: domain,
      ...(body && { 'content-type': 'application/json', origin }),
      ...headers,
    },
  });
}
// Static assets are embedded at build time. Exercise the actual API and SQLite migrations.
const app = {
  fetch(req, bindings) {
    if (new URL(req.url).pathname.startsWith('/api/')) return worker.fetch(req, bindings);
    return new Response('Page');
  },
};

test('production requires a hostname, port and existing absolute storage directory', () => {
  const env = settings();
  for (const patch of [
    { RAILWAY_PUBLIC_DOMAIN: undefined },
    { SERVETIME_DOMAIN: origin },
    { SERVETIME_DOMAIN: domain + ':80' },
    { PORT: undefined },
    { PORT: '65536' },
    { PORT: '0' },
    { RAILWAY_VOLUME_MOUNT_PATH: undefined },
    { RAILWAY_VOLUME_MOUNT_PATH: 'relative' },
    { RAILWAY_VOLUME_MOUNT_PATH: join(env.RAILWAY_VOLUME_MOUNT_PATH, 'missing') },
  ]) {
    assert.throws(() => productionServer({ ...env, ...patch }, app), /Set /);
  }
});

test('only the exact health endpoint bypasses the configured hostname', async (t) => {
  const env = { ...settings(), SERVETIME_DOMAIN: 'cook.example' };
  const server = productionServer(env, app);
  t.after(server.close);
  assert.equal(server.port, 8080);
  const { handle } = server;
  for (const method of ['GET', 'HEAD', 'POST']) {
    const res = await handle({ url: '/healthz', method, headers: {} });
    assert.equal(res.status, method === 'POST' ? 405 : 200);
    assert.equal(await res.text(), '');
  }
  for (const path of ['/', '/healthz/../insights', '/api/insights']) {
    const res = await handle(request(path, { 'x-forwarded-host': env.SERVETIME_DOMAIN }));
    assert.equal(res.status, 403);
  }
  assert.equal((await handle(request('/', { host: env.SERVETIME_DOMAIN }))).status, 200);
});

test('owner pages, assets and report require Basic auth and cannot be cached', async (t) => {
  const env = settings();
  const server = productionServer(env, app);
  t.after(server.close);
  const { handle } = server;
  for (const path of [
    '/insights',
    '/insights/',
    '/insights.html',
    '/insights.js',
    '/insights.css',
    '/api/insights?days=7',
    '/other/../api/insights',
  ]) {
    const denied = await handle(request(path));
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate'), /^Basic realm=/);
    assert.match(denied.headers.get('cache-control'), /no-store/);
    assert.equal(await denied.text(), '');
    const granted = await handle(request(path, credentials(env.SERVETIME_ADMIN_PASSWORD)));
    assert.equal(granted.status, 200);
    assert.match(granted.headers.get('cache-control'), /no-store/);
  }
  for (const headers of [
    credentials(secret()),
    credentials(env.SERVETIME_ADMIN_PASSWORD, 'guest'),
    { 'x-forwarded-for': '127.0.0.1' },
  ]) {
    assert.equal((await handle(request('/api/insights', headers))).status, 401);
  }
});

test('missing or invalid owner password disables reports while cooking remains public', async () => {
  const env = settings();
  for (const value of [undefined, secret().slice(0, 31), secret() + '\n']) {
    const server = productionServer({ ...env, SERVETIME_ADMIN_PASSWORD: value }, app);
    try {
      for (const path of ['/insights', '/api/insights']) {
        const res = await server.handle(request(path, credentials(value)));
        assert.equal(res.status, 503);
        assert.ok(!res.headers.has('www-authenticate'));
      }
      assert.equal((await server.handle(request('/'))).status, 200);
    } finally {
      server.close();
    }
  }
});

test('public feedback and activity persist across restarts without owner access', async (t) => {
  const env = settings();
  const server = productionServer({ ...env, SERVETIME_ADMIN_PASSWORD: undefined }, app);
  const note = { id: randomUUID(), category: 'idea', message: 'Recipe timers', rating: 5 };
  const event = { id: randomUUID(), day: Math.floor(Date.now() / 86400000), event: 'visit', prior: 0 };
  try {
    const badOrigin = request('/api/feedback', { origin: 'https://other.example' }, note);
    assert.equal((await server.handle(badOrigin)).status, 403);
    assert.equal((await server.handle(request('/api/feedback', {}, note))).status, 201);
    assert.equal((await server.handle(request('/api/activity', {}, [event]))).status, 200);
  } finally {
    server.close();
  }
  assert.ok(statSync(join(env.RAILWAY_VOLUME_MOUNT_PATH, 'servetime.sqlite')).isFile());
  const next = productionServer(env, app);
  t.after(next.close);
  const report = await next.handle(request('/api/insights', credentials(env.SERVETIME_ADMIN_PASSWORD)));
  const data = await report.json();
  assert.equal(data.totals.visitors, 1);
  assert.equal(data.items[0].message, note.message);
});

test('recipe import preserves same-origin checks without forwarding credentials or proxy identity', async (t) => {
  const env = settings();
  const getPage = () =>
    Response.json({
      '@type': 'Recipe',
      name: 'Pasta',
      recipeInstructions: ['Boil for 10 minutes.'],
    });
  const server = productionServer(
    env,
    {
      fetch(req, bindings) {
        assert.deepEqual([...req.headers.keys()], ['content-type', 'origin', 'sec-fetch-site']);
        assert.equal(bindings.authorize().status, 403);
        assert.equal(bindings.clientAddress, null);
        return worker.fetch(req, bindings);
      },
    },
    getPage,
  );
  t.after(server.close);
  const headers = {
    ...credentials(env.SERVETIME_ADMIN_PASSWORD),
    cookie: 'a=b',
    'x-forwarded-for': '192.0.2.1',
    'sec-fetch-site': 'same-origin',
  };
  const importPage = () =>
    server.handle(request('/api/recipes/import', headers, { url: 'https://food.example/pasta' }));
  const res = await importPage();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).name, 'Pasta');
  headers['sec-fetch-site'] = 'cross-site';
  assert.equal((await importPage()).status, 403);
});
