// Read data only. No page markup or external script is sent to the browser.
// Latin-1 names are case-sensitive. Their order here follows U+00C0 through U+00FF.
const letters = (
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ' +
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml ' +
  'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');
const entities = {
  ...Object.fromEntries(letters.map((name, i) => [name, String.fromCharCode(0xc0 + i)])),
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
  frac13: '⅓',
  frac23: '⅔',
  frac15: '⅕',
  frac25: '⅖',
  frac35: '⅗',
  frac45: '⅘',
  frac16: '⅙',
  frac56: '⅚',
  frac18: '⅛',
  frac38: '⅜',
  frac58: '⅝',
  frac78: '⅞',
  OElig: 'Œ',
  oelig: 'œ',
  thinsp: ' ',
  micro: 'µ',
  middot: '·',
  hellip: '…',
  sol: '/',
};
function decode(s) {
  return s.replace(/&(#x[a-f0-9]{1,6}|#\d{1,7}|[a-z]\w{1,12});/gi, (whole, code) => {
    if (code[0] !== '#') {
      const key = Object.hasOwn(entities, code) ? code : code.toLowerCase();
      return Object.hasOwn(entities, key) ? entities[key] : whole;
    }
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
  // Match "sauté" as "saute" so the final é is treated as part of the word.
  const s = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/\b(?:bake|roast|broil|baking in|in(?:to)? (?:the |a |your |preheated )*oven)\b/.test(s)) return 'oven';
  if (
    /\b(?:simmer|boil|saute|sear|fry|steam|burner|stovetop|medium heat|high heat|low heat|saucepan|skillet|frying pan|each side|per side)\b/.test(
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

const preheat = /^pre[- ]?heat\s+(?:(?:the|your)\s+)?oven\b/i;
function withoutPreheat(text) {
  if (!preheat.test(text)) return text;
  const cut =
    /[.!?;:]\s+|,\s*(?=(?:then|bake|roast|cook|place|put|prepare|season)\b)|\s+(?:and|then)\s+(?:then\s+)?(?=[a-z])/i.exec(
      text,
    );
  return cut ? text.slice(cut.index + cut[0].length).trim() : '';
}
function title(name, info) {
  const given = clean(name);
  if (given && given.length <= 68 && given !== info && !/^pre[- ]?heat\b/i.test(given)) return given;
  // Keep the full instruction below the heading. Avoid cutting a quantity or a
  // sentence in half when a publisher doesn't provide a separate step title.
  const text = info.replace(/^(?:when hot|meanwhile|then|next|finally),?\s+/i, '');
  const first = text
    .split(
      /[.!?;:\n]|\s+(?:for (?:about |around )?\d|until |over (?:a |the )?(?:low|medium|high) heat|and then )/i,
    )[0]
    .trim();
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
function instructionMinutes(info) {
  if (/\b(?:(?:per|each|a) (?:side|batch|piece)|on (?:each|both) sides?)\b/i.test(info)) return 0;
  // Two independent actions are ambiguous. Only an adjacent hours/minutes
  // pair with no other clock describes a single compound duration.
  const clocks = [
    ...info.matchAll(/(?<![\p{L}\d.])(\d+(?:\.\d+)?|\.\d+)\s*(minutes?|mins?|hours?|hrs?|h|m)\b/giu),
  ];
  if (!clocks.length || clocks.length > 2) return 0;
  if (clocks.length === 2) {
    const [a, b] = clocks;
    const join = info.slice(a.index + a[0].length, b.index).trim();
    if (!/^h/i.test(a[2]) || !/^m/i.test(b[2]) || !/^,?\s*(?:and)?$/i.test(join)) return 0;
  }
  return Math.ceil(
    clocks.reduce((n, [, amount, unit]) => n + Number(amount) * (/^h/i.test(unit) ? 60 : 1), 0),
  );
}
function readInstructions(instructions) {
  const steps = [];
  const notices = [];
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
      const action = withoutPreheat(info);
      if (!action) {
        notices.push(info);
        continue;
      }
      const label = title(o.name, action);
      const n = minutes(o.performTime) || minutes(o.totalTime) || instructionMinutes(action);
      const kind = method(action);
      // The scheduler already adds one shared oven warm-up. Keep the original
      // temperature guidance alongside the cook step instead of timing it twice.
      const detail = kind === 'oven' && notices.length ? [...notices.splice(0), info].join(' ') : info;
      steps.push({ label, info: detail, kind, mins: n > 0 && n <= 720 ? n : 0 });
      if (steps.length > 80) return;
    }
  }
  visit(instructions, 0);
  if (notices.length && steps.length) steps[0].info = [...notices, steps[0].info].join(' ');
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
