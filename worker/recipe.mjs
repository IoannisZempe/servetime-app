// Read data only. No page markup or external script is sent to the browser.
const entities = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  deg: '°',
  frac14: '¼',
  frac12: '½',
  frac34: '¾',
  hellip: '…',
  times: '×',
  sol: '/',
};
function decode(s) {
  return s.replace(/&(#x[a-f0-9]{1,6}|#\d{1,7}|[a-z]\w{1,12});/gi, (whole, code) => {
    if (code[0] !== '#') return entities[code.toLowerCase()] ?? whole;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}
function clean(s) {
  if (typeof s !== 'string' && typeof s !== 'number') return '';
  return decode(String(s).replace(/<[^<>]{1,2000}>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function minutes(value) {
  if (typeof value !== 'string') return 0;
  const m = value.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+)S)?)?$/i);
  if (!m) return 0;
  const n = Math.ceil((+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + (+m[4] || 0) / 60);
  return n <= 43200 ? n : 0;
}

function method(text) {
  const s = text.toLowerCase().replace(/^pre[- ]?heat (?:the |your )?oven[^.]*\.?\s*/i, '');
  if (/\b(?:bake|roast|broil|baking in|in(?:to)? (?:the |a |your |preheated )*oven)\b/.test(s)) return 'oven';
  if (
    /\b(?:simmer|boil|sauté|saute|sear|fry|steam|burner|stovetop|medium heat|high heat|low heat|saucepan|skillet|frying pan|each side|per side)\b/.test(
      s,
    )
  )
    return 'stove';
  if (
    /\b(?:rest|let (?:it |them )?(?:sit|stand|cool)|chill|refrigerate|marinate|leave to (?:cool|rise))\b/.test(
      s,
    )
  )
    return 'rest';
  return 'prep';
}

function title(name, info) {
  const given = clean(name);
  if (given && given.length <= 68 && given !== info) return given;
  // Keep the full instruction below the heading. Avoid cutting a quantity or a
  // sentence in half when a publisher doesn't provide a separate step title.
  const text = info.replace(/^(?:when hot|meanwhile|then|next|finally),?\s+/i, '');
  const first = text
    .split(
      /[.!?;:\n]|\s+(?:for (?:about |around )?\d|until |over (?:a |the )?(?:low|medium|high) heat|and then )/i,
    )[0]
    .trim();
  if (/^pre[- ]?heat\b/i.test(text)) return 'Preheat the oven';
  if (/^set aside\b/i.test(text) && /\brest\b/i.test(text)) return 'Rest the mixture';
  if (/^(?:set|heat|warm|place)\b/i.test(text) && /\b(?:pan|skillet)\b/i.test(text)) return 'Prepare the pan';
  if (/^serve\b/i.test(text)) return 'Serve';
  if (first.length >= 3 && first.length <= 45 && !/[,0-9]/.test(first))
    return first[0].toUpperCase() + first.slice(1);
  const action = text.match(
    /\b(whisk|toss|knead|bake|roast|simmer|cook|boil|mix|stir|drain|sear|chop|slice|fry|steam|blend|grill|fold|season|combine|marinate|chill|cool|pour|peel|roll|spread|shape|garnish|brush|cut|melt)\b/i,
  )?.[1];
  if (action) return action[0].toUpperCase() + action.slice(1).toLowerCase();
  return { prep: 'Prepare ingredients', oven: 'Cook in the oven', stove: 'Cook on the stove', rest: 'Rest' }[
    method(info)
  ];
}
function readInstructions(instructions) {
  const steps = [];
  function visit(o, depth) {
    if (!o || depth > 12 || steps.length > 80) return;
    if (Array.isArray(o)) {
      for (const v of o) visit(v, depth + 1);
      return;
    }
    if (o.itemListElement || o.steps || o.item) {
      visit(o.itemListElement || o.steps || o.item, depth + 1);
      return;
    }
    const parts =
      typeof o === 'string'
        ? o.split(/(?:\r?\n\s*)+|<\/(?:li|p)>|<br\s*\/?>/i)
        : [o.text || o.description || o.name];
    for (const part of parts) {
      const info = clean(part).replace(/^(?:Step\s*)?\d+[.:)]\s+/i, '');
      if (!info) continue;
      const label = title(o.name, info);
      const clocks = [...info.matchAll(/\b(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/gi)];
      const perItem = /\b(?:(?:per|each|a) (?:side|batch|piece)|on (?:each|both) sides?)\b/i.test(info);
      const clock = clocks.length === 1 && !perItem ? +clocks[0][1] * (/^h/i.test(clocks[0][2]) ? 60 : 1) : 0;
      const n = minutes(o.performTime) || minutes(o.totalTime) || clock;
      const kind = method(info);
      steps.push({ label, info, kind, mins: n > 0 && n <= 720 ? n : 0 });
      if (steps.length > 80) return;
    }
  }
  visit(instructions, 0);
  return steps;
}

// Explicit step times win. Divide unassigned minutes among untimed steps
// only when the page supplies a budget. A blank time requires user input.
function distribute(steps, total) {
  const open = steps.filter((s) => !s.mins);
  let left = total - steps.reduce((sum, s) => sum + s.mins, 0);
  if (left < open.length || left > open.length * 720) return;
  const weights = open.map((s) => (/^(?:Prepare the pan|Serve)$/i.test(s.label) ? 1 : 5));
  let units = weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < open.length; i++) {
    const remaining = open.length - i - 1;
    const share = Math.round((left * weights[i]) / units);
    open[i].mins = Math.max(1, left - remaining * 720, Math.min(720, left - remaining, share));
    left -= open[i].mins;
    units -= weights[i];
  }
}
function normalize(o) {
  const name = clean(o.name || o.headline);
  const steps = readInstructions(o.recipeInstructions);
  if (!name || !steps.length) return null;
  const ingredients = [o.recipeIngredient || o.ingredients || []]
    .flat()
    .map((v) => clean(v?.text || v?.name || v))
    .filter(Boolean)
    .join('\n');
  if (
    name.length > 220 ||
    steps.length > 80 ||
    steps.some((s) => s.info.length > 8000) ||
    ingredients.length > 20000 ||
    steps.reduce((n, s) => n + s.info.length, 0) > 64000
  )
    return null;
  const prep = minutes(o.prepTime),
    cook = minutes(o.cookTime),
    total = minutes(o.totalTime);
  const cooking = steps.filter((s) => s.kind === 'oven' || s.kind === 'stove');
  const hands = steps.filter((s) => s.kind === 'prep');
  // If method detection missed a cooking stage, keep the full duration available.
  if (cooking.length && hands.length) {
    distribute(hands, prep);
    distribute(cooking, cook);
  }
  distribute(steps, total || (prep && cook ? prep + cook : 0));
  if (!total && !cook) distribute(hands, prep);
  if (!total && !prep) distribute(cooking, cook);
  if (steps.length === 1 && (total || prep + cook) <= 720 && (total || prep + cook) > steps[0].mins)
    steps[0].mins = total || prep + cook;
  const servings = clean(Array.isArray(o.recipeYield) ? o.recipeYield[0] : o.recipeYield).slice(0, 80);
  return { name, ingredients, steps, prep, cook, total, servings };
}

function fromObject(data) {
  // Support @graph, top-level lists, nested mainEntity and typed URL forms.
  const queue = [data];
  for (let i = 0; i < queue.length && i < 12000; i++) {
    const obj = queue[i];
    if (!obj || typeof obj !== 'object') continue;
    if ([obj['@type']].flat().some((t) => typeof t === 'string' && /(?:^|[/:#])Recipe$/i.test(t))) {
      const recipe = normalize(obj);
      if (recipe) return recipe;
    }
    for (const child of Object.values(obj)) {
      if (queue.length >= 12000) break;
      if (child && typeof child === 'object') queue.push(child);
    }
  }
  return null;
}
export function extractRecipe(html) {
  const read = (raw) => {
    const value = raw
      .trim()
      .replace(/^<!--|-->$/g, '')
      .trim()
      .replace(/;$/, '');
    try {
      return fromObject(JSON.parse(value));
    } catch {
      if (value.includes('&quot;')) {
        try {
          return fromObject(JSON.parse(decode(value)));
        } catch {
          /* malformed block */
        }
      }
      return null;
    }
  };
  if (/^\s*[\[{]/.test(html)) return read(html);
  const tag = /<script\b([^>]{0,4096})>/gi;
  const end = /<\/script\s*>/gi;
  for (let open; (open = tag.exec(html));) {
    const start = tag.lastIndex;
    end.lastIndex = start;
    const close = end.exec(html);
    if (!close) break;
    tag.lastIndex = end.lastIndex;
    if (!/(?:^|\s)type\s*=\s*['"]?\s*application\/ld\+json(?:['";\s]|$)/i.test(open[1])) continue;
    const recipe = read(html.slice(start, close.index));
    if (recipe) return recipe;
  }
  return null;
}
