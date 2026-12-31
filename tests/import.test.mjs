import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRecipe } from '../worker/recipe.mjs';
import worker from '../worker/index.mjs';
import P from '../public/planner.js';

const entry = {
  '@type': ['Article', 'https://schema.org/Recipe'],
  name: 'Chickpeas &amp; lemon',
  recipeYield: ['2 bowls'],
  recipeIngredient: ['1 tin of chickpeas', '&#189; lemon'],
  prepTime: 'PT10M',
  cookTime: 'PT20M',
  totalTime: 'PT30M',
  recipeInstructions: [
    {
      '@type': 'HowToSection',
      itemListElement: [
        { '@type': 'HowToStep', name: 'Mix', text: '<b>Toss</b> with lemon juice.' },
        { '@type': 'HowToStep', text: 'Roast for 20 minutes.' },
      ],
    },
  ],
};
const page = (obj) =>
  '<script>ignored</script><script type="application/ld+json">{bad}</script>' +
  "<script data-key='recipe' type='application/ld+json; charset=UTF-8'>" +
  JSON.stringify(obj) +
  '</script>';
const invoke = (url, getPage, headers = {}, clientAddress = crypto.randomUUID()) =>
  worker.fetch(
    new Request('https://my.site/api/recipes/import', {
      method: 'POST',
      headers: { origin: 'https://my.site', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ url }),
    }),
    { getPage, clientAddress },
  );
const recipeResponse = () =>
  new Response(page({ '@graph': [{ '@type': 'Article' }, entry] }), {
    headers: { 'Content-Type': 'text/html; charset=UTF-8' },
  });
const source = 'https://food.example/dinner';
test('bursts of public imports are limited per visitor in the current worker', async () => {
  const request = (ip) => invoke(source, recipeResponse, {}, ip);
  for (let n = 0; n < 12; n++) assert.equal((await request('192.0.2.1')).status, 200);
  assert.equal((await request('192.0.2.1')).status, 429);
  assert.equal((await request('192.0.2.2')).status, 200);
});
test('import requires same-origin JSON and an explicitly supplied network client', async () => {
  let fetched = false;
  const read = () => {
    fetched = true;
    return recipeResponse();
  };
  for (const headers of [
    { origin: 'https://another.example' },
    { 'sec-fetch-site': 'same-site' },
    { 'content-type': 'text/plain' },
  ])
    assert.equal((await invoke(source, read, headers)).status, 403);
  const absent = new Request('https://my.site/api/recipes/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: source }),
  });
  assert.equal((await worker.fetch(absent, { getPage: read })).status, 403);
  assert.equal(fetched, false);
  assert.equal((await invoke(source, undefined)).status, 503);
});
test('without a trusted address the importer still applies a shared limit', async () => {
  const send = () => invoke(source, recipeResponse, {}, null);
  for (let n = 0; n < 12; n++) assert.equal((await send()).status, 200);
  assert.equal((await send()).status, 429);
});

test('parses nested recipes and sections, types, arrays, durations and entities', () => {
  const d = extractRecipe(page({ '@graph': [{ '@type': 'Page' }, entry] }));
  assert.equal(d.name, 'Chickpeas & lemon');
  assert.equal(d.ingredients, '1 tin of chickpeas\n½ lemon');
  assert.equal(d.servings, '2 bowls');
  assert.equal(d.steps[0].info, 'Toss with lemon juice.');
  assert.deepEqual(
    d.steps.map((s) => [s.kind, s.mins]),
    [
      ['prep', 10],
      ['oven', 20],
    ],
  );
  assert.equal(extractRecipe(JSON.stringify([entry])).total, 30);
});
test('instructions as strings, fractional hours, mixed clocks and missing minutes', () => {
  const d = extractRecipe(
    page({
      ...entry,
      recipeInstructions: 'Chop vegetables.\nSimmer for 25 minutes.\nLeave to cool.',
      prepTime: 'PT10M',
      cookTime: 'PT25M',
      totalTime: 'PT1H10M',
    }),
  );
  assert.deepEqual(
    d.steps.map((s) => s.mins),
    [10, 25, 35],
  );
  const untimed = extractRecipe(
    page({ '@type': 'Recipe', name: 'Test', recipeInstructions: ['Mix.', 'Serve.'] }),
  );
  assert.deepEqual(
    untimed.steps.map((s) => s.mins),
    [0, 0],
  );
  const long = extractRecipe(page({ ...entry, recipeInstructions: ['Bake.'], totalTime: 'PT1.5H' }));
  assert.equal(long.steps[0].mins, 90);
  assert.equal(extractRecipe('<p>Not a recipe</p>'), null);
});
test('keeps explicit rest time separate and does not treat per-side times as batch durations', () => {
  const d = extractRecipe(
    page({
      ...entry,
      recipeInstructions: ['Whisk.', 'Rest for 30 minutes if desired.', 'Cook for 1 minute per side.'],
    }),
  );
  assert.deepEqual(
    d.steps.map((s) => s.mins),
    [10, 30, 20],
  );
  assert.equal(d.total, 30);
  assert.equal(P.duration(d), 60);
});
test('redirects are validated, fragments removed and the final link is preserved throughout planning', async () => {
  const urls = [];
  const res = await invoke(source + '#recipe', async (url, options) => {
    urls.push(url);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    return urls.length === 1
      ? new Response(null, { status: 302, headers: { location: '/top' } })
      : recipeResponse();
  });
  const d = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(urls, [source, 'https://food.example/top']);
  const portion = P.portion(d),
    meal = P.meal([portion], 1140);
  assert.equal(portion.sourceUrl, urls[1]);
  assert.equal(portion.servings, '2 bowls');
  const plan = P.schedule(meal, 900);
  assert.equal(plan.finish, 1140);
  assert.ok(plan.steps.find((s) => s.id === 'heat').byRecipe);
  assert.doesNotMatch(plan.steps.find((s) => s.id === 'heat').info, /200/);
});
test('non-public links, unintended protocols, credentials and redirects never reach the destination', async () => {
  let calls = 0;
  const get = async () => {
    calls++;
    return new Response(null, { status: 301, headers: { location: 'https://localhost/' } });
  };
  for (const url of [
    'file:///recipes',
    'https://127.0.0.1/',
    'https://[::1]/',
    'http://foo.com',
    'https://local.home/',
    'https://u:p@public.example/',
    'https://my.site/',
    'https://foo.com:8443/',
    'not a link',
  ]) {
    assert.equal((await invoke(url, get)).status, 400);
  }
  assert.equal(calls, 0);
  assert.equal((await invoke(source, get)).status, 400);
  assert.equal(calls, 1);
});
test('no forwarding of foreign requests, HTML, blocked pages, raw errors or oversized downloads', async () => {
  assert.equal((await invoke(source, recipeResponse, { 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const [getPage, status] of [
    [() => new Response('do not forward', { status: 403 }), 422],
    [() => new Response('do not forward', { headers: { 'content-type': 'text/html' } }), 422],
    [() => new Response('do not forward', { headers: { 'content-type': 'image/png' } }), 422],
    [() => new Response('x'.repeat(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'text/html' } }), 413],
    [
      () => {
        throw new Error('do not forward');
      },
      502,
    ],
  ]) {
    const res = await invoke(source, getPage);
    assert.equal(res.status, status);
    assert.doesNotMatch(JSON.stringify(await res.json()), /do not forward/);
  }
});
