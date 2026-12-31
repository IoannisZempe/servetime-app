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
    let target = at(dateVal(min), time);
    if (target == null) return null;
    if (tomorrow || target < min) target = nextDay(target);
    return target;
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
      .trim()
      .replace(/[^\p{L}\d'-]+/gu, ' ')
      .trim();
  // Closed vocabulary by design. Unrecognized dishes need a user's own time.
  function interpret(input, library) {
    let list = input
      .trim()
      .replace(/[.!?]+$/, '')
      .replace(/\s+/g, ' ');
    const tomorrow = /\btomorrow\b/i.test(list);
    list = list.replace(/\b(?:tonight|today|tomorrow)\b/gi, '').trim();
    let time = null;
    const tm = list.match(
      /(?:\b(?:at|by|for|around)\s+|^|\s+)(\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m\.?)?|noon|midnight)\s*[,.-]*$/i,
    );
    if (tm) {
      const s = tm[1].trim().toLowerCase();
      time = s === 'noon' ? '12:00' : s === 'midnight' ? '00:00' : parseClock(s);
      if (!time) return { error: 'Use a serving time such as 7 PM or 19:00.' };
      list = list.slice(0, tm.index);
    } else if (/\b(?:at|by|for)\s*\d/.test(list))
      return { error: 'Check the serving time. Try 7 PM or 19:00.' };
    list = list
      .replace(
        /^(?:(?:i|we)(?:\s+would|'d)?\s+(?:want|need|plan|like)\s+to\s+|(?:please|let's)\s+)?(?:(?:serve|make|prepare|have|eat|cook|plan)\s+)?/i,
        '',
      )
      .replace(/^(?:dinner|lunch|breakfast|meal)\s*(?::|of|with)\s*/i, '')
      .trim();
    // Protect known names that contain "and" or "with".
    const direct = library.find((r) => clean(r.name) === clean(list));
    const pieces = direct ? [direct.name] : list.split(/\s*(?:[,;+\n&]|\band\b|\bwith\b|\bplus\b)\s*/i);
    const entries = [];
    for (const text of pieces) {
      const label = text.trim().replace(/^(the|some|a|an)\s+/i, '');
      if (!label) continue;
      const key = clean(label);
      const recipe =
        library.find((r) => clean(r.name) === key) || library.find((r) => r.aliases?.includes(key));
      if (!recipe || !entries.some((e) => e.recipe === recipe)) entries.push({ label, recipe });
    }
    return {
      entries,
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
  function latest(deadline, mins, resource, slots, capacity) {
    if (!capacity) return deadline - mins;
    let end = deadline;
    const same = slots.filter((s) => s.kind === resource);
    for (;;) {
      const start = end - mins;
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
  function schedule(m, t = now()) {
    const current = Math.floor(t);
    const caps = limits(m);
    const all = m.dishes.flatMap((dish, di) =>
      dish.steps.map((step, si) => ({ ...step, di, si, dish: dish.name })),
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
    const queues = m.dishes.map((_, di) => remaining.filter((s) => s.di === di));
    const release = queues.map((_, di) =>
      Math.max(m.live ? current : -Infinity, ...fixed.filter((s) => s.di === di).map((s) => s.end)),
    );
    const heat = remaining.find((s) => s.id === 'heat');
    const warmed = fixed.find((s) => s.id === 'heat');
    let target = Math.max(m.target, ...fixed.map((s) => s.end));
    // Schedule the most constrained chain first. When a delay makes the
    // requested time infeasible, increase the finish and reflow pending work.
    for (let pass = 0; pass <= all.length * 3 + 5; pass++) {
      const slots = [...fixed];
      const todo = queues.map((queue, i) => ({
        queue: queue.slice(),
        deadline: target,
        i,
        length: queue.reduce((n, s) => n + s.mins, 0),
      }));
      let debt = 0;
      for (;;) {
        const candidates = todo.filter((q) => q.queue.length);
        if (!candidates.length) break;
        const slack = (q) => q.deadline - q.length - (m.live ? release[q.i] : 0);
        candidates.sort((a, b) => slack(a) - slack(b) || a.i - b.i);
        const chain = candidates[0],
          step = chain.queue.pop();
        const start = latest(chain.deadline, step.mins, step.kind, slots, caps[step.kind]);
        const end = start + step.mins;
        slots.push({ ...step, start, end, status: 'waiting' });
        chain.deadline = start;
        chain.length -= step.mins;
        debt = Math.max(debt, release[step.di] - start);
        if (step.kind === 'oven' && warmed) debt = Math.max(debt, warmed.end - start);
      }
      if (heat) {
        const end = Math.min(...slots.filter((s) => s.kind === 'oven').map((s) => s.start));
        const start = end - heat.mins;
        slots.push({ ...heat, start, end, status: 'waiting' });
        if (m.live) debt = Math.max(debt, current - start);
      }
      if (debt > 0) {
        target += debt;
        continue;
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
    throw new Error('Unable to fit these steps. Check the kitchen capacity and step lengths.');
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
