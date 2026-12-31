const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const MenuText = require('../public/menu-text.js');
const planner = require('../public/planner.js');
const recipes = require('../public/dishes.js');

const parse = (text, library = recipes) => MenuText.parse(text, planner, library);

test('a photographed dinner menu becomes an editable planner prompt with a separate serving time', () => {
  const result = parse(
    'DINNER MENU\r\nServe at 7 PM\r\n1. Roast chicken\r\n• Roast potatoes\r\n✓ Vegetables',
  );
  assert.deepEqual(result, {
    dishes: ['Roast chicken', 'Roast potatoes', 'Vegetables'],
    time: '19:00',
    note: '',
  });
  const prompt = planner.interpret(result.dishes.join('\n'), recipes);
  assert.deepEqual(
    prompt.entries.map((entry) => entry.recipe.id),
    ['chicken', 'potatoes', 'vegetables'],
  );
});

test('browser global and CommonJS entry points both work without a DOM', () => {
  const browser = {};
  runInNewContext(readFileSync(require.resolve('../public/menu-text.js'), 'utf8'), browser);
  const result = browser.MenuText.parse('Chicken at 7 pm', planner, recipes);
  assert.deepEqual({ ...result, dishes: [...result.dishes] }, parse('Chicken at 7 pm'));
});

test('headings, numbered lists, checkboxes and clear prices are not dishes', () => {
  const result = parse(
    [
      'Sunday Dinner Menu:',
      'STARTERS',
      '☐ Garlic mushrooms ... £4.50',
      'Main course: Steak — € 12,00',
      'Side dishes:',
      '(1)Roast potatoes ..... 5.95',
      '2) Side salad 4 USD',
      'Brown bread - 2.50',
      'Dessert – Crème brûlée $7',
      'Drinks',
      '[x] Mint tea',
      '• •',
    ].join('\n'),
  );
  assert.deepEqual(result.dishes, [
    'Garlic mushrooms',
    'Steak',
    'Roast potatoes',
    'Side salad',
    'Brown bread',
    'Crème brûlée',
    'Mint tea',
  ]);
  assert.equal(result.time, null);
});

test('standalone dates and guest counts trigger review, not a calendar change', () => {
  for (const date of [
    'Saturday',
    'Friday, Jan 8th, 2027',
    'Date: 14 July 2027',
    '2027-12-01',
    '01/12/27',
    'Tomorrow',
  ]) {
    const result = parse('Menu\n' + date + '\nServes: 4\nChicken\nRice');
    assert.deepEqual(result.dishes, ['Chicken', 'Rice'], date);
    assert.equal(result.time, null);
    assert.match(result.note, /date/i);
    assert.match(result.note, /portions/i);
  }
  for (const line of [
    'Dinner for 4 at 7pm',
    'Dinner at 7 pm for 4',
    'Serve by 7 PM (4 guests)',
    'Guests: 4\nServe time: 7pm',
  ]) {
    const result = parse(line + '\nSalmon');
    assert.deepEqual(result.dishes, ['Salmon'], line);
    assert.equal(result.time, '19:00', line);
    assert.match(result.note, /portions/i);
  }
});

test('aliases stay intact while a list of known dishes splits at meaningful boundaries', () => {
  const custom = [
    { name: 'Mac and cheese', id: 'my-mac' },
    { name: 'Dinner for 2', id: 'for-two' },
    ...recipes,
  ];
  for (const recipe of custom) {
    for (const label of [recipe.name, ...(recipe.aliases || [])]) {
      assert.deepEqual(parse('• ' + label, custom).dishes, [label], label);
    }
  }
  const result = parse(
    'Lemon & herb chicken, pasta with tomato sauce and Mac and cheese\nRice • Salad',
    custom,
  );
  assert.deepEqual(result.dishes, [
    'Lemon & herb chicken',
    'pasta with tomato sauce',
    'Mac and cheese',
    'Rice',
    'Salad',
  ]);
});

test('ambiguous combinations, spelling, quantities and dish names survive for human review', () => {
  const lines = [
    'Mac and cheese',
    'Chicken with wild rice',
    'Chicken, leek and potato pie',
    'Chlcken',
    '4 eggs',
    '7-layer dip',
    '2 chicken breasts',
    'Dinner rolls',
    'Midnight noodles',
    'Sunday roast',
    'Sautéed courgettes',
    'Αρακάς',
  ];
  const result = parse(lines.join('\n'));
  assert.deepEqual(result.dishes, lines);
  assert.match(result.note, /check/i);
  assert.equal(result.time, null);
});

test('explicit clocks work at the start, end or on their own with common OCR punctuation', () => {
  for (const [source, expected] of [
    ['7 PM\nRice', '19:00'],
    ['Rice\nDinner @ 19：30', '19:30'],
    ['Rice\nServing time: 7 : 30 P. M.', '19:30'],
    ['Dinner 7.30 pm\nRice', '19:30'],
    ['19:30 - Rice', '19:30'],
    ['7 PM — Rice', '19:00'],
    ['7pm-Rice', '19:00'],
    ['Rice at 12 AM', '00:00'],
    ['Rice by noon', '12:00'],
    ['Rice\nServe at midnight', '00:00'],
    ['07:45\nRice', '07:45'],
    ['Dinner 7pm\nRice\n19:00', '19:00'],
    ['Start cooking 4 PM\nRice\nReady by 7 PM', '19:00'],
  ]) {
    const result = parse(source);
    assert.equal(result.time, expected, source);
    assert.deepEqual(result.dishes, ['Rice'], source);
  }
});

test('uncertain, conflicting and invalid times require a decision and never become dishes', () => {
  for (const clock of [
    'Dinner at 7',
    'Serve 7',
    '7:30',
    '7 o’clock',
    '25:00',
    '8:75 PM',
    '7 PM\n8 PM',
    '19:00-20:00',
    '7pm or 8pm',
  ]) {
    const result = parse('Steak\n' + clock);
    assert.equal(result.time, null, clock);
    assert.match(result.note, /serving time/i, clock);
    assert.deepEqual(result.dishes, ['Steak'], clock);
  }
});

test('an empty or heading-only result never invents a dinner', () => {
  for (const text of ['', null, undefined, '\n\n•', 'Dinner\nMains\nSides\nDessert\n7 PM']) {
    assert.deepEqual(parse(text).dishes, []);
  }
});

test('the prompt stays within its length limit without partial dish names', () => {
  const result = parse('Chicken\n' + 'Long dish name '.repeat(60) + '\nRice\n' + 'Pasta\n'.repeat(200));
  assert.ok(result.dishes.join(', ').length <= 650);
  assert.deepEqual(result.dishes.slice(0, 2), ['Chicken', 'Rice']);
  assert.ok(result.dishes.slice(2).every((name) => name === 'Pasta'));
  assert.match(result.note, /did not fit/i);
  const oversized = parse('Roast chicken\n' + 'a'.repeat(12001));
  assert.deepEqual(oversized.dishes, ['Roast chicken']);
  assert.match(oversized.note, /did not fit/i);
});
