const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseDelay, mealText, listen } = require('../public/voice.js');
const P = require('../public/planner.js'),
  recipes = require('../public/dishes.js');
const chicken = { id: 'a', dish: 'Lemon herb chicken' };
const active = [chicken, { id: 'b', dish: 'Roast potatoes' }];
test('a dictated menu can omit the first comma without guessing an unknown dish', () => {
  const text = mealText('I want to serve chicken roast potatoes and vegetables at 7 PM.', P, recipes);
  const x = P.interpret(text, recipes);
  assert.deepEqual(
    x.entries.map((d) => d.recipe?.id),
    ['chicken', 'potatoes', 'vegetables'],
  );
  assert.equal(x.time, '19:00');
  const custom = 'Chicken salad and rice';
  assert.equal(mealText(custom, P, [...recipes, { name: 'Chicken salad' }]), custom);
  assert.equal(mealText('Shrimp tacos and vegetables', P, recipes), 'Shrimp tacos and vegetables');
});
test('spoken times and common phrases identify the right running dish', () => {
  for (const [text, id, minutes] of [
    ['Give the chicken another five minutes.', 'a', 5],
    ['Add 7 minutes to the potatoes', 'b', 7],
    ['Please extend the lemon herb chicken by twenty-five minutes', 'a', 25],
    ['add one minute for the roast potatoes timer please', 'b', 1],
  ])
    assert.deepEqual(parseDelay(text, active), { id, minutes });
  assert.deepEqual(parseDelay('Add 5 minutes', [chicken]), { id: 'a', minutes: 5 });
});
test('unrelated, ambiguous, negative and out-of-range commands leave timers alone', () => {
  for (const s of [
    'Add five minutes',
    'add 5 minutes to the salmon',
    'give chicken 0 minutes',
    'give chicken 181 minutes',
    'add -two minutes to the chicken',
    'give chicken 1.5 minutes',
    'add -2 minutes',
    'remove five minutes',
    'finish chicken',
    'do not add five minutes to chicken',
    'give the chicken five minutes and the potatoes six minutes',
  ])
    assert.equal(parseDelay(s, active), null, s);
  assert.equal(parseDelay('add five minutes to chicken', []), null);
  assert.equal(parseDelay('add five minutes to chicken', [chicken, { id: 'c', dish: 'Chicken stew' }]), null);
  assert.equal(parseDelay('add five minutes to the oven', [chicken]), null);
});
test('voice extensions recognize built-in and custom aliases and whole minutes up to 180', () => {
  for (const [command, id, minutes] of [
    ['Add 5 minutes to the roast chicken', 'a', 5],
    ['Give roast chicken thighs another sixty-one minutes', 'a', 61],
    ['Extend the crispy potatoes by one hundred and twenty-five minutes', 'b', 125],
    ['Give the chicken 180 minutes', 'a', 180],
    ['Add one hundred eighty minutes to roast potato', 'b', 180],
  ])
    assert.deepEqual(parseDelay(command, active), { id, minutes });
  const catalog = [{ id: 'fish', name: 'Fish stew', aliases: ['bouillabaisse'] }];
  const targets = [{ id: 'f', dish: 'Dinner stew', recipeId: 'fish' }];
  assert.deepEqual(parseDelay('add ten minutes to the bouillabaisse', targets, catalog), {
    id: 'f',
    minutes: 10,
  });
  assert.equal(
    parseDelay('add ten minutes to roast chicken', [...active, { id: 'extra', dish: 'Roast chicken' }]),
    null,
  );
});
test('dictated lists accept several missing commas and preserve multiword dishes and times', () => {
  for (const [menu, ids] of [
    ['chicken roast potatoes vegetables', ['chicken', 'potatoes', 'vegetables']],
    [
      'lemon and herb chicken roast potatoes with rosemary and vegetables',
      ['chicken', 'potatoes', 'vegetables'],
    ],
    ['pasta with tomato sauce, salmon steamed rice and salad', ['pasta', 'salmon', 'rice', 'salad']],
  ]) {
    const text = mealText('At 7 PM, ' + menu, P, recipes);
    const parsed = P.interpret(text, recipes);
    assert.equal(parsed.time, '19:00');
    assert.deepEqual(
      parsed.entries.map((e) => e.recipe?.id),
      ids,
    );
  }
  for (const phrase of ['Chicken salad', 'Chicken mystery rice', 'Shrimp tacos and vegetables'])
    assert.equal(mealText(phrase, P, recipes), phrase);
});
test('a spoken five-minute delay moves the meal, preserving other running timers', () => {
  const meal = P.meal(recipes.slice(0, 3).map(P.portion), 1140);
  P.begin(meal, true, 1070);
  const steps = P.schedule(meal, 1070).steps.filter((q) => q.status === 'running');
  const { id, minutes } = parseDelay('Give the chicken another five minutes', steps);
  const oven = meal.progress.heat.until;
  assert.equal(P.extend(meal, id, minutes, 1070), true);
  assert.equal(P.schedule(meal, 1070).finish, 1145);
  assert.equal(meal.progress.heat.until, oven);
});
test('stopping voice discards interim and late speech events', () => {
  let input,
    closed = 0;
  const spoken = [];
  globalThis.SpeechRecognition = class {
    start() {
      input = this;
    }
    abort() {
      this.onend();
    }
  };
  try {
    const stop = listen(
      true,
      (text) => spoken.push(text),
      () => closed++,
    );
    const hear = (isFinal) =>
      input.onresult({ resultIndex: 0, results: [{ isFinal, 0: { transcript: 'add five minutes' } }] });
    hear(false);
    hear(true);
    stop();
    hear(true);
    assert.deepEqual(spoken, ['add five minutes']);
    assert.equal(closed, 1);
  } finally {
    delete globalThis.SpeechRecognition;
  }
});
