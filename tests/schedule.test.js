const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/planner.js'),
  R = require('../public/dishes.js');
const menu = (list = [0, 1, 2], at = 1140, opts) =>
  P.meal(
    list.map((i) => P.portion(R[i])),
    at,
    'Test',
    opts,
  );
const wait = (m, di, si = 0, t = 1070) => P.schedule(m, t).steps.find((s) => s.di === di && s.si === si);
test('parses the exact dinner request, 24-hour times and a custom dish', () => {
  const x = P.interpret('I want to serve chicken, roast potatoes and vegetables at 7 PM.', R);
  assert.equal(x.time, '19:00');
  assert.deepEqual(
    x.entries.map((e) => e.recipe.id),
    ['chicken', 'potatoes', 'vegetables'],
  );
  assert.equal(P.interpret('salmon with rice at 18:15', R).time, '18:15');
  assert.equal(P.interpret('Tacos and rice at 8:15 p.m.', R).entries[0].recipe, undefined);
  assert.ok(P.interpret('pasta at 25:00', R).error);
  assert.equal(P.parseClock('12 am'), '00:00');
  assert.equal(P.parseClock('12 pm'), '12:00');
});
test('all three dishes finish at seven with a single oven warm-up', () => {
  const s = P.schedule(menu(), 870);
  assert.equal(s.start, 1070);
  assert.equal(s.finish, 1140);
  assert.equal(s.steps.filter((i) => i.kind === 'heat').length, 1);
  for (let i = 0; i < 3; i++) assert.equal(s.steps.filter((t) => t.di === i).at(-1).end, 1140);
  assert.deepEqual(
    s.steps.filter((s) => s.di >= 0 && !s.si).map((s) => s.start),
    [1070, 1090, 1125],
  );
});
test('a late roast shifts pending sides while preserving completed and running work', () => {
  const m = menu();
  P.begin(m, true, 1070);
  const prep = wait(m, 0),
    roast = wait(m, 0, 1);
  assert.equal(P.start(m, roast.id, 1072), false);
  P.finish(m, 'heat', 1085);
  P.finish(m, prep.id, 1085);
  P.start(m, roast.id, 1085);
  P.extend(m, roast.id, 10, 1090);
  const s = P.schedule(m, 1090);
  assert.equal(s.finish, 1150);
  assert.equal(s.slip, 10);
  assert.equal(wait(m, 2, 0, 1090).start, 1135);
  assert.equal(wait(m, 0, 1, 1090).start, 1085);
  assert.equal(wait(m, 0, 0, 1090).end, 1085);
});
test('a step started early can absorb a delay', () => {
  const m = menu([2]);
  P.begin(m, false, 1110);
  P.start(m, m.dishes[0].steps[0].id, 1110);
  P.extend(m, m.dishes[0].steps[0].id, 5, 1113);
  assert.equal(P.schedule(m, 1113).slip, 0);
});
test('overdue steps stay open and a new timer starts from now', () => {
  const m = menu();
  P.begin(m, true, 100);
  assert.equal(P.schedule(m, 120).slip, 5);
  P.extend(m, 'heat', 5, 120);
  assert.equal(m.progress.heat.until, 125);
  assert.equal(P.schedule(m, 120).slip, 10);
});
test('limited kitchen capacity, order and midnight', () => {
  for (let z = 0; z < 80; z++) {
    const m = menu(
      Array.from({ length: 1 + (z % 8) }, (_, i) => (i * 7 + z) % R.length),
      22,
      { oven: 1 + (z % 2), stove: 1 + (z % 3) },
    );
    const p = P.schedule(m, 0);
    assert.equal(p.finish, 22);
    P.begin(m, true, 100);
    const a = P.schedule(m, 100);
    for (const s of a.steps) {
      assert.ok(s.start >= 100);
      const other = a.steps.filter((q) => q.kind === s.kind && q.start <= s.start && q.end > s.start);
      assert.ok(
        other.length <= ({ prep: 1, oven: m.settings.oven, stove: m.settings.stove }[s.kind] || Infinity),
      );
      if (s.si > 0) assert.ok(a.steps.find((q) => q.di === s.di && q.si === s.si - 1).end <= s.start);
      if (s.kind === 'oven') assert.ok(a.steps.find((q) => q.id === 'heat').end <= s.start);
    }
  }
});
test('an early finish puts rest immediately after the cooking step', () => {
  const m = menu([0, 5]);
  P.begin(m, true, 1070);
  P.finish(m, 'heat', 1085);
  P.finish(m, m.dishes[0].steps[0].id, 1085);
  P.start(m, m.dishes[0].steps[1].id, 1085);
  P.finish(m, m.dishes[0].steps[1].id, 1120);
  assert.equal(wait(m, 0, 2, 1120).start, 1120);
});
test('when everything is done, the schedule is stable after a reload', () => {
  const m = menu([2]);
  P.begin(m, true, 100);
  P.finish(m, m.dishes[0].steps[0].id, 108);
  P.start(m, m.dishes[0].steps[1].id, 108);
  P.finish(m, m.dishes[0].steps[1].id, 115);
  const s = P.schedule(JSON.parse(JSON.stringify(m)), 1200);
  assert.equal(s.complete, true);
  assert.equal(s.finish, 115);
});

