// Session helpers are deliberately separate from scheduling. A valid live meal can
// always be restored, even if a later calculation fails.
(function (scope) {
  'use strict';
  const id = (s) => typeof s === 'string' && /^[a-z0-9_-]+$/i.test(s) && !Object.hasOwn(Object.prototype, s);
  const finiteTime = (t) => Number.isFinite(t) && Math.abs(t) < 144000000000;
  function dishOK(d) {
    return (
      d &&
      id(d.id) &&
      typeof d.name === 'string' &&
      (d.aliases == null || (Array.isArray(d.aliases) && d.aliases.every((a) => typeof a === 'string'))) &&
      (d.ingredients == null || typeof d.ingredients === 'string') &&
      Array.isArray(d.steps) &&
      d.steps.length > 0 &&
      d.steps.every(
        (q) =>
          q &&
          id(q.id) &&
          q.id !== 'heat' &&
          typeof q.label === 'string' &&
          (q.guide == null || typeof q.guide === 'string') &&
          ['prep', 'oven', 'stove', 'rest'].includes(q.kind) &&
          Number.isInteger(q.mins) &&
          q.mins > 0 &&
          q.mins <= 720,
      )
    );
  }
  function mealOK(m) {
    if (
      !m ||
      typeof m.title !== 'string' ||
      (m.begun != null && !finiteTime(m.begun)) ||
      !Array.isArray(m.dishes) ||
      !m.dishes.every(dishOK) ||
      !finiteTime(m.target) ||
      (m.live && !m.dishes.length) ||
      !m.progress ||
      Array.isArray(m.progress) ||
      typeof m.progress !== 'object' ||
      ![m.settings?.oven, m.settings?.stove].every((n) => Number.isInteger(n) && n >= 1 && n <= 6) ||
      (m.heatMinutes != null &&
        (!Number.isInteger(m.heatMinutes) || m.heatMinutes < 1 || m.heatMinutes > 120))
    )
      return false;
    const ids = m.dishes.flatMap((d) => d.steps.map((q) => q.id));
    const known = new Set(ids);
    if (known.size !== ids.length) return false;
    known.add('heat');
    return Object.entries(m.progress).every(
      ([key, p]) =>
        known.has(key) &&
        p &&
        finiteTime(p.start) &&
        finiteTime(p.until) &&
        (p.done == null || finiteTime(p.done)),
    );
  }
  function restore(raw, defaults) {
    if (raw == null) return { data: defaults, recovered: false };
    let prev;
    try {
      prev = JSON.parse(raw);
    } catch {
      return { data: defaults, recovered: true };
    }
    const meal = mealOK(prev?.meal) ? prev.meal : defaults.meal;
    const saved = Array.isArray(prev?.saved)
      ? prev.saved.filter((x) => mealOK(x) && id(x.saveId) && x.dishes.length)
      : [];
    const custom = Array.isArray(prev?.custom) ? prev.custom.filter(dishOK) : [];
    const recovered =
      meal === defaults.meal ||
      saved.length !== prev?.saved?.length ||
      custom.length !== prev?.custom?.length;
    return {
      data: {
        meal,
        saved,
        custom,
        sound: prev?.sound !== false,
        unit: ['F', 'C'].includes(prev?.unit) ? prev.unit : defaults.unit,
      },
      recovered,
    };
  }
  // Random IDs distinguish actions in a live meal, not the contents of a saved menu.
  function signature(meal) {
    return JSON.stringify([
      meal.title,
      meal.settings.oven,
      meal.settings.stove,
      meal.heatMinutes || 15,
      meal.dishes.map((d) => [
        d.name,
        d.ingredients || '',
        d.sourceUrl || '',
        d.servings || '',
        d.steps.map((q) => [q.label, q.kind, q.mins, q.info || '', q.guide || '']),
      ]),
    ]);
  }
  function temperature(text, unit) {
    const value = String(text ?? '');
    return unit === 'F' ? value.replace(/(\d+(?:\.\d+)?°C) \((\d+(?:\.\d+)?°F)\)/g, '$2 ($1)') : value;
  }
  function defaultUnit(locale) {
    try {
      return ['US', 'BS', 'BZ', 'KY', 'PW'].includes(new Intl.Locale(locale).maximize().region) ? 'F' : 'C';
    } catch {
      return 'C';
    }
  }
  function alerts(plan, time, canStart, prior) {
    const current = new Set(),
      fresh = [];
    for (const step of plan.steps) {
      const type =
        step.status === 'running' && step.until <= time
          ? 'check'
          : step.status === 'waiting' && step.start <= time && canStart(step)
            ? 'start'
            : '';
      if (!type) continue;
      const key = type + ':' + step.id;
      current.add(key);
      if (!prior.has(key)) fresh.push({ type, step });
    }
    return { current, fresh };
  }
  const api = { restore, signature, temperature, defaultUnit, alerts };
  if (typeof module === 'object') module.exports = api;
  else scope.Session = api;
})(globalThis);
