const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/planner.js');
const recipes = require('../public/dishes.js');
const S = require('../public/session.js');

const menu = (target = 1140) => P.meal(recipes.slice(0, 3).map(P.portion), target, 'Dinner');
const defaults = () => ({ meal: P.meal([], 1140), saved: [], custom: [], sound: true, unit: 'C' });
const session = () => ({
  meal: menu(),
  saved: [{ ...menu(), saveId: P.uid() }],
  custom: [{ ...P.portion(recipes[3]), name: 'My salmon' }],
  sound: false,
  unit: 'F',
});

test('a first visit and unreadable storage both get usable defaults, only corruption warns', () => {
  const initial = defaults();
  assert.deepEqual(S.restore(null, initial), { data: initial, recovered: false });
  for (const raw of ['', '{"meal":', 'null', '{}', '[]']) {
    assert.deepEqual(S.restore(raw, initial), { data: initial, recovered: true }, raw);
  }
});

test('every built-in dish round-trips as a live meal with its active timers', () => {
  for (const recipe of recipes) {
    const meal = P.meal([P.portion(recipe)], 1140);
    P.begin(meal, true, 1070);
    assert.ok(Object.keys(meal.progress).length, recipe.name);
    const db = { ...defaults(), meal };
    const restored = S.restore(JSON.stringify(db), defaults());
    assert.deepEqual(restored, { data: db, recovered: false }, recipe.name);
  }
});

test('a live chicken dinner restores completed steps, an extended timer and the same remaining plan', () => {
  const db = session();
  const prep = db.meal.dishes[0].steps[0].id;
  P.begin(db.meal, true, 1070);
  assert.equal(P.finish(db.meal, 'heat', 1085.25), true);
  assert.equal(P.extend(db.meal, prep, 5, 1085.5), true);
  const { data, recovered } = S.restore(JSON.stringify(db), defaults());
  assert.equal(recovered, false);
  assert.deepEqual(data, db);
  assert.equal(data.meal.progress[prep].until, 1090.5);
  assert.deepEqual(P.schedule(data.meal, 1087), P.schedule(db.meal, 1087));
  assert.equal(P.finish(data.meal, prep, 1090.5), true);
  assert.equal(P.start(data.meal, data.meal.dishes[0].steps[1].id, 1090.5), true);
});

test('recovery filters only broken saved meals and recipes and keeps the live session', () => {
  const db = session();
  P.begin(db.meal, true, 1070);
  db.custom[0].aliases = ['house special'];
  const damaged = {
    ...db,
    saved: [null, { ...menu(), saveId: 'constructor' }, ...db.saved, { ...defaults().meal, saveId: 'empty' }],
    custom: [
      null,
      { ...db.custom[0], steps: [] },
      { ...db.custom[0], aliases: {} },
      { ...db.custom[0], aliases: [42] },
      ...db.custom,
      { ...db.custom[0], id: '__proto__' },
    ],
  };
  const restored = S.restore(JSON.stringify(damaged), defaults());
  assert.deepEqual(restored, { data: db, recovered: true });
  const result = P.interpret('house special at 7pm', restored.data.custom);
  assert.equal(result.entries[0].recipe.id, db.custom[0].id);
});

test('a broken current meal falls back without losing valid saves, recipes or preferences', () => {
  const db = session();
  const initial = defaults();
  for (const [label, change] of Object.entries({
    'invalid title': (m) => (m.title = {}),
    'missing target': (m) => (m.target = null),
    'invalid start': (m) => (m.begun = 'now'),
    'invalid oven count': (m) => (m.settings.oven = 0),
    'invalid preheat time': (m) => (m.heatMinutes = 121),
    'empty live menu': (m) => Object.assign(m, { live: true, dishes: [] }),
    'duplicate step': (m) => (m.dishes[1].steps[0].id = m.dishes[0].steps[0].id),
    'reserved step': (m) => (m.dishes[0].steps[0].id = 'heat'),
    'invalid ingredients': (m) => (m.dishes[0].ingredients = []),
    'invalid guide': (m) => (m.dishes[0].steps[0].guide = {}),
    'invalid duration': (m) => (m.dishes[0].steps[0].mins = -1),
    'invalid station': (m) => (m.dishes[0].steps[0].kind = 'other'),
    'unknown timer': (m) => (m.progress.deleted = { start: 5, until: 20 }),
    'invalid timer': (m) => (m.progress.heat = { start: 5, until: '20' }),
    'array loses named timers': (m) => (m.progress = []),
  })) {
    const meal = menu();
    change(meal);
    const restored = S.restore(JSON.stringify({ ...db, meal }), initial);
    assert.deepEqual(restored, { data: { ...db, meal: initial.meal }, recovered: true }, label);
  }
});

