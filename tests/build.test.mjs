import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Exercise the real packaged app, including recursive filesystem paths on Windows.
test('offline shell has portable URLs, correct MIME types and the current application files', async () => {
  await import('../scripts/build.mjs');
  const { default: app } = await import('../dist/server/index.js');
  const get = (path) => app.fetch(new Request('https://kitchen.example' + path));
  const serviceWorker = await (await get('/sw.js')).text();
  const files = JSON.parse(serviceWorker.match(/const files = (\{[^\n]+\});/)[1]);
  assert.ok(files['/session.js']);
  assert.ok(files['/assets/gifenc.js']);
  for (const [path, type] of Object.entries(files)) {
    assert.match(path, /^\/[^\\]*$/);
    assert.doesNotMatch(path, /^\/(?:api\/|insights)/);
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type').split(';')[0], type, path);
    const local = new URL('../public' + (path === '/' ? '/index.html' : path), import.meta.url);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(local), path);
  }
  for (const name of ['kitchen', 'supper']) assert.equal(files['/assets/' + name + '.avif'], 'image/avif');
  for (const path of ['/', '/insights']) {
    const response = await get(path);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
  }
  assert.doesNotMatch(await (await get('/')).text(), /<script[^>]+gifenc\.js/);
  assert.equal((await get('/api/insights')).status, 401);
});

test('personal hosting keeps the planner and importer but omits analytics, feedback and reports', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'servetime-personal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const file of ['public', 'scripts/build.mjs', 'worker']) {
    await cp(new URL('../' + file, import.meta.url), join(dir, file), { recursive: true });
  }
  execFileSync(process.execPath, ['scripts/build.mjs', '--personal'], { cwd: dir });
  const app = (await import(pathToFileURL(join(dir, 'dist/server/index.js')).href)).default;
  const get = (path) => app.fetch(new Request('https://kitchen.example' + path));
  for (const path of [
    '/insights',
    '/insights.html',
    '/beta.js',
    '/api/insights',
    '/api/activity',
    '/api/feedback',
  ])
    assert.equal((await get(path)).status, 404, path);
  for (const path of ['/', '/sw.js']) {
    const response = await get(path);
    const html = await response.text();
    assert.match(html, /app\.js/);
    assert.doesNotMatch(html, /beta\.js|feedback\.css/);
  }
  assert.equal((await get('/api/recipes/import')).status, 405);
});
