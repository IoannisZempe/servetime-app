// Local wall-clock times are stored as minutes since the epoch. Timers keep
// fractional minutes, so switching tabs never pauses the timer.
(function (scope) {
  'use strict';
  const uid = () => globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  const duration = (dish) => dish.steps.reduce((n, s) => n + s.mins, 0);
  const now = () => Date.now() / 60000;
  const local = (ts) => new Date(Math.floor(ts + 0.00001) * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  const dateVal = (t) => {
    const d = local(t);
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  };
  const timeVal = (t) => {
    const d = local(t);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  function at(date, time) {
    if (!date || !time) return null;
    const t = new Date(date + 'T' + time + ':00').getTime() / 60000;
    return Number.isFinite(t) && dateVal(t) === date && timeVal(t) === time ? t : null;
  }
  function nextDay(t, days = 1) {
    const d = local(t);
    d.setDate(d.getDate() + days);
    return d.getTime() / 60000;
  }
  function targetFor(time, min = now(), tomorrow = false) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isFinite(min)) return null;
    // Keep an automatically selected clock time across DST, even when it
    // doesn't exist on the next date. Explicit date/time input still uses at().
    let day = tomorrow ? nextDay(min) : min;
    let target = at(dateVal(day), time);
    if (target != null && target < min) {
      day = nextDay(day);
      target = at(dateVal(day), time);
    }
    return target ?? at(dateVal(nextDay(day)), time);
  }
  function parseClock(raw) {
    const m = raw
      .toLowerCase()
      .replaceAll('.', '')
      .trim()
      .match(/^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/);
    if (!m) return null;
    let h = Number(m[1]);
    if (m[3] && (h > 12 || !h)) return null;
    if (m[3]) h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
    if (h > 23) return null;
    return pad(h) + ':' + (m[2] || '00');
  }
  const clean = (s) =>
    s
      .toLowerCase()
      .replaceAll('&', ' and ')
      .trim()
      .replace(/[^\p{L}\d'-]+/gu, ' ')
      .trim();
  const clockPattern = String.raw`\d{1,2}(?::\d\d)?(?:\s*o['’]?clock)?(?:\s*[ap]\.?m\.?)?|noon|midnight`;
  const leadingTime = new RegExp(
    '^(?:(at|by|for|around)\\s+)?(' + clockPattern + ')(?:\\s*[,;-]\\s*|:\\s+|\\s+|$)',
    'i',
  );
  const trailingTime = new RegExp(
    '(?:^|\\s+|,\\s*)(?:(at|by|for|around)\\s+)?(' + clockPattern + ')\\s*[,.-]*$',
    'i',
  );
  const stripIntent = (s) =>
    s
      .replace(
        /^(?:(?:i|we)(?:\s+would|'d)?\s+(?:want|need|plan|like)\s+to\s+|(?:please|let's)\s+)?(?:(?:serve|make|prepare|have|eat|cook|plan)\s+)?/i,
        '',
      )
      .replace(/^(?:dinner|lunch|breakfast|meal)\s*(?::|of|with)\s*/i, '')
      .trim();
  function dishEntries(list, library) {
    // A saved name takes precedence over an alias, and a longer phrase over
    // any individual dish inside it (e.g. "pasta with tomato sauce").
    const exact = library.find((r) => r.name.toLowerCase() === list.toLowerCase());
    if (exact) return [{ label: list, recipe: exact }];
    const names = new Map();
    const splitOn = /(\band\b|\bwith\b|\bplus\b|&)/i;
    let longest = 1;
    const remember = (name, recipe) => {
      const key = clean(name);
      if (key && !names.has(key)) names.set(key, recipe);
      longest = Math.max(longest, key.split(splitOn).length);
    };
    for (const recipe of library) remember(recipe.name, recipe);
    for (const recipe of library) for (const alias of recipe.aliases || []) remember(alias, recipe);
    const entries = [];
    const article = /^(the|some|a|an)\s+/i;
    for (const group of list.split(/[,;+\n]/)) {
      const pieces = group.split(splitOn);
      for (let i = 0; i < pieces.length; i += 2) {
        let label = pieces[i].trim().replace(article, '');
        if (!label) continue;
        let recipe;
        for (let j = Math.min(pieces.length, i + longest) - 1; j >= i; j -= 2) {
          const phrase = pieces
            .slice(i, j + 1)
            .join('')
            .trim();
          recipe = names.get(clean(phrase)) || names.get(clean(phrase.replace(article, '')));
          if (recipe) {
            label = phrase;
            i = j;
            break;
          }
        }
        if (!recipe || !entries.some((e) => e.recipe === recipe)) entries.push({ label, recipe });
      }
    }
    return entries;
  }
  // Closed vocabulary by design. Unrecognized dishes need a user's own time.
  function interpret(input, library) {
    let list = input
      .trim()
      .replace(/[.!?]+$/, '')
      .replace(/\r?\n/g, ',')
      .replace(/\s+/g, ' ');
    const tomorrow = /\btomorrow\b/i.test(list);
    list = stripIntent(list.replace(/\b(?:tonight|today|tomorrow)\b/gi, '').replace(/^[,\s]+|[,\s]+$/g, ''));
    let time = null;
    let servings = null;
    function stripCount(text) {
      // "for 4" describes the people eating. A marked time like "for 4 PM" stays intact.
      return text.replace(/\s+for\s+(\d{1,3})(?:\s+(?:people|persons?|guests?|servings?))?$/i, (_, n) => {
        servings = Number(n);
        return '';
      });
    }
    list = stripCount(list).replace(
      /^for\s+(\d{1,3})(?:\s+(?:people|persons?|guests?|servings?)\b\s*,?\s*|,\s*)/i,
      (_, n) => {
        servings = Number(n);
        return '';
      },
    );
    // A leading quantity such as "4 eggs" is not a clock.
    const head = list.match(leadingTime);
    const leading = head && (head[1] || !/^\d+$/.test(head[2])) ? head : null;
    const tm = leading || list.match(trailingTime);
    if (tm && (tm[1] || !/^\d+$/.test(tm[2]))) {
      const s = tm[2].toLowerCase().replace(/\s*o['’]?clock/, '');
      if (/^(?:[1-9]|1[0-2])$/.test(s))
        return { error: 'Is that ' + s + ' AM or ' + s + ' PM? Include AM, PM or a 24-hour time.' };
      time = s === 'noon' ? '12:00' : s === 'midnight' ? '00:00' : parseClock(s);
      if (!time) return { error: 'Use a serving time such as 7 PM or 19:00.' };
      list = stripCount(leading ? stripIntent(list.slice(tm[0].length)) : list.slice(0, tm.index).trim());
    }
    if (/\b(?:at|by|for|around)\s*\d/i.test(list))
      return { error: 'Check the serving time. Try 7 PM or 19:00.' };
    const entries = dishEntries(list, library);
    return {
      entries,
      menu: list,
      servings,
      time,
      tomorrow,
      error: entries.length ? null : 'Include at least one dish to make a plan.',
    };
  }
  function portion(recipe) {
    return {
      id: uid(),
      recipeId: recipe.id,
      name: recipe.name,
      photo: recipe.photo,
      ingredients: recipe.ingredients || '',
      ...(recipe.sourceUrl ? { sourceUrl: recipe.sourceUrl, servings: recipe.servings || '' } : {}),
      steps: recipe.steps.map((s) => ({ ...s, id: uid() })),
    };
  }
  function meal(dishes, target, title = 'Dinner plan', settings = {}) {
    return {
      title,
      target,
      dishes,
      settings: { oven: 2, stove: 2, ...settings },
      live: false,
      progress: {},
    };
  }
  const preheat = {
    id: 'heat',
    label: 'Preheat the oven',
    short: 'Preheat',
    mins: 15,
    kind: 'heat',
    info: 'Set the oven to 200°C (400°F). Allow more time if your oven needs it.',
  };
  const limits = (m) => ({ prep: 1, oven: m.settings.oven, stove: m.settings.stove });
  // Find a free interval immediately before a deadline. Ends are exclusive.
  // Checking the start and each intersecting start covers all changes in load.
  function latest(deadline, mins, resource, slots, capacity, earliest) {
    let end = deadline;
    const same = capacity && slots.filter((s) => s.kind === resource);
    for (;;) {
      const start = end - mins;
      if (start < earliest) return null;
      if (!capacity) return start;
      const conflicts = same.filter((s) => s.start < end && s.end > start);
      const tests = [start, ...conflicts.map((s) => s.start).filter((t) => t > start)].sort((a, b) => a - b);
      let shift = null;
      for (const pt of tests) {
        const busy = conflicts.filter((x) => x.start <= pt && x.end > pt);
        if (busy.length >= capacity) {
          shift = Math.max(...busy.map((s) => s.start));
          break;
        }
      }
      if (shift === null) return start;
      end = shift;
    }
  }
  // If back-planning missed the deadline, dispatch the remaining work from
  // now. Each rack, burner and prep station has its own next free time.
  function forward(queues, fixed, release, caps, ovenReady, target, current) {
    const stations = {};
    for (const [kind, cap] of Object.entries(caps)) {
      const active = fixed.filter((s) => s.kind === kind && s.end > current);
      stations[kind] = Array.from({ length: Math.min(cap, queues.length) }, (_, i) => ({
        free: active[i]?.end ?? current,
        deadline: Infinity,
      }));
    }
    const chains = queues.map((queue, i) => ({
      queue,
      next: 0,
      free: release[i],
      length: queue.reduce((n, s) => n + s.mins, 0),
    }));
    const placed = [];
    for (;;) {
      let choice;
      for (const chain of chains) {
        const step = chain.queue[chain.next];
        if (!step) continue;
        const station = stations[step.kind]?.reduce((a, b) => (a.free <= b.free ? a : b));
        const start = Math.max(
          chain.free,
          station?.free ?? current,
          step.kind === 'oven' ? ovenReady : current,
        );
        // For a tie, let the longest follow-up work start sooner. A brief
        // roast with a long rest can rest while the next tray is cooking.
        const tail = chain.length - step.mins;
        if (
          !choice ||
          start < choice.start ||
          (start === choice.start &&
            (tail > choice.tail || (tail === choice.tail && step.mins > choice.step.mins)))
        )
          choice = { start, step, station, chain, tail };
      }
      if (!choice) break;
      const { start, step, station, chain } = choice;
      const end = start + step.mins;
      if (station) station.free = end;
      chain.free = end;
      chain.length -= step.mins;
      chain.next++;
      target = Math.max(target, end);
      placed.push({ step, station });
    }
    // This order is already feasible. Move the steps towards serving time
    // without changing their order on either the dish or the assigned station.
    const deadlines = queues.map(() => target);
    const slots = [...fixed];
    for (const { step, station } of placed.reverse()) {
      const end = Math.min(deadlines[step.di], station?.deadline ?? target);
      const start = end - step.mins;
      slots.push({ ...step, start, end, status: 'waiting' });
      deadlines[step.di] = start;
      if (station) station.deadline = start;
    }
    return slots;
  }
  function schedule(m, t = now()) {
    const current = Math.floor(t);
    const caps = limits(m);
    if (Object.values(caps).some((n) => !Number.isSafeInteger(n) || n < 1))
      throw new RangeError('Set a positive number of oven racks and burners.');
    const all = m.dishes.flatMap((dish, di) =>
      dish.steps.map((step, si) => ({ ...step, di, si, dish: dish.name, recipeId: dish.recipeId })),
    );
    const hot = all.some((s) => s.kind === 'oven');
    if (hot) {
      const byRecipe = m.dishes.some((d) => d.sourceUrl && d.steps.some((s) => s.kind === 'oven'));
      all.push({
        ...preheat,
        ...(byRecipe
          ? {
              byRecipe,
              info: 'Use the oven temperature in the original recipe. Check that dishes sharing the oven need the same setting.',
            }
          : {}),
        mins: m.heatMinutes || 15,
        di: -1,
        si: 0,
        dish: 'Oven',
      });
    }
    const fixed = [],
      remaining = all.filter((s) => {
        const state = m.progress[s.id];
        if (!state) return true;
        const done = state.done != null;
        fixed.push({
          ...s,
          status: done ? 'done' : 'running',
          start: Math.floor(state.start),
          end: done ? Math.floor(state.done) : Math.max(current, Math.floor(state.until)),
          until: state.until,
        });
        return false;
      });
    if (!remaining.length && !fixed.length)
      return { steps: [], start: m.target, finish: m.target, slip: 0, complete: false };
    if (!remaining.length && fixed.every((s) => s.status === 'done')) {
      const finish = Math.max(...fixed.map((x) => x.end));
      return {
        steps: fixed.sort((a, b) => a.start - b.start),
        start: Math.min(...fixed.map((s) => s.start)),
        finish,
        slip: Math.max(0, finish - m.target),
        complete: true,
      };
    }
    // Finishing or starting a step exactly on time must not reshuffle an
    // otherwise feasible plan. Reconstruct the draft once (it is not live),
    // and reuse it only when every elapsed interval still matches.
    if (m.live && fixed.length && remaining.length && fixed.every((s) => s.end - s.start === s.mins)) {
      const original = schedule({ ...m, live: false, progress: {} }, current);
      const started = new Map(fixed.map((s) => [s.id, s]));
      const onTime = original.steps.every((s) => {
        const actual = started.get(s.id);
        return actual ? actual.start === s.start && actual.end === s.end : s.start >= current;
      });
      if (onTime) {
        original.steps = original.steps.map((s) => started.get(s.id) ?? s);
        return original;
      }
    }
    const queues = m.dishes.map((_, di) => remaining.filter((s) => s.di === di));
    const release = queues.map((_, di) =>
      Math.max(m.live ? current : -Infinity, ...fixed.filter((s) => s.di === di).map((s) => s.end)),
    );
    const heat = remaining.find((s) => s.id === 'heat');
    const warmed = fixed.find((s) => s.id === 'heat');
    const target = Math.max(m.target, ...fixed.map((s) => s.end));
    const ovenReady = warmed?.end ?? (m.live && heat ? current + heat.mins : -Infinity);
    // Try the requested serving time first. A slot before a running timer
    // cannot be used to estimate delay: its start can be far in the past.
    function backward() {
      const slots = [...fixed];
      const todo = queues.map((queue, i) => ({
        queue: queue.slice(),
        deadline: target,
        i,
        length: queue.reduce((n, s) => n + s.mins, 0),
      }));
      for (;;) {
        const candidates = todo.filter((q) => q.queue.length);
        if (!candidates.length) break;
        const slack = (q) => q.deadline - q.length - (m.live ? release[q.i] : 0);
        candidates.sort((a, b) => slack(a) - slack(b) || a.i - b.i);
        const chain = candidates[0],
          step = chain.queue.pop();
        const earliest = step.kind === 'oven' ? Math.max(release[chain.i], ovenReady) : release[chain.i];
        const start = latest(chain.deadline, step.mins, step.kind, slots, caps[step.kind], earliest);
        if (start == null) return null;
        const end = start + step.mins;
        slots.push({ ...step, start, end, status: 'waiting' });
        chain.deadline = start;
        chain.length -= step.mins;
      }
      return slots;
    }
    const slots = backward() ?? forward(queues, fixed, release, caps, ovenReady, target, current);
    if (heat) {
      const end = Math.min(...slots.filter((s) => s.kind === 'oven').map((s) => s.start));
      slots.push({ ...heat, start: end - heat.mins, end, status: 'waiting' });
    }
    // Rest starts as soon as the preceding cook ends. Never leave a
    // fully cooked dish in a vague wait before its explicit resting time.
    for (const q of slots
      .filter((s) => s.kind === 'rest' && s.status === 'waiting' && s.si > 0)
      .sort((a, b) => a.si - b.si)) {
      const before = slots.find((s) => s.di === q.di && s.si === q.si - 1);
      const first = Math.max(before.end, m.live ? current : -Infinity);
      if (first < q.start) {
        q.start = first;
        q.end = first + q.mins;
      }
    }
    slots.sort((a, b) => a.start - b.start || a.di - b.di || a.si - b.si);
    const finish = Math.max(...slots.map((s) => s.end));
    return {
      steps: slots,
      start: slots[0].start,
      finish,
      slip: Math.max(0, finish - m.target),
      complete: false,
    };
  }
  function canStart(m, s, plan) {
    if (s.status !== 'waiting') return 'Already started';
    if (plan.steps.some((x) => x.di === s.di && x.si < s.si && x.status !== 'done'))
      return 'Finish the previous step first';
    if (s.kind === 'oven' && m.progress.heat?.done == null) return 'Finish preheating first';
    const cap = limits(m)[s.kind];
    if (cap && plan.steps.filter((x) => x.kind === s.kind && x.status === 'running').length >= cap)
      return 'This kitchen station is busy';
    return '';
  }
  function start(m, id, t = now()) {
    const plan = schedule(m, t),
      s = plan.steps.find((x) => x.id === id);
    if (!m.live || !s || canStart(m, s, plan)) return false;
    m.progress[id] = { start: t, until: t + s.mins };
    return true;
  }
  function extend(m, id, minutes, t = now()) {
    const p = m.progress[id];
    if (!p || p.done != null || !(minutes > 0)) return false;
    p.until = Math.max(t, p.until) + minutes;
    return true;
  }
  function finish(m, id, t = now()) {
    const p = m.progress[id];
    if (!p || p.done != null) return false;
    p.done = t;
    return true;
  }
  function begin(m, immediate, t = now()) {
    if (m.live || !m.dishes.length) return;
    const draft = schedule(m, t);
    if (immediate) m.target = Math.floor(t) + draft.finish - draft.start;
    m.live = true;
    m.progress = {};
    m.begun = t;
    if (immediate) {
      const plan = schedule(m, t);
      for (const step of plan.steps) if (step.start === plan.start) start(m, step.id, t);
    }
  }
  const api = {
    uid,
    duration,
    now,
    local,
    timeVal,
    dateVal,
    at,
    nextDay,
    targetFor,
    parseClock,
    interpret,
    portion,
    meal,
    schedule,
    canStart,
    start,
    extend,
    finish,
    begin,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.Planner = api;
})(globalThis);