test('menu identity survives new IDs, a different serving day or time, and live progress', () => {
  const original = menu();
  const copy = menu(1140 + 1440 + 30);
  assert.notEqual(copy.dishes[0].id, original.dishes[0].id);
  const key = S.signature(original);
  assert.equal(S.signature(copy), key);
  copy.heatMinutes = 15;
  P.begin(copy, true, 1070);
  assert.equal(S.signature(copy), key);
  for (const change of [
    (m) => (m.title = 'Lunch'),
    (m) => (m.heatMinutes = 20),
    (m) => m.settings.stove++,
    (m) => m.dishes.reverse(),
    (m) => (m.dishes[0].ingredients += '\n1 lime'),
    (m) => m.dishes[0].steps[0].mins++,
    (m) => (m.dishes[0].steps[0].info = 'Use lime instead.'),
  ]) {
    const edited = menu();
    change(edited);
    assert.notEqual(S.signature(edited), key, String(change));
  }
});

test('overdue timers alert once, and extending one rearms it without repeating other alerts', () => {
  const meal = menu();
  P.begin(meal, true, 1070);
  const prep = meal.dishes[0].steps[0].id;
  let prior = new Set();
  function checks(time) {
    const plan = P.schedule(meal, time);
    const { current, fresh } = S.alerts(plan, time, (q) => !P.canStart(meal, q, plan), prior);
    prior = current;
    return new Set(fresh.filter((a) => a.type === 'check').map((a) => a.step.id));
  }
  assert.deepEqual(checks(1084.99), new Set());
  assert.deepEqual(checks(1085), new Set(['heat', prep]));
  assert.deepEqual(checks(1085.25), new Set());
  assert.equal(P.extend(meal, prep, 5, 1085.25), true);
  assert.deepEqual(checks(1086), new Set());
  assert.deepEqual(prior, new Set(['check:heat']));
  assert.deepEqual(checks(1090.25), new Set([prep]));
  assert.equal(P.finish(meal, prep, 1090.5), true);
  assert.deepEqual(checks(1091), new Set());
  assert.equal(prior.has('check:' + prep), false);
});

test('start alerts wait for availability and follow rescheduling, status changes and removal', () => {
  const step = { id: 'roast', status: 'waiting', start: 90 };
  const plan = { steps: [step] };
  let prior = new Set();
  function tick(time, ready) {
    const { current, fresh } = S.alerts(plan, time, () => ready, prior);
    prior = current;
    return fresh.map((a) => a.type);
  }
  assert.deepEqual(tick(89, true), []);
  assert.deepEqual(tick(90, false), []);
  assert.deepEqual(tick(91, true), ['start']);
  assert.deepEqual(tick(92, true), []);
  step.start = 100;
  assert.deepEqual(tick(93, true), []);
  assert.deepEqual(tick(100, true), ['start']);
  Object.assign(step, { status: 'running', until: 120 });
  assert.deepEqual(tick(120, false), ['check']);
  plan.steps = [];
  assert.deepEqual(tick(121, true), []);
  assert.equal(prior.size, 0);
});

test('locale provides a fallback temperature unit while a stored preference wins', () => {
  for (const locale of ['en-US', 'es-US', 'en-BS']) assert.equal(S.defaultUnit(locale), 'F', locale);
  for (const locale of ['en-GB', 'el-GR', 'fr-FR', 'invalid_locale', undefined])
    assert.equal(S.defaultUnit(locale), 'C', locale);
  const initial = { ...defaults(), unit: 'F' };
  for (const unit of [undefined, 'unknown', 'C']) {
    const restored = S.restore(JSON.stringify({ ...session(), unit }), initial);
    assert.equal(restored.data.unit, unit === 'C' ? 'C' : 'F');
    assert.equal(restored.recovered, false);
  }
});

test('Fahrenheit preference reorders both displayed pairs while preserving standalone recipe text', () => {
  const text = 'Use 200°C (400°F) then 162.5°C (324.5°F). Keep 180°C and 350°F.';
  assert.equal(S.temperature(text, 'C'), text);
  const converted = S.temperature(text, 'F');
  assert.equal(converted, 'Use 400°F (200°C) then 324.5°F (162.5°C). Keep 180°C and 350°F.');
  assert.equal(S.temperature(converted, 'F'), converted);
  assert.equal(S.temperature(null, 'F'), '');
});