test('one rack moves a tight potato roast one minute later without an idle gap', () => {
  const m = menu([0, 1], 84, { oven: 1 });
  m.live = true;
  const [chicken, potatoes] = m.dishes;
  m.progress.heat = { start: -15, until: 0, done: 0 };
  m.progress[chicken.steps[0].id] = { start: -15, until: 0, done: 0 };
  m.progress[chicken.steps[1].id] = { start: 0, until: 45 };
  m.progress[potatoes.steps[0].id] = { start: 30, until: 40, done: 40 };
  const snapshot = JSON.stringify(m);
  const plan = P.schedule(m, 40);
  assert.equal(plan.finish, 85);
  assert.equal(plan.slip, 1);
  assert.deepEqual(
    plan.steps.filter((q) => q.kind === 'oven').map((q) => [q.recipeId, q.start, q.end]),
    [
      ['chicken', 0, 45],
      ['potatoes', 45, 85],
    ],
  );
  assert.equal(plan.steps.find((q) => q.kind === 'rest').start, 45);
  assert.equal(JSON.stringify(m), snapshot);
  // Extra slack must keep the original serving time, even with one rack.
  m.target = 100;
  assert.equal(wait(m, 1, 1, 40).start, 60);
  assert.equal(P.schedule(m, 40).slip, 0);
});

test('a short oven step and long rest survive a reload during a long roast', () => {
  const dish = (name, mins, rest) =>
    P.portion({
      name,
      steps: [{ kind: 'oven', mins }, ...(rest ? [{ kind: 'rest', mins: rest }] : [])],
    });
  const m = P.meal([dish('Roast', 120), dish('Side', 5, 95)], 125, 'Dinner', { oven: 1 });
  m.live = true;
  m.progress.heat = { start: -15, until: 0, done: 0 };
  m.progress[m.dishes[0].steps[0].id] = { start: 0, until: 120 };
  for (const t of [0, 1, 100, 119]) {
    const plan = P.schedule(JSON.parse(JSON.stringify(m)), t);
    assert.equal(plan.finish, 220);
    assert.deepEqual(
      plan.steps.filter((q) => q.di === 1).map((q) => [q.start, q.end]),
      [
        [120, 125],
        [125, 220],
      ],
    );
  }
  // A second rack should remove the wait without moving the roast.
  m.settings.oven = 2;
  assert.equal(wait(m, 1, 0, 0).start, 25);
  assert.equal(P.schedule(m, 0).slip, 0);
});

test('a short roast can rest while a long roast uses the same rack', () => {
  const dish = (oven, rest) =>
    P.portion({
      name: 'Roast',
      steps: [
        { kind: 'oven', mins: oven },
        { kind: 'rest', mins: rest },
      ],
    });
  const m = P.meal([dish(100, 1), dish(5, 50)], 100, 'Dinner', { oven: 1 });
  m.live = true;
  m.progress.heat = { start: -15, until: 0, done: 0 };
  const plan = P.schedule(m, 0);
  assert.equal(plan.finish, 106);
  assert.equal(wait(m, 1, 0, 0).start, 0);
  assert.equal(wait(m, 1, 1, 0).start, 5);
  assert.equal(wait(m, 0, 0, 0).start, 5);
});

