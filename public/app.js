(() => {
  'use strict';
  const P = window.Planner,
    Session = window.Session,
    catalog = window.Recipes,
    $ = (s) => document.querySelector(s),
    I = window.icon;
  const main = $('#main'),
    dlg = $('#dialog'),
    topbar = $('#top');
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const G = window.Guides;
  G.applyDemos(catalog);
  const key = 'servetime:1',
    example = 'Chicken, roast potatoes and vegetables';
  const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const clock = (t) => timeFormatter.format(P.local(t));
  const shortClock = (t) =>
    timeFormatter
      .formatToParts(P.local(t))
      .filter((p) => p.type !== 'dayPeriod')
      .map((p) => p.value)
      .join('')
      .trim();
  const day = (t) =>
    P.dateVal(t) === P.dateVal(P.now())
      ? 'Today'
      : P.dateVal(t) === P.dateVal(P.nextDay(P.now()))
        ? 'Tomorrow'
        : P.local(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const when = (t) => (day(t) === 'Today' ? clock(t) : day(t) + ' · ' + clock(t));
  const duration = (n) => {
    n = Math.max(0, Math.round(n));
    return n < 60 ? n + ' min' : Math.floor(n / 60) + ' hr' + (n % 60 ? ' ' + (n % 60) + ' min' : '');
  };
  const countdown = (n) => {
    const s = Math.max(0, Math.ceil(n * 60));
    return (
      (s >= 3600 ? Math.floor(s / 3600) + ':' : '') +
      String(Math.floor(s / 60) % 60).padStart(2, '0') +
      ':' +
      String(s % 60).padStart(2, '0')
    );
  };
  const initialMeal = () => P.meal([], P.targetFor('19:00'), 'Dinner plan');
  let permanent = true,
    raw = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    permanent = false;
  }
  const { data: db, recovered } = Session.restore(raw, {
    meal: initialMeal(),
    saved: [],
    custom: [],
    sound: true,
    unit: Session.defaultUnit(navigator.language),
  });
  let pendingRecovery = recovered;
  const temp = (text) => Session.temperature(text, db.unit);
  G.setTemperature(db.unit);
  for (const dish of [db.meal, ...db.saved].flatMap((x) => x.dishes)) {
    const recipe = catalog.find((x) => x.id === dish.recipeId);
    for (const step of dish.steps)
      if (step.guide == null) step.guide = recipe?.steps.find((q) => q.label === step.label)?.guide || '';
  }
  const recipes = () => [...db.custom, ...catalog];
  const { Device, Voice, Beta } = window;
  let m = db.meal,
    composing = !m.dishes.length,
    entry = null,
    stopListening = null,
    voiceExplained = false,
    page = 'planner',
    view = m.live ? 'steps' : 'chart',
    edit = null,
    draft = null,
    importTask = null,
    closePhoto = null,
    focusSearch = '',
    undo = null;
  let timerMsg,
    lastMinute = -1,
    lock = null,
    audio = null;
  let alerted = new Set(),
    scheduleFailed = false;
  function persist() {
    db.meal = m;
    try {
      // Back up an unreadable record before the first user change. If the
      // backup cannot be written, leave the original in place.
      if (pendingRecovery) {
        localStorage.setItem(key + ':recovery:' + Date.now(), raw);
        pendingRecovery = false;
      }
      localStorage.setItem(key, JSON.stringify(db));
      permanent = true;
    } catch {
      permanent = false;
    }
  }
  function hideToast() {
    clearTimeout(timerMsg);
    $('#toast').classList.remove('visible');
  }
  function toast(text, ms = 3300) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('visible');
    clearTimeout(timerMsg);
    timerMsg = setTimeout(() => el.classList.remove('visible'), ms);
  }
  function cancelImport() {
    closePhoto?.();
    closePhoto = null;
    importTask?.abort();
    importTask = null;
  }
  function uiClose() {
    cancelImport();
    G.reset();
    if (dlg.open) dlg.close();
    document.body.classList.remove('modal');
  }
  function modal(title, body, wide = false) {
    stopListening?.();
    cancelImport();
    G.reset();
    dlg.className = wide ? 'wide' : '';
    dlg.innerHTML = `<div class="modal-head"><h2 id="modal-heading">${esc(title)}</h2>${tool('close', 'close', 'Close')}</div>${body}`;
    if (!dlg.open) dlg.showModal();
    document.body.classList.add('modal');
    dlg.scrollTop = 0;
    const focus = dlg.querySelector('[autofocus]');
    if (focus) focus.focus({ preventScroll: true });
  }
  dlg.addEventListener('close', () => {
    if (!dlg.open) {
      cancelImport();
      document.body.classList.remove('modal');
    }
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) {
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) uiClose();
    }
  });
  function button(key, label, icon = '', cls = 'btn', id = '', extra = '') {
    if (key === 'feedback' && !Beta) return '';
    return `<button type="button" class="${cls}" data-action="${key}" data-id="${esc(id)}" ${extra}>${icon ? I(icon, 18) : ''}${esc(label)}</button>`;
  }
  const tool = (key, icon, label, id = '', cls = 'iconbtn') =>
    button(key, '', icon, cls, id, `aria-label="${esc(label)}" title="${esc(label)}"`);
  const dot = (i) => `<i class="dot c${i === 'x' ? 'x' : i % 6}"></i>`;
  const kindText = { oven: 'Oven', prep: 'Prep', stove: 'Stovetop', rest: 'Rest', heat: 'Oven' };
  const img = (item, cls = '') =>
    item.photo != null
      ? `<div class="photo ${cls}" aria-hidden="true"><img draggable="false" alt="" src="assets/kitchen.avif" style="--column:${item.photo % 3};--row:${Math.floor(item.photo / 3)}"></div>`
      : `<div class="photo fallback ${cls}">${I('dish', 52)}</div>`;
  const rowTitle = (v, idx) => `<div class="dish-label">${dot(idx)}<span>${esc(v.name)}</span></div>`;
  const draftOf = (x) => {
    const a = clone(x);
    a.live = false;
    a.progress = {};
    delete a.begun;
    return a;
  };
  const signature = Session.signature;
  const isSaved = () => db.saved.some((x) => signature(x) === signature(m));
  function pageHeader() {
    const install = Device.installed() ? '' : button('install', 'Install app', 'install', 'btn newbtn');
    const voice = stopListening
      ? button('voice', 'Stop listening', 'stop', 'btn recording')
      : Voice.available
        ? button('voice', 'Voice', 'mic', 'btn newbtn')
        : '';
    const action = m.live
      ? page === 'planner'
        ? voice
        : button('resume', 'Cooking now', 'timer', 'btn mainbtn')
      : page === 'planner' && composing
        ? install
        : button('new', 'New meal', 'plus', 'btn newbtn');
    topbar.innerHTML = `<div class="wrap head"><button type="button" class="brand" data-action="planner"><img src="assets/mark.svg" alt="" width="42" height="42">ServeTime</button>
 <nav>${[
   ['planner', m.live ? 'Cooking' : 'Planner', 'planner'],
   ['recipes', 'Recipes', 'recipes'],
   ['saved', 'Saved meals', 'saved'],
   ['feedback', 'Feedback', 'feedback'],
 ]
   .map(([key, l, icon]) =>
     button(
       key,
       l,
       icon,
       'navbtn ' + (page === key ? 'current' : ''),
       '',
       page === key ? 'aria-current="page"' : '',
     ),
   )
   .join('')}</nav>
 ${action}</div>`;
  }
  class ScheduleFailure extends Error {}
  function compute(fn, ...args) {
    try {
      return fn(...args);
    } catch (cause) {
      throw new ScheduleFailure('Unable to calculate cooking times', { cause });
    }
  }
  const schedule = (...args) => compute(P.schedule, ...args);
  function guard(fn) {
    return (...args) => {
      try {
        return fn(...args);
      } catch (error) {
        if (!(error instanceof ScheduleFailure)) throw error;
        scheduleFailed = true;
        uiClose();
        pageHeader();
        const timers = m.dishes
          .flatMap((d) => d.steps)
          .concat({ id: 'heat', label: 'Preheat oven' })
          .map((step) => {
            const progress = m.progress[step.id];
            if (!progress || progress.done != null) return '';
            return `<p>${esc(step.label)} · <strong data-until="${progress.until}">${countdown(progress.until - P.now())}</strong></p>`;
          })
          .join('');
        main.innerHTML = `<section class="empty" role="alert"><h2>Couldn’t update the cooking schedule</h2>
          <p>Your meal is still here. Try again to resume scheduling and alerts.</p>${timers}
          <div class="actions">${button('retry-plan', 'Retry schedule', 'refresh', 'btn mainbtn')}
          ${m.live ? button('end', 'End cooking') : button('new', 'New meal')}</div></section>`;
      }
    };
  }
  function render() {
    scheduleFailed = false;
    pageHeader();
    lastMinute = Math.floor(P.now());
    if (page === 'recipes') main.innerHTML = libraryPage();
    else if (page === 'saved') main.innerHTML = savedPage();
    else if (composing) main.innerHTML = composePage();
    else main.innerHTML = planner();
    if (pendingRecovery)
      main.insertAdjacentHTML(
        'afterbegin',
        '<p class="notice storage-warning">Some of your saved data was unreadable. The original is preserved on this device.</p>',
      );
    if (!permanent)
      main.insertAdjacentHTML(
        'afterbegin',
        '<p class="notice storage-warning">Browser storage is unavailable. Changes will last for this session only.</p>',
      );
    observeLanes();
    if (m.live) tick();
  }
  function update(msg, close = true) {
    if (close) uiClose();
    persist();
    render();
    if (msg) toast(msg);
  }
  function navigate(p) {
    stopListening?.();
    hideToast();
    uiClose();
    page = p;
    focusSearch = '';
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function setMeal(x, msg) {
    Beta?.track('plan');
    stopListening?.();
    composing = false;
    entry = null;
    m = x;
    page = 'planner';
    view = 'chart';
    undo = null;
    alerted.clear();
    window.scrollTo(0, 0);
    update(msg);
  }
  function whenChanged(oldS, s) {
    if (s.complete) return 'All dishes are ready.';
    if (oldS.finish !== s.finish)
      return 'Dinner is now planned for ' + when(s.finish) + '. Remaining steps have moved.';
    if (s.start !== oldS.start && !m.live)
      return 'Start at ' + when(s.start) + ' to serve at ' + clock(s.finish) + '.';
    return 'Schedule updated. Dinner stays at ' + clock(s.finish) + '.';
  }
  function hero(s) {
    let live = m.live;
    const title =
      day(m.target) === 'Tomorrow' && m.title === 'Tonight’s dinner' ? 'Tomorrow’s dinner' : m.title;
    return `<div class="meal-head ${live ? 'cooking-head' + (s.finish === m.target && !s.complete ? ' on-time' : '') : 'plan-head'}"><div class="lead">
 <div class="title-line"><h1>${esc(title)}</h1>${live ? '' : tool('name', 'pencil', 'Rename meal')}</div>
 <div class="summary">
 <button class="serve-at" data-action="time">${I('clock', 18)}<span>${s.slip > 0 ? 'Target' : 'Serve at'} <strong>${esc(when(m.target))}</strong></span>${I('down', 15)}</button>
 <span class="sep"></span><span class="stat">${I('timer', 18)}<span>${live ? (s.complete ? 'Ready at' : 'Ready by') : 'Start at'} <strong>${esc(when(live ? s.finish : s.start))}</strong></span></span>
 <span class="sep"></span><span class="stat">${I('utensils', 17)}${m.dishes.length} dish${m.dishes.length === 1 ? '' : 'es'}</span>
 </div></div>
 <div class="actions">${live ? `${tool('sound', db.sound ? 'bell' : 'bellOff', db.sound ? 'Mute timer sounds' : 'Enable timer sounds', '', 'iconbtn bordered')}${button('end', s.complete ? 'Finish' : 'End', s.complete ? 'check' : 'stop', s.complete ? 'btn mainbtn' : 'btn', '', 'aria-label="' + (s.complete ? 'Finish meal' : 'End cooking') + '"')}` : `${tool('save', 'saved', isSaved() ? 'Saved meal' : 'Save meal', '', 'iconbtn bordered ' + (isSaved() ? 'filled' : ''))}${button('add', 'Add dish', 'plus', 'btn addbtn')}${button('begin', 'Start cooking', 'play', 'btn mainbtn')}`}</div>
 </div>`;
  }
  function planner(s = schedule(m)) {
    let note = '';
    if (m.live && s.slip > 0 && !s.complete)
      note = `<div class="notice late">${I('clock')}<span><b>New serving time · ${when(s.finish)}</b> &nbsp;${duration(s.slip)} later than planned. Started steps keep their timers.</span></div>`;
    else if (!m.live && s.start < Math.floor(P.now()))
      note = `<div class="notice late">${I('clock')}<span>The planned start has passed. Start now to finish around <b>${when(Math.floor(P.now()) + s.finish - s.start)}</b>.</span>${button('time', 'Change time', '', 'textbtn')}</div>`;
    if (!s.complete && s.steps.some((q) => q.byRecipe))
      note += `<div class="notice staggered">${I('oven')}<span>Use the oven temperature in the imported recipe. Check that all dishes sharing the oven need the same setting.</span></div>`;
    const early = m.dishes.flatMap((dish, di) => {
      const end = s.steps.find((q) => q.di === di && q.si === dish.steps.length - 1)?.end;
      return s.finish - end >= 5 ? [esc(dish.name) + ' at ' + clock(end)] : [];
    });
    if (early.length && !s.complete)
      note += `<div class="notice staggered">${I('info')}<span><b>Finishing early</b> · ${early.join(' · ')}. Plan to <a href="https://www.fda.gov/food/buy-store-serve-safe-food/serving-safe-buffets" rel="noopener" target="_blank">hold hot dishes at ${temp('60°C (140°F)')} or above</a> until serving.</span></div>`;
    return `${hero(s)}${note}${m.live ? liveSection(s) : `<section class="cards" aria-label="Dishes on this menu">${m.dishes.map((d, i) => dishCard(d, i, s)).join('')}</section>`}
 <section class="timeline-panel"><div class="panel-top"><h2>Cooking timeline</h2>
 <div class="panel-tools"><div class="switch" aria-label="Schedule view">${[
   ['chart', 'Timeline', 'timeline'],
   ['steps', 'Steps', 'list'],
 ]
   .map(([k, l, ic]) =>
     button(
       k,
       l,
       ic,
       'seg ' + (view === k ? 'chosen' : ''),
       '',
       'aria-label="' + l + '" aria-pressed="' + (view === k) + '"',
     ),
   )
   .join('')}</div>
 ${m.live ? '' : tool('settings', 'tune', 'Kitchen settings', '', 'iconbtn kitchen-btn')}</div></div>
 ${view === 'chart' ? chart(s) : steps(s)}</section>
 <div class="bottom-actions">${m.live ? '<span>Keep this page open for timer sounds. Your progress is saved on this device.</span>' : `<span>${I('info', 16)} Select a step to watch a demo or adjust its timing.</span>${button('settings', 'Kitchen settings', 'tune', 'textbtn')}`}</div>`;
  }
  function dishCard(d, i, s) {
    const st = s.steps.find((t) => t.di === i);
    return `<article class="dish-card c${i % 6}"><button type="button" data-action="dish" data-id="${i}" class="dish-open" aria-label="View ${esc(d.name)}">${img(d)}
 <div class="caption"><div class="dish-label">${dot(i)}<span>${esc(d.name)}</span></div>
 <div class="cardmeta">${I('clock', 15)} ${duration(P.duration(d))}<i></i>${st ? 'Start ' + clock(st.start) : 'Timing unavailable'}</div></div></button>
 ${tool('options', 'dots', 'Options for ' + d.name, i, 'iconbtn more')}</article>`;
  }
  // Keep the colored bars proportional while giving short steps a larger,
  // non-overlapping touch area. Reserve space for each remaining control.
  function sizeLane(lane) {
    const bars = [...lane.querySelectorAll('.bar')];
    const width = lane.getBoundingClientRect().width;
    const min = Math.min(44, width / bars.length);
    let edge = 0;
    bars.forEach((bar, i) => {
      const x = (width * Number(bar.dataset.left)) / 100;
      const w = (width * Number(bar.dataset.width)) / 100;
      const limit = width - min * (bars.length - i - 1);
      const left = Math.max(edge, Math.min(x - Math.max(0, min - w) / 2, limit - min));
      edge = Math.min(limit, Math.max(left + min, x + w));
      bar.style.left = left + 'px';
      bar.style.width = edge - left + 'px';
      bar.firstElementChild.style.left = x - left + 'px';
      bar.firstElementChild.style.width = w + 'px';
    });
  }
  const laneObserver = new ResizeObserver((entries) => entries.forEach((entry) => sizeLane(entry.target)));
  function observeLanes() {
    laneObserver.disconnect();
    main.querySelectorAll('.lane').forEach((lane) => {
      sizeLane(lane);
      laneObserver.observe(lane);
    });
  }
  function chart(s) {
    const total = Math.max(1, s.finish - s.start);
    let gap =
      [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440].find((x) => x >= total / 6) ||
      Math.ceil(total / 6);
    const ticks = [],
      pct = (t) => (100 * (t - s.start)) / total;
    let t = (Math.floor(s.start / gap) + 1) * gap;
    for (; t < s.finish; t += gap) {
      if (pct(t) > 12 && pct(t) < 87) ticks.push(t);
    }
    const active = m.live && !s.complete && P.now() >= s.start && P.now() < s.finish;
    const heat = s.steps.find((q) => q.id === 'heat');
    const minWidth = Math.max(...m.dishes.map((d) => d.steps.length)) * 44;
    return `<div class="chart" style="--step-space:${minWidth}px">
 <div class="axis"><span class="axis-title">DISH</span><div class="scale"><span class="first">${clock(s.start)}</span>${ticks.map((v, i) => `<span class="tick tick-${i} ${pct(v) > 72 || pct(v) < 23 ? 'edge' : ''}" style="left:${pct(v)}%">${shortClock(v)}</span>`).join('')}<span class="last">${I('flag', 14)}${clock(s.finish)}</span></div></div>
 <div class="chart-content"><div class="grid-lines">${ticks.map((v, i) => `<i class="tick-${i} ${pct(v) > 72 || pct(v) < 23 ? 'edge' : ''}" style="left:${pct(v)}%"></i>`).join('')}${active ? `<b style="left:${pct(P.now())}%"></b>` : ''}</div>
 ${m.dishes
   .map((d, i) => {
     const lane = s.steps.filter((q) => q.di === i);
     return `<div class="track c${i % 6}"><button data-action="dish" data-id="${i}" class="lane-label">${rowTitle(d, i)}</button><div class="lane">
   ${lane
     .map((q) => {
       const span = Math.max(0, q.end - q.start),
         w = (span / total) * 100;
       const caption = q.short || kindText[q.kind],
         desc = q.label + ' · ' + clock(q.start) + ' – ' + clock(q.end);
       return `<button type="button" class="bar" data-action="step" data-id="${q.id}" data-left="${pct(q.start)}" data-width="${w}" aria-label="${esc(d.name + ' · ' + desc)}" title="${esc(desc)}"><span class="bar-face ${q.kind} ${q.status}"><span>${esc(caption)}${w >= 25 ? `<small> · ${duration(span)}</small>` : ''}</span>${I(q.kind, 15)}</span></button>`;
     })
     .join('')}</div></div>`;
   })
   .join('')}</div></div>
 <div class="chart-foot">${heat ? `<button class="heat-link" data-action="step" data-id="heat">${I('oven', 19)}<span>Preheat oven${heat.byRecipe ? ' as directed' : ' to <b>' + (db.unit === 'F' ? '400°F' : '200°C') + '</b>'} at <b>${clock(heat.start)}</b></span></button>` : `<span>${I('clock', 18)} Start at <b>${clock(s.start)}</b></span>`}<span class="total">${I('timer', 17)} ${duration(total)} total</span></div>`;
  }
  function guideButton(q, mode = 'guide') {
    const code = G.nameOf(q);
    return code
      ? button(mode, 'Watch step', 'play', 'textbtn watch-btn', mode === 'guide' ? code : q.id)
      : '';
  }
  function steps(s) {
    return `<div class="steps-list">${s.steps
      .map(
        (q) => `<button class="task-row c${q.di < 0 ? 'x' : q.di % 6}" data-action="step" data-id="${q.id}">
 <time>${clock(q.start)}</time><span class="route">${q.status === 'done' ? I('checkcircle', 19) : '<i class="dot"></i>'}</span>
 <span class="task-content"><strong>${esc(q.label)}</strong><small>${esc(q.dish)} · ${duration(q.mins)}${q.status === 'running' ? ' · In progress' : q.status === 'done' ? ' · Done' : ''}</small>${G.nameOf(q) ? '<span class="watch-label">' + I('play', 12) + ' Watch step</span>' : ''}</span><span class="task-note">${esc(temp(q.info))}</span>
 </button>`,
      )
      .join(
        '',
      )}<div class="task-row done-row"><time>${clock(s.finish)}</time><span class="route">${I('flag', 18)}</span><b>Serve the meal</b></div></div>`;
  }
  function liveSection(s) {
    if (s.complete)
      return `<section class="live-finish">${I('checkcircle', 32)}<div><h2>Ready to serve</h2><p>All ${m.dishes.length} ${m.dishes.length === 1 ? 'dish is' : 'dishes are'} finished. Enjoy your meal!</p>${button('feedback', 'How did it go?', 'feedback', 'textbtn')}</div>${undo ? button('undo', 'Undo last step', 'refresh', 'btn') : ''}</section>`;
    const running = s.steps.filter((q) => q.status === 'running');
    const pending = s.steps.filter((q) => q.status === 'waiting' && !P.canStart(m, q, s));
    const first = pending[0];
    const ready = pending.filter((q) => q.start <= Math.floor(P.now()) || q.start === first?.start);
    const group = (title, items, allowUndo) =>
      items.length
        ? `<section class="active-steps"><div class="active-title"><h2>${title}</h2>${allowUndo && undo ? button('undo', 'Undo change', 'refresh', 'textbtn') : ''}</div><div class="live-grid">
 ${items
   .map((q) => {
     const on = q.status === 'running';
     return `<article class="live-card c${q.di < 0 ? 'x' : q.di % 6}"><div class="live-line">${rowTitle({ name: q.dish }, q.di < 0 ? 'x' : q.di)}<strong ${on ? 'data-until="' + q.until + '"' : ''}>${on ? countdown(q.until - P.now()) : clock(q.start)}</strong></div>
  <div class="cue"><h3>${esc(q.label)}</h3>${guideButton(q, 'step')}</div><p>${esc(temp(q.info))}</p><div class="actions">
  ${on ? button('delay', '+5 min', '', 'btn', q.id) + button('finish', 'Done', 'check', 'btn mainbtn', q.id) : button('run', q.start > Math.floor(P.now()) ? 'Start early' : 'Start step', 'play', 'btn mainbtn', q.id)}
  ${tool('step', 'dots', 'Timing options for ' + q.label, q.id)}</div></article>`;
   })
   .join('')}</div></section>`
        : '';
    return group('Cooking now', running, true) + group('Up next', ready, !running.length);
  }
  function libraryPage() {
    return `<div class="meal-head"><div class="lead"><h1>Recipes</h1><p>Choose a dish for the planner or save your own timed steps.</p></div><div class="actions library-actions">${button('import-url', 'Import URL', 'link', 'btn mainbtn', 'library')}${button('create-recipe', 'New recipe', 'plus', 'btn')}</div></div><div class="search">${I('search', 19)}<input aria-label="Search recipes" placeholder="Search recipes" type="search" id="search" value="${esc(focusSearch)}"></div>
 <section class="cards library" id="library">${libraryCards()}</section>`;
  }
  function libraryCards() {
    return (
      recipes()
        .filter((d) => d.name.toLowerCase().includes(focusSearch.toLowerCase()))
        .map(
          (d) =>
            `<article class="dish-card"><button class="dish-open" data-action="recipe" data-id="${d.id}">${img(d)}<div class="caption"><div class="dish-label">${esc(d.name)}</div><div class="cardmeta">${I('clock', 16)} ${duration(P.duration(d))}<i></i>${db.custom.includes(d) ? '<strong class="custom-tag">Custom</strong>' : d.steps.length + ' steps'}</div></div></button>${m.live ? '' : tool('include', 'plus', 'Add ' + d.name + ' to meal', d.id, 'iconbtn more')}</article>`,
        )
        .join('') || '<p class="empty-note">No recipes found. Try a different name or create a recipe.</p>'
    );
  }
  function savedPage() {
    return `<div class="meal-head"><div class="lead"><h1>Saved meals</h1><p>Keep a menu and its timings on this device.</p></div>${m.live || !m.dishes.length ? '' : button('save', 'Save current meal', 'saved', 'btn mainbtn')}</div>
 <section class="saved-list">${db.saved.length ? db.saved.map((s) => `<article class="saved-card">${img(s.dishes[0])}<div class="saved-info"><h3>${esc(s.title)}</h3><p>${esc(s.dishes.map((d) => d.name).join(' · '))}</p><small>${duration(s.target - schedule(s).start)} · Serve at ${clock(s.target)}</small></div><div class="actions">${button('load', 'Use meal', '', 'btn', s.saveId)}${tool('delete-plan', 'trash', 'Delete ' + s.title, s.saveId)}</div></article>`).join('') : `<div class="empty">${I('saved', 33)}<h2>No saved meals yet</h2><p>Use the bookmark in your planner to keep a meal for next time.</p>${button('planner', 'Back to planner', '', 'btn mainbtn')}</div>`}</section>`;
  }

  function footer(label, cancel = 'Cancel') {
    return `<div class="form-actions">${button('close', cancel, '', 'btn')}<button type="submit" class="btn mainbtn">${esc(label)}</button></div>`;
  }
  const errorBox = '<p id="error" class="error" role="alert" hidden></p>';
  function error(text) {
    const e = dlg.open ? $('#error') : $('#home-error');
    if (e) {
      e.textContent = text;
      e.hidden = false;
      e.scrollIntoView({ block: 'nearest' });
    } else toast(text);
  }
  function form(title, kind, fields, label, wide = false) {
    modal(title, `<form id="form" data-form="${kind}">${fields}${errorBox}${footer(label)}</form>`, wide);
  }
  const menus = [
    { name: 'Salmon, rice and salad', ids: [3, 4, 7] },
    { name: 'Steak, mushrooms and potatoes', ids: [6, 8, 1] },
    { name: 'Tomato pasta and salad', ids: [5, 7] },
  ];
  function newMeal() {
    if (m.live) return;
    if (!composing) entry = null;
    draft = null;
    composing = true;
    navigate('planner');
  }
  function configuredMeal(dishes, target, title) {
    const plan = P.meal(dishes, target, title, m.settings);
    if (m.heatMinutes) plan.heatMinutes = m.heatMinutes;
    return plan;
  }
  function addToMeal(rec) {
    if (composing) {
      Beta?.track('plan');
      const t = entry && P.at(entry.date, entry.time);
      m = configuredMeal([], t && t >= Math.floor(P.now()) ? t : P.targetFor('19:00'), 'Dinner plan');
      composing = false;
      entry = null;
      undo = null;
    }
    m.dishes.push(P.portion(rec));
    page = 'planner';
  }
  function composePage() {
    entry ??= { text: m.dishes.length ? '' : example, date: P.dateVal(P.targetFor('19:00')), time: '19:00' };
    return `<section class="composer">
    <div class="supper"><img src="assets/supper.avif" fetchpriority="high" alt="Lemon chicken, crisp roast potatoes and seasonal vegetables"></div>
    <div class="composer-copy">
      ${m.dishes.length ? button('return-plan', 'Back to ' + m.title, 'back', 'textbtn return-plan') : ''}
      <h1>What’s for dinner?</h1>
      <p>Set a serving time. We’ll tell you when to start each dish so they’re ready together.</p>
      <form data-form="describe" id="compose">
        <div class="input-head"><label for="prompt">Your dishes</label><div class="menu-tools">${button('scan-menu', 'Scan menu', 'camera', 'textbtn')}
${button('import-url', 'Recipe URL', 'link', 'textbtn', 'both', 'aria-label="Import recipe URL"')}</div></div>
        <div class="dish-entry"><textarea id="prompt" name="dishes" rows="2" maxlength="650" placeholder="e.g. ${example}" required>${esc(entry.text)}</textarea>
        ${Voice.available ? tool('voice', 'mic', 'Describe your meal by voice', '', 'iconbtn dictate') : ''}</div>
        <div class="field-pair">
          <label class="field">Serve on<input id="serve-date" type="date" value="${entry.date}" min="${P.dateVal(P.now())}" required></label>
          <label class="field">Serve at<input type="time" id="serve-time" value="${entry.time}" required></label>
        </div>
        <p id="home-error" class="error" role="alert" hidden></p>
        <button type="submit" class="btn mainbtn">Plan my cooking ${I('arrow', 21)}</button>
      </form>
    </div>
    </section>
    <section class="ideas" aria-labelledby="idea-label">
      <div><h2 id="idea-label">Dinner ideas</h2>${button('recipes', 'All recipes', 'arrow', 'textbtn')}</div>
      <div class="menus">${menus
        .map(({ name, ids }, i) => {
          const plan = schedule(
            configuredMeal(
              ids.map((idx) => P.portion(catalog[idx])),
              P.targetFor('19:00'),
              '',
            ),
          );
          return `<button type="button" class="meal-option" data-action="example" data-id="${i}">${img(catalog[ids[0]])}<span><b>${name}</b><small>${I('clock', 15)} ${duration(plan.finish - plan.start)}<i></i>${ids.length} dishes</small></span></button>`;
        })
        .join('')}</div>
    </section>`;
  }
  function scanMenu() {
    if (m.live || !composing) return;
    rememberInput();
    closePhoto = window.MenuPhoto.show({
      dialog: dlg,
      modal,
      icon: I,
      clock: P,
      recipes: recipes(),
      entry,
      confirm: guard((labels, date, time) => {
        uiClose();
        $('#prompt').value = labels.join(', ');
        $('#serve-date').value = date;
        $('#serve-time').value = time;
        rememberInput();
        entry.photoLines = labels;
        entry.dateTouched = true;
        $('#compose').requestSubmit();
      }),
    });
  }
  function newInput() {
    delete entry.photoLines;
    const result = P.interpret($('#prompt').value, recipes());
    if (result.time) $('#serve-time').value = result.time;
    if (result.tomorrow) $('#serve-date').value = P.dateVal(P.nextDay(P.now()));
    else if (result.time && !entry.dateTouched) $('#serve-date').value = P.dateVal(P.targetFor(result.time));
    rememberInput();
  }
  function rememberInput() {
    entry.text = $('#prompt').value;
    entry.date = $('#serve-date').value;
    entry.time = $('#serve-time').value;
    $('#home-error').hidden = true;
  }
  async function installApp() {
    if (await Device.prompt()) return;
    modal(
      'Add ServeTime to your phone',
      `<div class="installation">
      <h3>iPhone or iPad</h3><p>Open this page in Safari, tap Share, choose Add to Home Screen, then tap Add.</p>
      <h3>Android</h3><p>Open this page in Chrome. In the menu, choose Add to Home screen or Install app.</p>
      <p class="helper">${Device.offlineReady() ? 'Ready for offline cooking in this browser.' : 'Open the app online before using it offline.'} Meals stay in the browser or installed app where you saved them.</p>
      <div class="form-actions">${button('close', 'Got it', 'check', 'btn mainbtn')}</div></div>`,
    );
  }
  function voiceToggle() {
    if (stopListening) {
      stopListening();
      return toast('Listening stopped.');
    }
    if (!Voice.available) return;
    if (m.live && !schedule(m).steps.some((q) => q.status === 'running'))
      return toast('Start a timer before adding time by voice.');
    if (voiceExplained === (m.live ? 'timers' : 'describe')) return listen();
    modal(
      m.live ? 'Adjust timers by voice' : 'Describe your meal',
      `<p>${m.live ? 'Say “Give the chicken another five minutes.” Only a running timer can change. Say the dish name when several timers are on. Tap Stop listening to turn off the microphone.' : 'Try “Chicken, roast potatoes and vegetables at 7 PM.” You can check the details before planning.'}</p>
      <p class="helper">Your browser may send audio to its speech service. ServeTime does not save audio.</p>
      <div class="form-actions">${button('close', 'Cancel')}${button('listen', 'Start listening', 'mic', 'btn mainbtn')}</div>`,
    );
  }
  function micState() {
    pageHeader();
    const mic = $('.dictate');
    if (mic) {
      mic.classList.toggle('recording', !!stopListening);
      mic.innerHTML = I(stopListening ? 'stop' : 'mic', 20);
      mic.title = stopListening ? 'Stop listening' : 'Describe your meal by voice';
      mic.setAttribute('aria-label', mic.title);
    }
  }
  function listen() {
    uiClose();
    voiceExplained = m.live ? 'timers' : 'describe';
    try {
      stopListening = Voice.listen(
        m.live,
        guard((text) => {
          if (!m.live && $('#prompt')) {
            $('#prompt').value = Voice.mealText(text.slice(0, 650), P, recipes()).slice(0, 650);
            newInput();
            return toast('Check the dishes and serving time.');
          }
          if (!m.live || page !== 'planner' || document.hidden) return;
          const running = schedule(m).steps.filter((q) => q.status === 'running');
          const command = Voice.parseDelay(text, running, recipes());
          if (!command) return toast('No change. Try “Add five minutes to the chicken.”');
          const dish = running.find((q) => q.id === command.id).dish;
          cookAction('delay', command.id, command.minutes);
          toast(`${dish} +${command.minutes} min · Ready by ${when(schedule(m).finish)}`);
        }),
        (message) => {
          stopListening = null;
          micState();
          if (message) toast(message);
        },
      );
      micState();
      toast(m.live ? 'Listening · Say “Add five minutes to the chicken.”' : 'Listening for your meal…');
    } catch {
      stopListening = null;
      micState();
      toast('Voice is unavailable. Use the on-screen controls.');
    }
  }
  function timeFields(t) {
    return `<div class="field-pair"><label class="field">Serve on<input type="date" id="date" value="${P.dateVal(t)}" required></label><label class="field">Serve at<input type="time" id="time" value="${P.timeVal(t)}" required></label></div>`;
  }
  function dishUnknown() {
    form(
      'Set cooking times',
      'unknown',
      `<p>These dishes need timings. Set the minutes and cooking method for each one.</p>${draft.entries.map((e, i) => (e.recipe ? '' : `<fieldset class="unknown"><legend>${esc(e.label)}</legend><div class="mini-fields"><label class="field">Prep (min)<input id="p${i}" type="number" value="5" min="0" max="720" required></label><label class="field">Cook (min)<input id="c${i}" type="number" min="1" max="720" required placeholder="Minutes"></label><label class="field">Method<select id="k${i}">${methodOptions('stove')}</select></label></div></fieldset>`)).join('')}<p class="helper">The oven is shared at ${temp('200°C (400°F)')}. Use your own recipe for temperature and doneness checks.</p>`,
      'Create plan',
    );
  }
  const fromUnknown = (e, i) => {
    const n = Number($('#p' + i).value),
      mins = Number($('#c' + i).value),
      kind = $('#k' + i).value;
    const label = e.label[0].toUpperCase() + e.label.slice(1);
    const steps = n
      ? [
          {
            label: 'Prepare ' + e.label,
            short: 'Prep',
            kind: 'prep',
            mins: n,
            info: 'Prepare the ingredients according to your recipe.',
          },
        ]
      : [];
    const action = { oven: 'Bake', stove: 'Cook', prep: 'Make', rest: 'Rest' }[kind];
    steps.push({
      kind,
      label: action + ' ' + e.label,
      short: action,
      mins,
      info: 'Use your recipe and check that the dish is ready before serving.',
    });
    return { name: label, id: P.uid(), steps, photo: null, ingredients: '' };
  };
  function buildDraft() {
    const dishes = draft.entries.map((e, i) => P.portion(e.recipe || fromUnknown(e, i)));
    const title =
      P.local(draft.target).getHours() < 11
        ? 'Breakfast'
        : P.local(draft.target).getHours() < 16
          ? 'Lunch'
          : day(draft.target) === 'Today'
            ? 'Tonight’s dinner'
            : 'Dinner plan';
    setMeal(
      configuredMeal(dishes, draft.target, title),
      draft.servings
        ? 'Planning for ' + draft.servings + '. Check portions in each recipe. Quantities are unchanged.'
        : '',
    );
    draft = null;
  }
  function picker() {
    if (m.live) return;
    modal(
      'Add a dish',
      `<p>Choose a recipe, import a link or enter your own steps.</p>
 <div class="pick-list">${recipes()
   .map(
     (d) =>
       `<button class="pick" data-action="include" data-id="${d.id}">${img(d)}<span><b>${esc(d.name)}</b><small>${duration(P.duration(d))} · ${d.steps.length} steps</small></span>${I('plus', 18)}</button>`,
   )
   .join('')}</div>
 <div class="form-actions import-options">${button('import-url', 'Import URL', 'link', 'btn mainbtn', 'both')}${button('own', 'Custom dish', 'plus', 'btn')}</div>`,
    );
  }
  function publicUrl(raw) {
    try {
      let text = raw.trim();
      if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
      const url = new URL(text);
      if (url.protocol === 'http:') url.protocol = 'https:';
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) ||
        /(?:^|\.)(?:localhost|local|internal|localdomain|test|lan|home|invalid|onion|intranet|arpa)$/.test(
          url.hostname,
        )
      )
        return '';
      url.hash = '';
      return url.href;
    } catch {
      return '';
    }
  }
  function sourceLine(d) {
    const source = d.sourceUrl && publicUrl(d.sourceUrl);
    if (!source) return '';
    return `<div class="recipe-source"><a href="${esc(source)}" rel="noopener noreferrer" target="_blank">${I('link', 16)}${esc(new URL(source).hostname.replace(/^www\./, ''))}</a>${d.servings ? '<span>Yield · ' + esc(d.servings) + '</span>' : ''}</div>`;
  }
  function importForm(mode) {
    if (!navigator.onLine) {
      toast('Recipe links need internet. You can enter the steps offline.');
      return editor(mode === 'both' ? 'both' : 'library');
    }
    form(
      'Import recipe from URL',
      'import',
      `<p>Paste a public recipe link to bring in ingredients, steps and timings. You can edit everything before saving.</p>
      <label class="field">Recipe URL<input type="text" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" id="recipe-url" required autofocus maxlength="2048" placeholder="https://…" /></label>
      <input type="hidden" id="import-mode" value="${mode === 'both' ? 'both' : 'library'}">
      <div id="import-status" role="status" aria-live="polite"></div>
      <p class="helper" id="import-hint">Use the original recipe page. Private links and social posts may not work.</p>
      <div id="manual-import" hidden>${button('manual-import', 'Enter recipe manually', 'pencil', 'textbtn')}</div>`,
      'Import recipe',
    );
  }
  function manualImport() {
    const sourceUrl = publicUrl($('#recipe-url').value);
    editor(
      $('#import-mode').value,
      { id: P.uid(), name: '', ingredients: '', photo: null, sourceUrl, steps: [defaultStep()] },
      null,
      'manual',
    );
  }
  async function importURL(formNode) {
    if (importTask) return;
    const input = $('#recipe-url'),
      sourceUrl = publicUrl(input.value);
    const mode = $('#import-mode').value,
      submit = formNode.querySelector('[type=submit]');
    const hint = $('#import-hint'),
      status = $('#import-status'),
      manual = $('#manual-import');
    $('#error').hidden = true;
    if (!sourceUrl) {
      input.focus();
      return error('Enter a public recipe link, such as https://example.com/recipe.');
    }
    const task = new AbortController();
    importTask = task;
    input.readOnly = true;
    submit.disabled = true;
    submit.textContent = 'Importing…';
    status.innerHTML = '<span class="import-busy">Reading the recipe…</span>';
    hint.hidden = manual.hidden = true;
    const timeout = setTimeout(() => task.abort(), 18000);
    try {
      if (location.protocol === 'file:')
        throw new Error('Open the hosted app or run the local server to import links.');
      const response = await fetch('/api/recipes/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: sourceUrl }),
        signal: task.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.steps?.length)
        throw new Error(result?.error || 'This link could not be imported. Try the original recipe page.');
      if (!dlg.open || task !== importTask || !formNode.isConnected) return;
      const src = {
        id: P.uid(),
        name: result.name,
        sourceUrl: publicUrl(result.sourceUrl) || sourceUrl,
        servings: result.servings,
        ingredients: result.ingredients,
        photo: null,
        steps: result.steps.map((s) => ({ ...s, id: P.uid(), short: kindText[s.kind] })),
      };
      editor(mode, src, null, result);
    } catch (e) {
      if (!dlg.open || task !== importTask || !formNode.isConnected) return;
      input.readOnly = false;
      submit.disabled = false;
      submit.textContent = 'Try again';
      status.textContent = '';
      manual.hidden = false;
      error(
        task.signal.aborted
          ? 'The website took too long to respond. Try again.'
          : e instanceof TypeError
            ? 'Could not connect. Check your internet connection and try again.'
            : e.message,
      );
    } finally {
      clearTimeout(timeout);
      if (task === importTask) importTask = null;
    }
  }
  function importSummary(src, data) {
    const facts = [
      ['Prep', data.prep],
      ['Cook', data.cook],
      ['Total', data.total],
    ]
      .filter(([, n]) => n)
      .map(([label, n]) => label + ' ' + duration(n));
    const duplicate = db.custom.find((r) => r.sourceUrl === src.sourceUrl);
    return `<div class="import-review">
      ${sourceLine(src)}
      ${facts.length ? '<div class="source-times">' + facts.join(' · ') + '</div>' : ''}
      <p class="helper">Review the suggested minutes and methods. Check temperatures against the original recipe.</p>
      ${duplicate ? '<p class="helper">Already saved as “' + esc(duplicate.name) + '”. Saving again creates a copy.</p>' : ''}
      </div>`;
  }
  function reviewTiming() {
    const note = $('#timing-note');
    if (!note) return;
    const fields = [...dlg.querySelectorAll('.step-min')];
    const missing = fields.filter((input) => !Number(input.value)).length;
    const total = fields.reduce((n, input) => n + Number(input.value), 0);
    const published = Number(note.dataset.total);
    note.hidden = !missing && (!published || total === published);
    note.textContent = missing
      ? `Add minutes for ${missing} untimed step${missing === 1 ? '' : 's'} before saving.`
      : `The steps add up to ${duration(total)}. The website lists ${duration(published)}. Check for optional steps or overlapping times.`;
  }
  function details(d, i = null) {
    const isPlan = i !== null;
    const s = schedule(m);
    const list = isPlan ? s.steps.filter((a) => a.di === i) : d.steps;
    modal(
      d.name,
      `${img(d, 'feature')}<div class="submeta">${I('clock', 18)} ${duration(P.duration(d))} · ${d.steps.length} steps${isPlan && list.length ? ' · Start ' + when(list[0].start) : ''}</div>
 ${sourceLine(d)}
 ${d.ingredients ? `<details><summary>Ingredients</summary><p class="lines">${esc(d.ingredients)}</p></details>` : ''}
 <div class="instructions">${list.map((q) => `<div><div class="instruction-title"><h3>${esc(q.label)}</h3><span>${isPlan ? clock(q.start) + ' · ' : ''}${duration(q.mins)}</span></div><p>${esc(temp(q.info))}</p>${guideButton(q)}</div>`).join('')}</div>
 <div class="form-actions">${!m.live ? (isPlan ? button('edit', 'Edit dish', 'pencil', 'btn', i) + button('close', 'Done', 'check', 'btn mainbtn') : button('edit-recipe', db.custom.some((r) => r.id === d.id) ? 'Edit recipe' : 'Customize', 'pencil', 'btn', d.id) + button('include', 'Add to meal', 'plus', 'btn mainbtn', d.id)) : button('close', 'Close', '', 'btn mainbtn')}</div>`,
    );
  }
  function selectTime() {
    form(
      'Serving time',
      'time',
      timeFields(m.target) +
        '<p class="helper">' +
        (m.live
          ? 'Steps already started will keep their timers.'
          : 'All dishes will be scheduled backward from this time.') +
        '</p>',
      'Update schedule',
    );
  }
  function setupKitchen() {
    form(
      'Kitchen settings',
      'kitchen',
      `<div class="field-pair">${[
        ['oven', 'Oven racks'],
        ['stove', 'Burners'],
      ]
        .map(
          ([k, label]) =>
            `<label class="field">${label}<select id="${k}">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === m.settings[k] ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`,
        )
        .join('')}</div>
 <label class="field">Temperature display<select id="unit"><option value="C" ${db.unit === 'C' ? 'selected' : ''}>Celsius (°C)</option><option value="F" ${db.unit === 'F' ? 'selected' : ''}>Fahrenheit (°F)</option></select></label>
 <label class="field">Preheating time (minutes)<input id="warm" type="number" required min="1" max="120" value="${m.heatMinutes || 15}"></label>
 <p class="helper">ServeTime schedules one hands-on prep step at a time. Oven dishes use one rack each. Check the temperatures before sharing the oven. Stovetop steps use one burner each.</p>
 <p class="helper">Times are estimates. Check doneness with a food thermometer. <a href="https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures" target="_blank" rel="noopener">Temperature guide</a></p>`,
      'Apply settings',
    );
  }
  function options(i) {
    const d = m.dishes[i];
    modal(
      d.name,
      `<div class="option-list">${button('dish', 'View recipe', 'recipes', 'option', i)}${button('edit', 'Edit steps and timing', 'pencil', 'option', i)}
 ${button('store-dish', 'Save to my recipes', 'saved', 'option', i)}
 ${m.dishes.length > 1 ? button('remove', 'Remove from meal', 'trash', 'option danger', i) : '<p class="helper">A meal needs at least one dish.</p>'}</div>`,
    );
  }
  function methodOptions(k) {
    return [
      ['prep', 'Hands-on prep'],
      ['oven', 'Oven'],
      ['stove', 'Stovetop'],
      ['rest', 'Rest / wait'],
    ]
      .map(([key, l]) => `<option value="${key}" ${k === key ? 'selected' : ''}>${l}</option>`)
      .join('');
  }
  function editRow(s) {
    return `<div class="edit-row" data-uid="${s.id || P.uid()}"><div class="edit-top"><label class="field">Step name<input class="step-title" required maxlength="85" value="${esc(s.label)}" placeholder="e.g. Sear the fish"></label><label class="field mins">Minutes<input type="number" class="step-min" min="1" max="720" value="${s.mins || ''}" placeholder="Min" required></label>${tool('del-row', 'trash', 'Remove step')}</div>
 <div class="edit-bottom"><label class="field">Method<select class="step-kind">${methodOptions(s.kind)}</select></label><label class="field">Instructions<textarea class="step-info" maxlength="8000" rows="${edit?.src?.sourceUrl ? 3 : 2}" placeholder="Optional details">${esc(s.info)}</textarea></label></div>
 <label class="field guide-select">Step illustration<select class="step-guide"><option value="">No illustration</option>${Object.entries(
   G.guides,
 )
   .map(
     ([id, [label]]) =>
       '<option value="' + id + '" ' + (s.guide === id ? 'selected' : '') + '>' + esc(label) + '</option>',
   )
   .join('')}</select></label></div>`;
  }
  const defaultStep = () => ({ label: '', kind: 'prep', mins: 10, info: '' });
  function editor(mode, item = null, i = null, imported = null) {
    const src = item
      ? clone(item)
      : { id: P.uid(), name: '', ingredients: '', photo: null, steps: [defaultStep()] };
    edit = { mode, src, i };
    const isCustom = db.custom.some((x) => x.id === src.id);
    const review = imported && imported !== 'manual';
    form(
      review
        ? 'Review imported recipe'
        : imported === 'manual'
          ? 'Enter recipe'
          : mode === 'plan'
            ? 'Edit dish'
            : item
              ? 'Customize recipe'
              : mode === 'both'
                ? 'Custom dish'
                : 'New recipe',
      'edit',
      `${review ? importSummary(src, imported) : sourceLine(src)}
      <label class="field">Dish name<input id="dishName" maxlength="220" required value="${esc(src.name)}" placeholder="e.g. Buttered peas" autofocus></label>
 <details ${src.ingredients && !review ? '' : 'open'}><summary>Ingredients${review && src.ingredients ? ' · ' + src.ingredients.split('\n').length : ' (optional)'}</summary><textarea id="ingredients" rows="${review ? 5 : 3}" placeholder="One ingredient per line" maxlength="20000">${esc(src.ingredients)}</textarea></details>
 <div class="editor-title"><b>Cooking steps</b><span id="sum">${duration(P.duration(src))}</span></div>${review ? `<p id="timing-note" class="timing-note" data-total="${Number(imported.total) || 0}" role="status"></p>` : ''}<div id="step-inputs">${src.steps.map(editRow).join('')}</div>
 <div class="edit-foot">${button('add-row', 'Add step', 'plus', 'textbtn')}${mode === 'library' && isCustom ? button('delete-recipe', 'Delete recipe', 'trash', 'textbtn danger', src.id) : ''}</div>
 <p class="helper">Hands-on steps need your attention. Oven and stovetop steps can run alongside other dishes. Check that dishes sharing an oven use the same temperature.</p>
 ${imported && !m.live ? `<label class="add-import"><input type="checkbox" id="add-import" ${mode === 'both' ? 'checked' : ''}> ${composing ? 'Start a new meal with this recipe' : 'Add to ' + esc(m.title)}</label>` : ''}`,
      mode === 'plan' ? 'Update meal' : mode === 'both' ? 'Save and add' : 'Save recipe',
      true,
    );
    if (review) reviewTiming();
  }
  function writeRecipe() {
    const name = $('#dishName').value.trim();
    if (!name) return error('Enter a dish name.');
    const steps = [...dlg.querySelectorAll('.edit-row')].map((r) => {
      const label = r.querySelector('.step-title').value.trim(),
        kind = r.querySelector('.step-kind').value;
      const orig = edit.src.steps.find((s) => s.id === r.dataset.uid);
      const short = orig?.label === label ? orig.short : label.split(' ')[0]?.slice(0, 12);
      return {
        id: r.dataset.uid,
        label,
        kind,
        short,
        guide: r.querySelector('.step-guide').value,
        mins: Number(r.querySelector('.step-min').value),
        info: r.querySelector('.step-info').value.trim(),
      };
    });
    if (!steps.length || steps.some((s) => !s.label)) return error('Give each step a name.');
    const rec = { ...edit.src, name, steps, ingredients: $('#ingredients').value.trim() };
    const old = schedule(m);
    if (edit.mode === 'plan') {
      m.dishes[edit.i] = rec;
      update(whenChanged(old, schedule(m)));
      return;
    }
    if (!db.custom.some((d) => d.id === rec.id)) {
      rec.id = P.uid();
      delete rec.aliases;
    }
    db.custom = [rec, ...db.custom.filter((d) => d.id !== rec.id)];
    if (!m.live && ($('#add-import')?.checked ?? edit.mode === 'both')) {
      addToMeal(rec);
      update(whenChanged(old, schedule(m)));
    } else {
      focusSearch = '';
      page = 'recipes';
      update('Recipe saved on this device.');
    }
  }
  function showGuide(code) {
    if (!G.guides[code]) return;
    const y = dlg.scrollTop;
    const old = dlg.innerHTML;
    modal(
      G.guides[code][0],
      '<div id="technique"></div><div class="form-actions">' +
        button('guide-back', 'Back to recipe', '', 'btn mainbtn') +
        '</div>',
    );
    G.show($('#technique'), code);
    $('#dialog [data-action="guide-back"]').onclick = () => {
      G.reset();
      dlg.innerHTML = old;
      dlg.scrollTop = y;
    };
  }
  function stepModal(id) {
    const plan = schedule(m),
      q = plan.steps.find((x) => x.id === id);
    if (!q) return;
    const t = P.now(),
      state = m.progress[id],
      blocked = P.canStart(m, q, plan);
    const detail = `<div class="step-tag c${q.di < 0 ? 'x' : q.di % 6}">${rowTitle({ name: q.dish }, q.di < 0 ? 5 : q.di)}<span>${clock(q.start)} – ${clock(q.end)}</span></div><p>${esc(temp(q.info || 'Follow your recipe for this step.'))}</p><div id="technique"></div>`;
    if (!m.live) {
      const mx = id === 'heat' ? 120 : 720;
      form(
        q.label,
        'length',
        `${detail}<input id="stepid" type="hidden" value="${id}"><label class="field">Duration (minutes)<input type="number" min="1" max="${mx}" id="length" value="${q.mins}" required></label><div class="pills">${[5, 10, 15].map((n) => button('plus-min', '+' + n + ' min', '', 'btn small', n)).join('')}</div><p class="helper">Adjusting a planned step moves the start times to protect your serving time.</p>`,
        'Update schedule',
      );
    } else {
      modal(
        q.label,
        `${detail}${q.status === 'running' ? `<h3>Time remaining <span data-until="${state.until}">${countdown(state.until - t)}</span></h3><p class="helper">Extra time keeps this timer running and reschedules unfinished dishes.</p><div class="pills">${[1, 5, 10, 15].map((n) => button('delay', '+' + n + ' min', '', 'btn small', id, 'data-min="' + n + '"')).join('')}</div>` : `<p class="helper">${q.status === 'done' ? 'Completed' : blocked || 'You can start this step now.'}</p>`}<div class="form-actions">${button('close', 'Close')}${q.status === 'running' ? button('finish', 'Done', 'check', 'btn mainbtn', id) : !blocked ? button('run', 'Start step', 'play', 'btn mainbtn', id) : ''}</div>`,
      );
    }
  }
  function openStep(id) {
    const q = schedule(m).steps.find((x) => x.id === id);
    if (!q) return;
    stepModal(id);
    if (G.nameOf(q)) G.show($('#technique'), G.nameOf(q));
  }
  function beginDialog() {
    hideToast();
    const s = schedule(m),
      t = Math.floor(P.now()),
      tooLate = t > s.start;
    modal(
      'Start cooking',
      `<p>You’ll get a timer for each step. If a dish needs longer, add time and the other steps will adjust.</p>
 <div class="start-options">
 ${tooLate ? '' : `<button class="pick start-choice" data-action="follow">${I('clock', 25)}<span><b>Follow the schedule</b><small>Start at ${when(s.start)} · Serve at ${when(s.finish)}</small></span></button>`}
 <button class="pick start-choice" data-action="now">${I('play', 23)}<span><b>Start now</b><small>Ready around ${when(t + s.finish - s.start)} · ${duration(s.finish - s.start)}</small></span></button></div>
 <p class="helper">Keep this page open for timer sounds. Confirm when each step is done and check food temperatures before serving.</p>`,
    );
  }
  function cookAction(action, id, n) {
    const t = P.now(),
      old = schedule(m, t);
    const prev = clone(m);
    const ok =
      action === 'run'
        ? compute(P.start, m, id, t)
        : action === 'delay'
          ? P.extend(m, id, n, t)
          : P.finish(m, id, t);
    if (!ok) {
      uiClose();
      render();
      return toast('Check the current step before continuing.');
    }
    undo = prev;
    const after = schedule(m, t);
    if (!after.steps.some((q) => q.status === 'running')) stopListening?.();
    update(
      action === 'delay' || old.finish !== after.finish || after.complete
        ? whenChanged(old, after)
        : action === 'finish'
          ? 'Step completed.'
          : 'Timer started.',
    );
  }
  function soundReady() {
    if (!db.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume().catch(() => {});
    } catch {}
  }
  function chime() {
    if (!audio || !db.sound) return;
    try {
      const o = audio.createOscillator(),
        v = audio.createGain();
      o.connect(v);
      v.connect(audio.destination);
      o.frequency.value = 740;
      v.gain.setValueAtTime(0.15, audio.currentTime);
      v.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.55);
      o.start();
      o.stop(audio.currentTime + 0.55);
    } catch {}
  }
  async function wake() {
    if (document.visibilityState === 'visible' && m.live && navigator.wakeLock && !lock) {
      try {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => {
          lock = null;
        });
      } catch {}
    }
  }
  // Update only changed parts of the planner. In particular keep the existing
  // controls, their focus and the chart scroll position across minute changes.
  function syncNodes(node, next) {
    if (node.isEqualNode(next)) return;
    if (node.nodeType !== next.nodeType || node.nodeName !== next.nodeName) {
      node.replaceWith(next);
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      node.data = next.data;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      for (const attr of [...node.attributes])
        if (!next.hasAttribute(attr.name)) node.removeAttribute(attr.name);
      for (const attr of next.attributes)
        if (node.getAttribute(attr.name) !== attr.value) node.setAttribute(attr.name, attr.value);
    }
    const children = [...next.childNodes];
    children.forEach((child, i) => {
      const old = node.childNodes[i];
      if (!old) node.append(child);
      else syncNodes(old, child);
    });
    while (node.childNodes.length > children.length) node.lastChild.remove();
  }
  function refreshPlanner(s) {
    const focus = document.activeElement;
    const match =
      main.contains(focus) && focus.dataset.action
        ? [focus.dataset.action, focus.dataset.id, focus.className]
        : null;
    const next = main.cloneNode(false);
    next.innerHTML = planner(s);
    for (const notice of [...main.querySelectorAll(':scope > .storage-warning')].reverse())
      next.prepend(notice.cloneNode(true));
    syncNodes(main, next);
    observeLanes();
    if (match) {
      const target = [...main.querySelectorAll('button[data-action]')].find(
        (e) => e.dataset.action === match[0] && e.dataset.id === match[1] && e.className === match[2],
      );
      if (target && target !== document.activeElement) target.focus({ preventScroll: true });
    }
  }
  function tick() {
    const t = P.now(),
      minute = Math.floor(t);
    const refresh = page === 'planner' && !composing && minute !== lastMinute;
    if (!scheduleFailed && (m.live || refresh)) {
      const s = schedule(m, t);
      if (refresh) {
        lastMinute = minute;
        if (m.live || minute > s.start) refreshPlanner(s);
      }
      if (m.live) {
        const { current, fresh } = Session.alerts(s, t, (q) => !P.canStart(m, q, s), alerted);
        alerted = current;
        for (const { type, step } of fresh) {
          chime();
          toast((type === 'check' ? 'Check now · ' : 'Start now · ') + step.label, 6500);
        }
        const marker = main.querySelector('.grid-lines b');
        if (marker)
          marker.style.left =
            100 * Math.min(1, Math.max(0, (t - s.start) / Math.max(1, s.finish - s.start))) + '%';
      }
    }
    document.querySelectorAll('[data-until]').forEach((el) => {
      const delta = Number(el.dataset.until) - t;
      const label = delta <= 0 ? 'Check now' : countdown(delta);
      if (el.textContent !== label) el.textContent = label;
      el.classList.toggle('overdue', delta <= 0);
    });
  }
  setInterval(guard(tick), 1000);
  document.addEventListener(
    'visibilitychange',
    guard(() => {
      if (document.hidden) stopListening?.();
      else {
        if (m.live) wake();
        tick();
      }
    }),
  );

  function ask(title, body, action, id, label) {
    modal(
      title,
      `<p>${esc(body)}</p><div class="form-actions">${button('close', 'Cancel')}${button(action, label, '', 'btn mainbtn', id)}</div>`,
    );
  }
  function storedRecipe(d) {
    const x = clone(d);
    x.id = P.uid();
    delete x.recipeId;
    db.custom.unshift(x);
    update('Saved to recipes.');
  }
  document.addEventListener(
    'click',
    guard((ev) => {
      const b = ev.target.closest('button[data-action]');
      if (!b) return;
      const a = b.dataset.action,
        id = b.dataset.id,
        i = Number(id),
        d = m.dishes[i],
        recipe = recipes().find((x) => x.id === id);
      if (m.live) soundReady();
      switch (a) {
        case 'retry-plan':
          render();
          break;
        case 'close':
          uiClose();
          break;
        case 'resume':
        case 'planner':
        case 'recipes':
        case 'saved':
          navigate(a === 'resume' ? 'planner' : a);
          break;
        case 'chart':
        case 'steps':
          view = a;
          render();
          break;
        case 'feedback':
          Beta?.show(modal, I);
          break;
        case 'install':
          installApp();
          break;
        case 'voice':
          voiceToggle();
          break;
        case 'listen':
          listen();
          break;
        case 'return-plan':
          composing = false;
          navigate('planner');
          break;
        case 'new':
          newMeal();
          break;
        case 'example':
          stopListening?.();
          $('#prompt').value = menus[i].name;
          newInput();
          $('#compose').scrollIntoView({ block: 'center' });
          $('#compose [type=submit]').focus({ preventScroll: true });
          break;
        case 'time':
          selectTime();
          break;
        case 'settings':
          setupKitchen();
          break;
        case 'name':
          form(
            'Rename meal',
            'rename',
            `<label class="field">Meal name<input id="name" maxlength="60" required value="${esc(m.title)}" autofocus></label>`,
            'Save name',
          );
          break;
        case 'save':
          form(
            'Save meal',
            'save',
            `<label class="field">Meal name<input id="name" maxlength="60" required value="${esc(m.title)}" autofocus></label><p class="helper">This menu and its schedule will be saved in this browser.</p>`,
            'Save meal',
          );
          break;
        case 'load': {
          if (m.live) return toast('End the cooking session before switching meals.');
          const x = db.saved.find((r) => r.saveId === id);
          form(
            'Use ' + x.title,
            'load',
            `<input type="hidden" id="loadId" value="${id}">${timeFields(P.targetFor(P.timeVal(x.target)))}<p class="helper">This will replace the current draft with the saved menu.</p>`,
            'Use meal',
          );
          break;
        }
        case 'delete-plan':
          ask(
            'Delete this saved meal?',
            'The current plan and individual recipes will stay available.',
            'confirm-delete',
            id,
            'Delete meal',
          );
          break;
        case 'confirm-delete':
          db.saved = db.saved.filter((s) => s.saveId !== id);
          update('Saved meal deleted.');
          break;
        case 'add':
          picker();
          break;
        case 'dish':
          details(d, i);
          break;
        case 'options':
          options(i);
          break;
        case 'edit':
          editor('plan', d, i);
          break;
        case 'own':
          editor('both');
          break;
        case 'store-dish':
          storedRecipe(d);
          break;
        case 'remove':
          if (m.dishes.length > 1 && !m.live) {
            m.dishes.splice(i, 1);
            update('Dish removed. The timeline is updated.');
          }
          break;
        case 'include':
          if (!m.live && recipe) {
            addToMeal(recipe);
            update(recipe.name + ' added to your meal.');
            window.scrollTo(0, 0);
          }
          break;
        case 'recipe':
          details(recipe);
          break;
        case 'scan-menu':
          scanMenu();
          break;
        case 'import-url':
          importForm(id);
          break;
        case 'manual-import':
          manualImport();
          break;
        case 'create-recipe':
          editor('library');
          break;
        case 'edit-recipe':
          editor('library', recipe);
          break;
        case 'delete-recipe':
          ask(
            'Delete recipe?',
            'Your current menu and saved meals keep their existing steps.',
            'remove-recipe',
            id,
            'Delete recipe',
          );
          break;
        case 'remove-recipe':
          db.custom = db.custom.filter((x) => x.id !== id);
          update('Recipe deleted.');
          break;
        case 'add-row':
          $('#step-inputs').insertAdjacentHTML('beforeend', editRow(defaultStep()));
          $('#step-inputs').lastElementChild.querySelector('input').focus();
          sumEdit();
          break;
        case 'del-row':
          if (document.querySelectorAll('.edit-row').length > 1) {
            b.closest('.edit-row').remove();
            sumEdit();
          } else error('A dish needs at least one step.');
          break;
        case 'step':
          openStep(id);
          break;
        case 'guide':
          showGuide(id);
          break;
        case 'plus-min':
          $('#length').value = Math.min(Number($('#length').max), Number($('#length').value) + i);
          break;
        case 'begin':
          beginDialog();
          break;
        case 'follow':
        case 'now': {
          soundReady();
          compute(P.begin, m, a === 'now');
          Beta?.track('start');
          view = 'steps';
          undo = null;
          alerted.clear();
          wake();
          update();
          window.scrollTo(0, 0);
          break;
        }
        case 'end': {
          if (!scheduleFailed && schedule(m).complete) {
            Beta?.track('finish');
            endCook();
            break;
          }
          ask(
            'End cooking?',
            'Timers will stop. The meal and its steps will stay in the planner.',
            'stop',
            '',
            'End cooking',
          );
          break;
        }
        case 'stop':
          endCook();
          break;
        case 'sound':
          db.sound = !db.sound;
          if (db.sound) {
            soundReady();
            chime();
          }
          update(db.sound ? 'Timer sounds on.' : 'Timer sounds muted.');
          break;
        case 'run':
        case 'delay':
        case 'finish':
          cookAction(a, id, Number(b.dataset.min || 5));
          break;
        case 'undo':
          if (undo) {
            m = undo;
            undo = null;
            update('Last change undone.');
          }
          break;
      }
    }),
  );
  function endCook() {
    stopListening?.();
    if (lock) lock.release().catch(() => {});
    lock = null;
    m = draftOf(m);
    if (m.target < P.now()) m.target = P.targetFor(P.timeVal(m.target)) ?? P.targetFor('19:00');
    undo = null;
    view = 'chart';
    update('Timers stopped. Your menu is still here.');
    window.scrollTo(0, 0);
  }
  function sumEdit() {
    $('#sum').textContent = duration(
      [...dlg.querySelectorAll('.step-min')].reduce((n, e) => n + Number(e.value), 0),
    );
    reviewTiming();
  }
  document.addEventListener('focusin', (e) => {
    const field = e.target;
    if (field.id !== 'prompt' || field.value !== example || entry.selected) return;
    entry.selected = true;
    requestAnimationFrame(() => {
      if (field === document.activeElement && field.value === example) field.select();
    });
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'add-import')
      $('#form [type="submit"]').textContent = e.target.checked ? 'Save and add' : 'Save recipe';
    if (e.target.id === 'recipe-url') {
      $('#error').hidden = true;
      $('#manual-import').hidden = true;
      $('#import-hint').hidden = false;
      $('#form [type="submit"]').textContent = 'Import recipe';
    }
    if (e.target.id === 'prompt') newInput();
    if (e.target.id === 'serve-date') entry.dateTouched = true;
    if (e.target.id === 'serve-time' && !entry.dateTouched && e.target.value) {
      const proposed = P.targetFor(e.target.value);
      if (proposed != null) $('#serve-date').value = P.dateVal(proposed);
    }
    if (['serve-date', 'serve-time'].includes(e.target.id)) rememberInput();
    if (e.target.classList.contains('step-min')) sumEdit();
    if (e.target.id === 'search') {
      focusSearch = e.target.value;
      $('#library').innerHTML = libraryCards();
    }
  });
  document.addEventListener(
    'submit',
    guard((e) => {
      e.preventDefault();
      const kind = e.target.dataset.form;
      if (kind === 'feedback') return Beta?.send(e.target, modal, I);
      if (['describe', 'time', 'load'].includes(kind)) {
        const target =
          kind === 'describe'
            ? P.at($('#serve-date').value, $('#serve-time').value)
            : P.at($('#date').value, $('#time').value);
        if (target == null) return error('Enter a valid local date and time.');
        if (target < Math.floor(P.now()))
          return error('That serving time has passed. Choose a later time or another date.');
        if (kind === 'describe') {
          stopListening?.();
          hideToast();
          // A reviewed menu has explicit line breaks. Preserve an unfamiliar
          // dish like “Lamb with fennel” as a single request for its timings.
          const library = recipes();
          const parsed = entry.photoLines
            ? {
                entries: entry.photoLines.map((label) => {
                  const { entries } = P.interpret(label, library);
                  return { label, recipe: entries?.length === 1 ? entries[0].recipe : null };
                }),
              }
            : P.interpret($('#prompt').value, library);
          if (parsed.error) return error(parsed.error);
          draft = { ...parsed, target };
          if (draft.entries.some((x) => !x.recipe && x.label.length > 64))
            return error('Keep dish names under 65 characters. Separate dishes with commas.');
          if (draft.entries.some((x) => !x.recipe)) return dishUnknown();
          return buildDraft();
        }
        if (kind === 'load') {
          const x = draftOf(db.saved.find((s) => s.saveId === $('#loadId').value));
          x.target = target;
          return setMeal(x, 'Meal loaded.');
        }
        const old = schedule(m);
        m.target = target;
        undo = null;
        update(whenChanged(old, schedule(m)));
        return;
      }
      if (kind === 'unknown') return buildDraft();
      if (kind === 'import') return importURL(e.target);
      if (kind === 'edit') return writeRecipe();
      if (kind === 'save' || kind === 'rename') {
        const name = $('#name').value.trim();
        if (!name) return error('Give this meal a name.');
        m.title = name;
        if (kind === 'save') {
          const x = draftOf(m);
          const existing = db.saved.find((s) => signature(s) === signature(x));
          if (existing) existing.target = x.target;
          else {
            x.saveId = P.uid();
            db.saved.unshift(x);
          }
          return update('Meal saved on this device.');
        }
        return update();
      }
      const old = schedule(m);
      if (kind === 'kitchen') {
        m.settings = { oven: Number($('#oven').value), stove: Number($('#stove').value) };
        m.heatMinutes = Number($('#warm').value);
        db.unit = $('#unit').value;
        G.setTemperature(db.unit);
      } else if (kind === 'length') {
        const id = $('#stepid').value,
          mins = Number($('#length').value);
        if (id === 'heat') m.heatMinutes = mins;
        else m.dishes.flatMap((d) => d.steps).find((s) => s.id === id).mins = mins;
      }
      update(whenChanged(old, schedule(m)));
    }),
  );
  if (raw == null && permanent) persist();
  guard(render)();
  if (m.live) wake();
})();
