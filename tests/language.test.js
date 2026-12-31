const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/planner.js');
const recipes = require('../public/dishes.js');

const ids = (result) => result.entries.map((e) => e.recipe?.id ?? e.label);

test('every built-in name and alias resolves to its dish, alone and inside a list', () => {
  for (const recipe of recipes) {
    for (const alias of [recipe.name, ...recipe.aliases]) {
      assert.deepEqual(ids(P.interpret(alias, recipes)), [recipe.id], alias);
      const combo = P.interpret('Tacos and ' + alias.toUpperCase() + ' with dumplings at 7 PM', recipes);
      assert.deepEqual(ids(combo), ['Tacos', recipe.id, 'dumplings'], alias);
      assert.equal(combo.time, '19:00');
    }
  }
});

test('longest phrases protect conjunctions, custom names and recipe aliases', () => {
  const menu = 'Lemon and herb chicken and roast potatoes with rosemary, pasta with tomato sauce and salad';
  assert.deepEqual(ids(P.interpret(menu, recipes)), ['chicken', 'potatoes', 'pasta', 'salad']);
  const custom = [
    { id: 'one', name: 'Pasta with tomato sauce' },
    { id: 'two', name: 'Pasta with tomato sauce and salad' },
    ...recipes,
  ];
  assert.deepEqual(ids(P.interpret(menu, custom)), ['chicken', 'potatoes', 'two']);
  assert.deepEqual(ids(P.interpret('Pasta with tomato sauce and steak', custom)), ['one', 'steak']);
  assert.deepEqual(ids(P.interpret('Lemon & herb chicken\nPasta with tomato sauce', recipes)), [
    'chicken',
    'pasta',
  ]);
  assert.deepEqual(ids(P.interpret('Chicken, roast chicken and rice', recipes)), ['chicken', 'rice']);
});

test('explicit times work at either end without changing a dish name or tomorrow', () => {
  for (const [text, time] of [
    ['at 7 PM chicken and potatoes', '19:00'],
    ['AT 7 P.M., serve chicken and potatoes', '19:00'],
    ['By 18:25, please cook chicken and potatoes', '18:25'],
    ['7 o’clock pm chicken and potatoes', '19:00'],
    ['Chicken and potatoes by noon', '12:00'],
    ['Chicken and potatoes at midnight', '00:00'],
    ['Chicken and potatoes for 4 PM', '16:00'],
    ['Chicken and potatoes around 09:00', '09:00'],
  ]) {
    const result = P.interpret('tomorrow ' + text, recipes);
    assert.deepEqual(ids(result), ['chicken', 'potatoes'], text);
    assert.equal(result.time, time, text);
    assert.equal(result.tomorrow, true, text);
  }
  assert.deepEqual(ids(P.interpret('4 eggs and rice at 6 PM', recipes)), ['4 eggs', 'rice']);
});

test('serving counts are separate from time, ambiguous and malformed hours need clarification', () => {
  const result = P.interpret('Roast chicken for 4', recipes);
  assert.deepEqual(ids(result), ['chicken']);
  assert.equal(result.servings, 4);
  assert.equal(result.time, null);
  for (const text of [
    'Chicken for 4 at 7 PM',
    'Chicken at 7 PM for 4 people',
    'AT 7 PM chicken for 4 guests',
    'For 4 people, chicken at 7 PM',
  ]) {
    const parsed = P.interpret(text, recipes);
    assert.deepEqual(ids(parsed), ['chicken']);
    assert.equal(parsed.servings, 4);
    assert.equal(parsed.time, '19:00');
  }
  for (const text of ['Chicken at 7', 'AT 7 CHICKEN', 'Salmon at 7 o’clock', 'Rice around 12']) {
    assert.match(P.interpret(text, recipes).error, /AM.+PM/);
  }
  for (const text of ['Chicken At 25:00', 'AT 7:70 chicken', 'Chicken BY 14 PM', 'Chicken at 8:9'])
    assert.ok(P.interpret(text, recipes).error);
});
