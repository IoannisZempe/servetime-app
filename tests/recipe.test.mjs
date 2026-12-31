import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRecipe } from '../worker/recipe.mjs';
import P from '../public/planner.js';

const read = (recipeInstructions, fields = {}) =>
  extractRecipe(
    JSON.stringify({
      '@type': 'Recipe',
      name: 'Dinner',
      recipeInstructions,
      ...fields,
    }),
  );

test('step clocks recognize compound durations and decimal hours without replacing explicit timers', () => {
  for (const duration of [
    '1 hour 30 minutes',
    '1 hour and 30 min',
    '1 hr, 30 mins',
    '1.5 hours',
    '1 hr, and 30 min',
  ]) {
    const recipe = read(['Roast the pork for ' + duration + '.'], { totalTime: 'PT2H' });
    assert.equal(recipe.steps[0].mins, 90, duration);
    assert.equal(recipe.total, 120);
  }
  const recipe = read(['Mix.', 'Bake for 1 hour 15 minutes.', 'Rest for 10 minutes.'], {
    totalTime: 'PT1H40M',
  });
  assert.deepEqual(
    recipe.steps.map((s) => s.mins),
    [15, 75, 10],
  );
  assert.equal(read([{ text: 'Bake for 90 min.', performTime: 'PT45M' }]).steps[0].mins, 45);
});

test('the importer avoids combining unrelated clocks or multiplying per-item durations', () => {
  for (const text of [
    'Roast for 1 hour. Rest for 30 minutes.',
    'Boil for 10 minutes and simmer for 5 minutes.',
    'Sear each side for 2 minutes.',
    'Bake for 1.5 hours per batch.',
    'Chill for 12 hours 1 minute.',
  ])
    assert.equal(read([text]).steps[0].mins, 0, text);
});

test('Latin-1 names and fractions decode before headings and method detection', () => {
  const recipe = read(['Saut&eacute; the onions for 3 minutes.', 'Sauté the peppers for 2 minutes.'], {
    name: 'Cr&egrave;me &amp; jalape&ntilde;o &Eacute;clair',
    recipeIngredient: ['&frac13; cup cr&egrave;me fra&icirc;che', '&frac23; cup a&ccedil;a&iacute;'],
  });
  assert.equal(recipe.name, 'Crème & jalapeño Éclair');
  assert.equal(recipe.ingredients, '⅓ cup crème fraîche\n⅔ cup açaí');
  assert.deepEqual(
    recipe.steps.map(({ label, kind, mins }) => [label, kind, mins]),
    [
      ['Sauté the onions', 'stove', 3],
      ['Sauté the peppers', 'stove', 2],
    ],
  );
});

test('a separate preheat becomes temperature guidance, with only one warm-up on the timeline', () => {
  const recipe = read([
    'Preheat the oven to 200&deg;C, fan 180&deg;C.',
    'Chop for 5 minutes.',
    'Roast for 45 minutes.',
  ]);
  assert.deepEqual(
    recipe.steps.map((s) => s.kind),
    ['prep', 'oven'],
  );
  assert.match(recipe.steps[1].info, /200°C/);
  assert.equal(recipe.steps[1].mins, 45);
  const meal = P.meal([P.portion({ ...recipe, sourceUrl: 'https://food.example/roast' })], 1140);
  const plan = P.schedule(meal);
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps.filter((s) => s.kind === 'heat').length, 1);
});

test('a combined preheat and cooking sentence keeps the oven setting and names the actual action', () => {
  for (const intro of ['Preheat the oven to 200°C. ', 'Pre-heat your oven to 200°C, then ']) {
    const step = read([{ name: 'Preheat the oven', text: intro + 'Roast the chicken for 45 minutes.' }])
      .steps[0];
    assert.equal(step.label, 'Roast the chicken');
    assert.equal(step.mins, 45);
    assert.equal(step.kind, 'oven');
    assert.match(step.info, /200°C/);
  }
});
