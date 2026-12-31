// Timings are editable starting estimates for a normal home kitchen.
(function (scope) {
  const step = (short, label, kind, mins, info) => ({ short, label, kind, mins, info });
  const prep = (title, n, info) => step('Prep', title, 'prep', n, info);
  const roast = (title, n, info) => step('Roast', title, 'oven', n, info);
  const rest = (n, info) => step('Rest', 'Let it rest', 'rest', n, info);
  const dish = (id, name, photo, aliases, ingredients, steps) => ({
    id,
    name,
    photo,
    aliases: aliases.split('|'),
    ingredients,
    steps,
  });
  const recipes = [
    dish(
      'chicken',
      'Lemon herb chicken',
      0,
      'chicken|roast chicken|roasted chicken|chicken thighs|roasted chicken thighs|lemon chicken|lemon and herb chicken|herb chicken|roast chicken thighs|rosemary chicken',
      '4 bone-in chicken thighs\n1 lemon\n2 sprigs rosemary\n1 tbsp olive oil\nSalt and black pepper',
      [
        prep(
          'Season the chicken',
          15,
          'Pat the chicken thighs dry. Rub with oil, rosemary, salt and pepper. Add lemon wedges to the tray. Wash hands and clean the prep area before working with other food.',
        ),
        roast(
          'Roast the chicken',
          45,
          'Use a separate tray for the chicken on a lower rack at 200°C (400°F). Check the thickest part away from the bone with a thermometer. It must reach 74°C (165°F). Add time if needed.',
        ),
        rest(10, 'Once the chicken reaches 74°C (165°F), rest it loosely covered before serving.'),
      ],
    ),
    dish(
      'potatoes',
      'Roast potatoes',
      1,
      'potatoes|roasted potatoes|roast potato|crispy roast potatoes|rosemary potatoes|roast potatoes with rosemary|crispy potatoes|potato wedges',
      '700 g potatoes\n2 tbsp olive oil\n2 garlic cloves\nFresh rosemary and salt',
      [
        prep(
          'Cut and season the potatoes',
          10,
          'Cut the potatoes into roughly 2 cm chunks. Toss with oil, garlic, rosemary and salt. Spread on a tray in one layer.',
        ),
        roast(
          'Roast the potatoes',
          40,
          'Roast at 200°C (400°F) on a separate rack above the chicken. Turn halfway through. Check the centres are tender and the edges are crisp.',
        ),
      ],
    ),
    dish(
      'vegetables',
      'Seasonal vegetables',
      2,
      'vegetables|veggies|veg|mixed vegetables|steamed vegetables|steamed veggies|garden vegetables|steamed greens|greens|seasonal veg|steamed seasonal vegetables',
      '1 head of broccoli\n2 carrots\n150 g green beans\nLemon juice and olive oil',
      [
        prep(
          'Prepare the vegetables',
          8,
          'Trim the beans, slice the carrots thinly and divide the broccoli into small florets. Bring a shallow pan of water to a simmer.',
        ),
        step(
          'Steam',
          'Steam the vegetables',
          'stove',
          7,
          'Steam the vegetables until just tender. Check with a fork, then finish with olive oil, lemon juice and a pinch of salt.',
        ),
      ],
    ),
    dish(
      'salmon',
      'Pan-seared salmon',
      3,
      'salmon|pan fried salmon|pan seared salmon|salmon fillets|salmon fillet|seared salmon',
      '2 salmon fillets\n1 tbsp oil\n½ lemon\nDill and salt',
      [
        prep('Prepare the salmon', 5, 'Pat the fillets dry and season lightly. Heat the oil in a skillet.'),
        step(
          'Sear',
          'Sear the salmon',
          'stove',
          12,
          'Cook skin side down, then flip to finish. Check for 63°C (145°F) in the thickest part with a thermometer. Add time if needed. Finish with dill and lemon.',
        ),
      ],
    ),
    dish(
      'rice',
      'Basmati rice',
      4,
      'rice|white rice|steamed rice|plain rice',
      '1 cup basmati rice\n1½ cups water\nPinch of salt',
      [
        prep(
          'Rinse the rice',
          5,
          'Rinse until the water runs clear. Add water and a pinch of salt, following the packet ratio.',
        ),
        step(
          'Simmer',
          'Simmer the rice',
          'stove',
          15,
          'Bring to a boil, then cover and simmer gently. Adjust the time to the packet instructions.',
        ),
        rest(5, 'Let the rice steam off the heat with the lid on, then fluff it with a fork.'),
      ],
    ),
    dish(
      'pasta',
      'Tomato pasta',
      5,
      'pasta|penne|pasta pomodoro|pasta with tomato sauce|pasta with tomatoes|tomato penne',
      '250 g pasta\n250 g tomato sauce\nBasil leaves\nSalt',
      [
        prep(
          'Get the pasta ready',
          5,
          'Fill a saucepan with water. Set out the tomato sauce, pasta and fresh basil.',
        ),
        step(
          'Boil',
          'Bring the water to a boil',
          'stove',
          8,
          'Bring the pan of water to a rolling boil and add salt.',
        ),
        step(
          'Cook',
          'Cook the pasta',
          'stove',
          10,
          'Boil until al dente, following the packet time. Save a little cooking water before draining.',
        ),
        step(
          'Finish',
          'Toss with tomato sauce',
          'stove',
          4,
          'Warm the sauce with the cooked pasta and a splash of reserved water. Top with basil.',
        ),
      ],
    ),
    dish(
      'steak',
      'Pan-seared steak',
      6,
      'steak|beef steak|grilled steak|pan seared steak|beef steaks|steaks',
      '2 beef steaks\n1 tbsp oil\n2 sprigs thyme\nSalt and black pepper',
      [
        prep('Season the steaks', 5, 'Pat the steaks dry and season. Heat the oil in a heavy skillet.'),
        step(
          'Sear',
          'Sear the steaks',
          'stove',
          10,
          'Sear on both sides. Check for at least 63°C (145°F) in the centre with a food thermometer. Adjust for thickness.',
        ),
        rest(5, 'After reaching 63°C (145°F), let the meat rest for at least 3 minutes before slicing.'),
      ],
    ),
    dish(
      'salad',
      'Garden salad',
      7,
      'salad|green salad|side salad|mixed salad|tomato salad',
      '1 head of lettuce\n½ cucumber\n150 g cherry tomatoes\n2 tbsp vinaigrette',
      [
        prep(
          'Wash and chop the salad',
          10,
          'Wash the lettuce, cucumber and tomatoes. Dry the leaves, slice the cucumber and halve the tomatoes.',
        ),
        step('Toss', 'Dress the salad', 'prep', 2, 'Toss with the vinaigrette just before serving.'),
      ],
    ),
    dish(
      'mushrooms',
      'Garlic mushrooms',
      8,
      'mushrooms|sauteed mushrooms|sautéed mushrooms|fried mushrooms',
      '300 g mushrooms\n1 garlic clove\n1 tbsp olive oil\nFresh thyme',
      [
        prep('Slice the mushrooms', 5, 'Clean and slice the mushrooms. Finely chop the garlic.'),
        step(
          'Sauté',
          'Sauté the mushrooms',
          'stove',
          10,
          'Brown the mushrooms in a hot pan with oil. Stir in the garlic and thyme for the final minute.',
        ),
      ],
    ),
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = recipes;
  else scope.Recipes = recipes;
})(globalThis);