test('live preheat is scheduled once, never before now, including after a delay', () => {
  const m = menu([1], 100);
  m.live = true;
  const plan = P.schedule(m, 100);
  assert.equal(plan.finish, 155);
  assert.equal(plan.steps.filter((q) => q.id === 'heat').length, 1);
  assert.equal(plan.steps.find((q) => q.id === 'heat').start, 100);
  assert.equal(P.start(m, 'heat', 100), true);
  P.extend(m, 'heat', 10, 104);
  const delayed = P.schedule(m, 104);
  assert.equal(delayed.finish, 165);
  assert.equal(delayed.steps.find((q) => q.kind === 'oven').start, 125);
});

test('following a shared prep and oven schedule on time keeps all pending slots', () => {
  const dish = (...steps) =>
    P.portion({ name: 'Dish', steps: steps.map(([kind, mins]) => ({ kind, mins })) });
  const m = P.meal(
    [dish(['prep', 3]), dish(['stove', 4], ['oven', 1], ['prep', 2]), dish(['oven', 4], ['prep', 6])],
    100,
    'Dinner',
    { oven: 1, stove: 1 },
  );
  const slots = (t) => P.schedule(m, t).steps.map((q) => [q.id, q.start, q.end]);
  const before = slots(74);
  P.begin(m, true, 74);
  assert.equal(P.start(m, m.dishes[1].steps[0].id, 85), true);
  assert.deepEqual(slots(89), before);
  P.finish(m, 'heat', 89);
  P.finish(m, m.dishes[1].steps[0].id, 89);
  assert.deepEqual(slots(89), before);
});

test('automatic serving times skip a nonexistent clock time without shifting its hour', (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous == null) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = 'Europe/Amsterdam';
  const before = P.at('2026-03-28', '20:00');
  const during = P.at('2026-03-29', '01:00');
  const next = P.at('2026-03-30', '02:30');
  assert.equal(P.at('2026-03-29', '02:30'), null);
  assert.equal(P.targetFor('02:30', during), next);
  assert.equal(P.targetFor('02:30', before), next);
  assert.equal(P.targetFor('02:30', before, true), next);
  assert.equal(P.targetFor('25:00', before), null);
});

test('mixed live kitchens respect station limits, step order and pending release times', () => {
  let seed = 169;
  const pick = (n) => (seed = (seed * 16807) % 2147483647) % n;
  const kinds = ['prep', 'oven', 'stove', 'rest'];
  for (let i = 0; i < 80; i++) {
    const dishes = Array.from({ length: 1 + pick(5) }, (_, index) =>
      P.portion({
        name: 'Dish ' + index,
        steps: Array.from({ length: 1 + pick(5) }, () => ({
          kind: kinds[pick(kinds.length)],
          mins: 1 + pick(60),
        })),
      }),
    );
    const m = P.meal(dishes, 100 + pick(240), 'Dinner', { oven: 1 + pick(3), stove: 1 + pick(3) });
    const capacity = { prep: 1, ...m.settings };
    let t = 100;
    P.begin(m, Boolean(pick(2)), t);
    for (let change = 0; change < 12; change++) {
      const plan = P.schedule(m, t);
      if (plan.complete) break;
      const heat = plan.steps.find((s) => s.id === 'heat');
      for (const q of plan.steps) {
        const busy = plan.steps.filter((s) => s.kind === q.kind && s.start <= q.start && q.start < s.end);
        assert.ok(busy.length <= (capacity[q.kind] ?? Infinity));
        if (q.kind === 'oven') assert.ok(heat.end <= q.start);
        if (q.si) assert.ok(plan.steps.find((s) => s.di === q.di && s.si === q.si - 1).end <= q.start);
        if (q.status === 'waiting') {
          assert.ok(q.start >= Math.floor(t));
          assert.equal(q.end - q.start, q.mins);
        } else {
          assert.equal(q.start, Math.floor(m.progress[q.id].start));
          assert.equal(q.until, m.progress[q.id].until);
        }
      }
      const active = plan.steps.filter((q) => q.status === 'running');
      const ready = plan.steps.filter((q) => !P.canStart(m, q, plan));
      if (active.length && (!ready.length || pick(2))) {
        const q = active[pick(active.length)];
        if (pick(3)) P.finish(m, q.id, t);
        else P.extend(m, q.id, 1 + pick(30), t);
      } else {
        assert.ok(ready.length);
        assert.equal(P.start(m, ready[pick(ready.length)].id, t), true);
      }
      t += pick(40);
    }
  }
});
