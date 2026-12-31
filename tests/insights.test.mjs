import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { localDatabase } from '../scripts/local-db.mjs';

const origin = 'https://kitchen.example';
const today = Math.floor(Date.now() / 86400000);
const uuid = () => crypto.randomUUID();
const fixture = (t) => {
  const DB = localDatabase();
  t.after(() => DB.close());
  const env = { DB, clientAddress: uuid(), authorize: () => ({ status: 200 }) };
  const get = (path, headers = {}) => worker.fetch(new Request(origin + path, { headers }), env);
  const post = (path, value, extra = {}) =>
    worker.fetch(
      new Request(origin + path, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...extra },
        body: JSON.stringify(value),
      }),
      env,
    );
  const report = async (days = 7, cursor = '') => {
    const res = await get('/api/insights?days=' + days + '&cursor=' + encodeURIComponent(cursor));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    return res.json();
  };
  return { env, get, post, report };
};
const note = () => ({ id: uuid(), message: 'More timers', rating: 4, category: 'idea' });
const event = (event = 'visit', day = today, prior = 0) => ({ id: uuid(), event, day, prior });

test('reports are private by default and accept only server-side authorization', async (t) => {
  const { get, post, env, report } = fixture(t);
  await post('/api/feedback', note());
  assert.equal((await report()).feedback.total, 1);
  assert.equal((await get('/api/insights?days=90')).status, 400);
  assert.equal((await get('/api/insights?cursor=unknown')).status, 400);
  assert.equal((await get('/api/insights?offset=20')).status, 400);
  delete env.authorize;
  const denied = await get('/api/insights');
  assert.equal(denied.status, 401);
  const data = await denied.json();
  assert.equal(data.authPath, null);
  assert.doesNotMatch(JSON.stringify(data), /More timers/);
  env.authorize = () => ({ status: 403, authPath: 'https://another.example/' });
  const other = await get('/api/insights');
  assert.equal(other.status, 403);
  assert.equal((await other.json()).authPath, null);
  env.authorize = async () => ({ status: 401, authPath: '/owner-login' });
  assert.equal((await (await get('/api/insights')).json()).authPath, '/owner-login');
});
test('feedback is write-only outside the private report, with safe retries and optional rating', async (t) => {
  const { get, post, report } = fixture(t);
  const feedback = note();
  for (let i = 0; i < 2; i++) {
    const result = await post('/api/feedback', feedback);
    assert.equal(result.status, 201);
    assert.deepEqual(await result.json(), { ok: true });
  }
  assert.equal((await get('/api/feedback')).status, 405);
  assert.equal((await post('/api/feedback', { ...note(), rating: null })).status, 201);
  assert.equal((await post('/api/feedback', { ...note(), message: '', rating: 5 })).status, 201);
  const data = await report();
  assert.deepEqual(data.feedback, { total: 3, average: 4.5, rated: 2 });
  assert.equal(data.items.length, 3);
  assert.ok(data.items.every((i) => !i.receipt && !i.email));
});
test('invalid input, cross-site requests and excessive size are rejected', async (t) => {
  const { post, report, env } = fixture(t);
  for (const patch of [
    { rating: 6 },
    { rating: 0 },
    { rating: 2.5 },
    { rating: null, message: ' ' },
    { message: 'a'.repeat(1501) },
    { category: 'invalid' },
    { id: 'invalid' },
    { email: 'someone' },
  ]) {
    env.clientAddress = uuid();
    assert.equal((await post('/api/feedback', { ...note(), ...patch })).status, 400);
  }
  assert.equal((await post('/api/feedback', { ...note(), message: 'x'.repeat(9000) })).status, 413);
  for (const headers of [
    { origin: 'https://another.example' },
    { 'sec-fetch-site': 'cross-site' },
    { 'content-type': 'text/plain' },
  ]) {
    assert.equal((await post('/api/feedback', note(), headers)).status, 403);
  }
  assert.equal((await report()).feedback.total, 0);
});
test('feedback bursts are limited even without a trusted client address', async (t) => {
  const { post, env } = fixture(t);
  delete env.clientAddress;
  const submit = () => post('/api/feedback', note());
  for (let i = 0; i < 5; i++) assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 429);
  env.clientAddress = uuid();
  assert.equal((await submit()).status, 201);
});
test('counts distinct active browsers across dates and excludes repeat deliveries', async (t) => {
  const { post, report } = fixture(t);
  const events = [
    event('visit', today - 2),
    event('visit', today, today - 2),
    event('visit', today, today - 14),
    event('plan'),
    event('start'),
    event('finish'),
  ];
  for (let i = 0; i < 2; i++) assert.equal((await post('/api/activity', events)).status, 200);
  const data = await report();
  assert.deepEqual(data.totals, {
    visitors: 2,
    newVisitors: 1,
    qrOpens: 0,
    plans: 1,
    starts: 1,
    finishes: 1,
  });
  assert.deepEqual(
    data.series.map((d) => d.active),
    [0, 0, 0, 0, 1, 0, 2],
  );
  assert.equal((await report(1)).totals.visitors, 2);
  assert.equal((await report(1)).totals.newVisitors, 0);
  assert.equal((await report(30)).series.length, 30);
});
test('QR opens count repeat navigations but neither duplicate receipts nor extra visitors', async (t) => {
  const { post, report } = fixture(t);
  const events = [event('first_visit'), event('qr_open'), event('qr_open'), event('qr_open', today - 1)];
  for (let i = 0; i < 2; i++) assert.equal((await post('/api/activity', events)).status, 200);
  const data = await report();
  assert.equal(data.totals.qrOpens, 3);
  assert.equal(data.totals.visitors, 1);
  assert.equal(data.totals.newVisitors, 1);
  assert.deepEqual(
    data.series.map((d) => d.qrOpens),
    [0, 0, 0, 0, 0, 1, 2],
  );
  assert.equal((await report(1)).totals.qrOpens, 2);
  assert.deepEqual(data.retention, { from: today - 14, to: today - 8, eligible: 0, returned: 0 });
});
test('retention pairs matching completed UTC days and excludes legacy and immature cohorts', async (t) => {
  const { env, post, report } = fixture(t);
  // Seed historical arrivals outside the seven-day upload window.
  const seed = (kind, ago, prior = 0) =>
    env.DB.prepare('INSERT INTO activity(receipt, day, event, prior_day) VALUES(?,?,?,?)')
      .bind(uuid(), today - ago, kind, prior)
      .run();
  for (const ago of [15, 14, 13, 8, 8]) seed('first_visit', ago);
  seed('day7_visit', 8, today - 15);
  seed('visit', 8); // Prior release never measured day 7.
  const events = [
    event('day7_visit', today - 7, today - 14),
    event('first_visit', today - 7),
    event('visit', today - 2, today - 8),
    event('day7_visit', today - 1, today - 2),
    event('day7_visit', today, today - 7),
  ];
  for (let i = 0; i < 2; i++) assert.equal((await post('/api/activity', events)).status, 200);
  const data = await report();
  assert.deepEqual(data.retention, { from: today - 14, to: today - 8, eligible: 4, returned: 2 });
  assert.deepEqual((await report(1)).retention, { from: today - 8, to: today - 8, eligible: 2, returned: 1 });
  assert.deepEqual((await report(30)).retention, {
    from: today - 37,
    to: today - 8,
    eligible: 5,
    returned: 3,
  });
  assert.equal(data.totals.visitors, 2);
  assert.equal(data.totals.newVisitors, 0);
  assert.deepEqual(
    data.series.map((d) => d.active),
    [0, 0, 0, 0, 1, 1, 1],
  );
});
test('only numeric dates, fresh receipts and known actions are accepted, with no free text', async (t) => {
  const { post, report } = fixture(t);
  for (const bad of [
    event('visit', today + 1),
    event('visit', today - 8),
    event('visit', today, today),
    event('start', today, 1),
    event('qr_open', today, today - 1),
    event('first_visit', today, today - 1),
    event('day7_visit'),
    event('day7_visit', today, today - 8),
    { ...event('qr_open'), referrer: 'https://example.test/secret' },
    event('invalid'),
    { ...event(), recipe: 'secret recipe' },
  ]) {
    assert.equal((await post('/api/activity', [event(), bad])).status, 400);
  }
  assert.equal((await report()).totals.visitors, 0);
});
test('paging uses a stable cursor when newer feedback arrives and timestamps tie', async (t) => {
  const { env, report } = fixture(t);
  const received = today * 86400000 + 10;
  const insert = (message, time) =>
    env.DB.prepare('INSERT INTO feedback(receipt,received,category,rating,message) VALUES (?,?,?,?,?)')
      .bind(uuid(), time, 'idea', null, message)
      .run();
  for (let i = 0; i < 22; i++) insert(String(i), received);
  const a = await report(1);
  assert.ok(a.nextCursor);
  insert('new', received + 1);
  const b = await report(1, a.nextCursor);
  assert.equal(a.items.length, 20);
  assert.equal(b.items.length, 2);
  assert.equal(b.nextCursor, null);
  assert.equal(
    b.items.some((item) => item.message === 'new'),
    false,
  );
  assert.equal(new Set([...a.items, ...b.items].map((i) => i.message)).size, 22);
  assert.equal((await report(1)).items[0].message, 'new');
});
