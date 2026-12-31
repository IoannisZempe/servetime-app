import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setImmediate as flush } from 'node:timers/promises';
import { Script } from 'node:vm';

const client = new Script(await readFile(new URL('../public/beta.js', import.meta.url), 'utf8'));
const day = 20600;
const store = 'servetime:counts';
const preference = 'servetime:privacy';
const event = (name, when = day) => ({ id: randomUUID(), event: name, day: when, prior: 0 });

// Run the actual client in an isolated browser-like context. Every request stays
// in this fixture, so one event-loop turn drains the serialized promise queue.
function browser({ state, privacy, settings = {}, reply = () => 200 } = {}) {
  const saved = new Map();
  if (state) saved.set(store, JSON.stringify(state));
  if (privacy) saved.set(preference, privacy);
  const calls = [];
  const handlers = new Map();
  const listen = (name, handler) => handlers.set(name, handler);
  const form = { addEventListener: listen, querySelector: () => ({}) };
  const window = { addEventListener: listen };
  const navigator = { onLine: true, locks: { request: (_, fn) => fn() }, ...settings };
  client.runInNewContext({
    window,
    navigator,
    AbortSignal,
    document: { visibilityState: 'visible', addEventListener: listen, querySelector: () => form },
    Date: { now: () => day * 86400000 },
    crypto: { randomUUID },
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: (key) => saved.delete(key),
    },
    async fetch(path, options) {
      const batch = JSON.parse(options.body);
      calls.push({ path, batch });
      if (calls.length > 50) throw Error('Unexpected request loop');
      const status = await reply(batch, calls.length);
      return { status, ok: status === 200, json: async () => ({ ok: true }) };
    },
  });
  return {
    calls,
    navigator,
    state: () => JSON.parse(saved.get(store) ?? 'null'),
    emit: (name) => handlers.get(name)(),
    track: window.Beta.track,
    disable() {
      window.Beta.show(
        () => {},
        () => '',
      );
      handlers.get('input')({ target: { id: 'share-counts', checked: false } });
    },
  };
}

test('one rejected activity cannot block or discard valid siblings in a mixed batch', async () => {
  for (const status of [400, 413, 422]) {
    const accepted = [];
    const good = [event('plan'), event('start'), event('finish')];
    const bad = event('invalid');
    const app = browser({
      state: { last: day, queue: [good[0], bad, ...good.slice(1)] },
      reply(batch) {
        if (batch.some((row) => row.id === bad.id)) return status;
        accepted.push(...batch);
        return 200;
      },
    });
    await flush();
    assert.deepEqual(accepted, good);
    assert.deepEqual(app.state().queue, []);
    assert.ok(app.calls.some((c) => c.batch.length === 1 && c.batch[0].id === bad.id));
    app.track('plan');
    await flush();
    assert.equal(accepted.length, 4);
  }
});

test('timeouts, throttling, server errors and connection loss retry the original receipts', async () => {
  for (const status of [408, 429, 500, 503, 'network']) {
    const queue = [event('visit'), event('start')];
    const app = browser({
      state: { last: day, queue },
      reply(_, attempt) {
        if (attempt !== 1) return 200;
        if (status === 'network') throw new TypeError('Offline');
        return status;
      },
    });
    await flush();
    assert.equal(app.calls.length, 1);
    assert.deepEqual(app.state().queue, queue);
    app.emit('online');
    await flush();
    assert.deepEqual(app.calls[1].batch, queue);
    assert.deepEqual(app.state().queue, []);
  }
});

test('privacy controls prevent analytics writes and network requests', async () => {
  for (const choice of [
    { settings: { globalPrivacyControl: true } },
    { settings: { doNotTrack: '1' } },
    { privacy: 'off' },
  ]) {
    const app = browser(choice);
    app.track('start');
    app.emit('online');
    app.emit('pageshow');
    await flush();
    assert.deepEqual(app.calls, []);
    assert.equal(app.state(), null);
  }
});

test('opting out in flight removes the queue and a late delivery cannot restore it', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const app = browser({ reply: () => promise });
  await flush();
  assert.equal(app.calls.length, 1);
  app.disable();
  resolve(200);
  app.track('plan');
  app.emit('online');
  await flush();
  assert.equal(app.state(), null);
  assert.equal(app.calls.length, 1);
});

test('offline tracking filters invalid days, queues one visit and sends only counts on reconnect', async () => {
  const app = browser({
    state: { last: day - 1, queue: [event('start', day + 1), null, event('plan', day - 8)] },
    settings: { onLine: false, locks: undefined },
  });
  app.track('plan');
  app.emit('visibilitychange');
  await flush();
  assert.deepEqual(app.calls, []);
  const queue = app.state().queue;
  assert.deepEqual(
    queue.map((row) => [row.event, row.prior]),
    [
      ['visit', day - 1],
      ['plan', 0],
    ],
  );
  assert.notEqual(queue[0].id, queue[1].id);
  for (const row of queue) assert.deepEqual(Object.keys(row).sort(), ['day', 'event', 'id', 'prior']);
  app.navigator.onLine = true;
  app.emit('online');
  await flush();
  assert.deepEqual(app.calls, [{ path: '/api/activity', batch: queue }]);
  assert.deepEqual(app.state().queue, []);
});
