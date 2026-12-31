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
function browser({
  state,
  privacy,
  settings = {},
  reply = () => 200,
  search = '',
  navigation = 'navigate',
  visibilityState = 'visible',
  today = day,
} = {}) {
  const saved = new Map();
  if (state) saved.set(store, JSON.stringify(state));
  if (privacy) saved.set(preference, privacy);
  const calls = [];
  const referrers = [];
  const handlers = new Map();
  const listen = (name, handler) => handlers.set(name, handler);
  const form = { addEventListener: listen, querySelector: () => ({}) };
  const window = {
    addEventListener: listen,
    location: { search },
    performance: { getEntriesByType: (type) => (type === 'navigation' ? [{ type: navigation }] : []) },
  };
  const document = { visibilityState, addEventListener: listen, querySelector: () => form };
  const navigator = { onLine: true, locks: { request: (_, fn) => fn() }, ...settings };
  client.runInNewContext({
    window,
    navigator,
    AbortSignal,
    document,
    Date: { now: () => today * 86400000 },
    crypto: { randomUUID },
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: (key) => saved.delete(key),
    },
    async fetch(path, options) {
      const batch = JSON.parse(options.body);
      referrers.push(options.referrerPolicy);
      calls.push({ path, batch });
      if (calls.length > 50) throw Error('Unexpected request loop');
      const status = await reply(batch, calls.length);
      return { status, ok: status === 200, json: async () => ({ ok: true }) };
    },
  });
  return {
    calls,
    referrers,
    navigator,
    state: () => JSON.parse(saved.get(store) ?? 'null'),
    document,
    emit: (name, data) => handlers.get(name)(data),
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
    const app = browser({ ...choice, search: '?src=qr' });
    app.track('start');
    app.emit('online');
    app.emit('pageshow');
    await flush();
    assert.deepEqual(app.calls, []);
    assert.equal(app.state(), null);
  }
});

test('one visible QR navigation counts once, including separate opens on the same day', async () => {
  const search = '?src=qr';
  const app = browser({ search, visibilityState: 'hidden' });
  app.emit('pageshow');
  await flush();
  assert.equal(app.calls.length, 0);
  app.document.visibilityState = 'visible';
  app.emit('visibilitychange');
  app.emit('online');
  app.emit('visibilitychange');
  app.emit('pageshow', { persisted: true });
  app.track('qr_open');
  app.track('unrecognized text');
  await flush();
  const batch = app.calls.flatMap((c) => c.batch);
  assert.deepEqual(app.referrers, ['no-referrer']);
  assert.deepEqual(
    batch.map((e) => e.event),
    ['first_visit', 'qr_open'],
  );
  assert.equal(batch[1].prior, 0);
  assert.notEqual(batch[0].id, batch[1].id);
  const next = browser({ search, state: app.state(), settings: { onLine: false } });
  await flush();
  const queued = next.state().queue;
  assert.deepEqual(
    queued.map((e) => e.event),
    ['qr_open'],
  );
  assert.notEqual(queued[0].id, batch[1].id);
  next.navigator.onLine = true;
  next.emit('online');
  await flush();
  assert.deepEqual(next.calls[0].batch, queued);
});

test('direct loads, extra parameters, reloads and history do not count as QR openings', async () => {
  for (const [search, navigation] of [
    [''],
    ['?src=other'],
    ['?src=QR'],
    ['?src=qr&src=qr'],
    ['?src=qr&name=private'],
    ['?src=qr', 'reload'],
    ['?src=qr', 'back_forward'],
  ]) {
    const app = browser({ search, navigation });
    await flush();
    assert.deepEqual(
      app.calls[0].batch.map((e) => e.event),
      ['first_visit'],
    );
    assert.doesNotMatch(JSON.stringify(app.calls), /private|src=/);
  }
  const restored = browser({ search: '?src=qr', visibilityState: 'hidden' });
  restored.emit('pagehide', { persisted: true });
  restored.document.visibilityState = 'visible';
  restored.emit('visibilitychange');
  restored.emit('pageshow', { persisted: true });
  await flush();
  assert.deepEqual(
    restored.calls[0].batch.map((e) => e.event),
    ['first_visit'],
  );
});

test('day 7 counts once with or without intervening visits and stores no persistent identifier', async () => {
  for (const offsets of [
    [0, 7, 8],
    [0, 1, 3, 6, 7, 8],
  ]) {
    let state, previous;
    for (const offset of offsets) {
      const today = day + offset;
      const app = browser({ state, today });
      app.emit('pageshow');
      app.emit('visibilitychange');
      await flush();
      const batch = app.calls.flatMap((c) => c.batch);
      assert.equal(batch.length, 1);
      assert.equal(batch[0].event, offset === 0 ? 'first_visit' : offset === 7 ? 'day7_visit' : 'visit');
      assert.equal(batch[0].prior, previous || 0);
      state = app.state();
      assert.deepEqual(state, { last: today, ...(offset < 7 ? { first: day } : {}), queue: [] });
      previous = today;
    }
  }
});

test('a late return or an older installation with no known first day stays out of day 7', async () => {
  for (const state of [
    { last: day - 7, queue: [] },
    { first: day - 8, last: day - 7, queue: [] },
  ]) {
    const app = browser({ state });
    await flush();
    assert.deepEqual(
      app.calls[0].batch.map((e) => e.event),
      ['visit'],
    );
    assert.deepEqual(app.state(), { last: day, queue: [] });
  }
});

test('a queued return remains a visit if its original arrival expires or is rejected', async () => {
  const settings = { onLine: false };
  const arrival = browser({ settings });
  await flush();
  const week = browser({ settings, state: arrival.state(), today: day + 7 });
  await flush();
  const state = week.state();
  assert.deepEqual(
    state.queue.map((q) => q.event),
    ['first_visit', 'day7_visit'],
  );
  const expired = browser({ state, today: day + 8 });
  const accepted = [];
  browser({
    state,
    today: day + 7,
    reply(batch) {
      if (batch.some((q) => q.event === 'first_visit')) return 400;
      accepted.push(...batch);
      return 200;
    },
  });
  await flush();
  assert.deepEqual(
    expired.calls[0].batch.map((q) => q.event),
    ['visit', 'visit'],
  );
  assert.deepEqual(accepted, [{ ...state.queue[1], event: 'visit' }]);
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
