(() => {
  const $ = (s) => document.querySelector(s);
  const el = (name, text, cls) => {
    const node = document.createElement(name);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const n = (x) => x.toLocaleString();
  const day = (i, fmt = { month: 'short', day: 'numeric' }) =>
    new Date(i * 86400000).toLocaleDateString(undefined, { ...fmt, timeZone: 'UTC' });
  const range = (from, to) => (from === to ? day(from) : day(from) + ' – ' + day(to));
  const categories = { idea: 'Idea', issue: 'Problem', general: 'General' };
  const state = $('#state'),
    admin = $('#admin'),
    more = $('#more'),
    refresh = $('#refresh');
  let period = 7,
    cursor = null,
    seq = 0;
  refresh.innerHTML = window.icon('refresh', 20);
  function message(code, authPath) {
    admin.hidden = true;
    state.hidden = false;
    $('#replies').replaceChildren();
    if (code === 401 || code === 403) {
      state.replaceChildren(
        el('h2', 'Owner access'),
        el('p', 'Only the owner can view ServeTime usage and feedback.'),
      );
      if (
        typeof authPath === 'string' &&
        authPath.startsWith('/') &&
        new URL(authPath, location.origin).origin === location.origin
      ) {
        const action = el('a', code === 401 ? 'Sign in' : 'Switch account', 'btn mainbtn');
        action.target = '_top';
        action.href = authPath;
        state.append(action);
      }
    } else {
      const retry = el('button', 'Try again', 'btn mainbtn');
      retry.onclick = () => load();
      state.replaceChildren(
        el('h2', 'Insights unavailable'),
        el('p', 'Check your connection and try again.'),
        retry,
      );
    }
  }
  function draw(series) {
    const chart = $('#trend'),
      label = $('#point');
    chart.replaceChildren();
    const max = Math.max(1, ...series.map((row) => row.active));
    const detail = (row) =>
      day(row.day) +
      ' · ' +
      n(row.active) +
      (row.active === 1 ? ' visitor' : ' visitors') +
      ' · ' +
      n(row.qrOpens) +
      (row.qrOpens === 1 ? ' QR open' : ' QR opens');
    const show = (b, row) => {
      chart.querySelector('.selected')?.classList.remove('selected');
      b.classList.add('selected');
      label.textContent = detail(row);
    };
    for (const [i, row] of series.entries()) {
      const b = el('button');
      const height = row.active / max;
      b.setAttribute('aria-label', detail(row));
      b.title = b.getAttribute('aria-label');
      const bar = el('i');
      bar.style.height = Math.max(2, height * 100) + '%';
      const scale = el('span', null, 'scale');
      scale.append(bar);
      if (series.length < 9) bar.append(el('strong', n(row.active)));
      let date = period === 1 ? day(row.day) : day(row.day, { weekday: 'short' });
      if (period === 30)
        date = i === 0 || i === 29 || (i % 6 === 0 && i !== 24) ? day(row.day, { day: 'numeric' }) : '';
      b.append(scale, el('small', date));
      b.onfocus = b.onmouseenter = b.onclick = () => show(b, row);
      chart.append(b);
      if (i === series.length - 1) show(b, row);
    }
  }
  function showRetention({ from, to, eligible, returned }) {
    const complete = eligible > 0 && returned <= eligible;
    $('#retention').textContent = complete
      ? (returned / eligible).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 1 })
      : '—';
    $('#returns').textContent = complete
      ? n(returned) +
        ' of ' +
        n(eligible) +
        ' new ' +
        (eligible === 1 ? 'browser' : 'browsers') +
        ' returned exactly seven days later.'
      : returned > eligible
        ? 'Incomplete visit data for this period.'
        : 'No new browsers with a completed seventh day in this period.';
    $('#cohort').textContent =
      'First visits ' + range(from, to) + ' · Returns ' + range(from + 7, to + 7) + ' (UTC)';
  }
  function display({ totals, series, retention, feedback, items, nextCursor }, append) {
    state.hidden = true;
    admin.hidden = false;
    $('#asof').textContent =
      range(series[0].day, series.at(-1).day) +
      ' · Updated ' +
      new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
      ' UTC';
    for (const key of ['visitors', 'plans', 'starts', 'finishes', 'qrOpens'])
      $('#' + key).textContent = n(totals[key]);
    $('#mix').textContent =
      n(totals.newVisitors) + ' new · ' + n(totals.visitors - totals.newVisitors) + ' returning';
    showRetention(retention);
    draw(series);
    $('#total').textContent = n(feedback.total);
    $('#stars').textContent = feedback.rated
      ? '★ ' +
        feedback.average.toFixed(1) +
        ' / 5 · ' +
        n(feedback.rated) +
        (feedback.rated === 1 ? ' rating' : ' ratings')
      : 'No ratings yet';
    const replies = $('#replies');
    if (!append) {
      replies.replaceChildren();
    }
    if (!feedback.total)
      replies.append(
        el('p', 'No feedback for this period. Responses from the Feedback button will appear here.', 'zero'),
      );
    for (const item of items) {
      const row = el('article');
      const detail = el('div', null, 'reply-head');
      detail.append(el('b', categories[item.category]));
      if (item.rating) detail.append(el('span', '★ ' + item.rating + ' / 5'));
      const stamp = new Date(item.received).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      });
      detail.append(el('time', stamp + ' UTC'));
      row.append(detail);
      if (item.message) row.append(el('p', item.message));
      replies.append(row);
    }
    cursor = nextCursor || null;
    more.hidden = !cursor;
  }
  async function load(append = false) {
    const id = ++seq;
    refresh.disabled = more.disabled = true;
    admin.setAttribute('aria-busy', 'true');
    try {
      const params = new URLSearchParams({ days: String(period) });
      if (append && cursor) params.set('cursor', cursor);
      const r = await fetch('/api/insights?' + params, {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        if (seq === id) message(r.status, data.authPath);
        return;
      }
      const data = await r.json();
      if (seq === id) display(data, append);
    } catch {
      if (seq === id) message(503);
    } finally {
      if (seq === id) {
        admin.removeAttribute('aria-busy');
        refresh.disabled = more.disabled = false;
      }
    }
  }
  for (const button of document.querySelectorAll('[data-range]'))
    button.onclick = () => {
      period = Number(button.dataset.range);
      for (const b of document.querySelectorAll('[data-range]'))
        b.setAttribute('aria-pressed', String(b === button));
      load();
    };
  more.onclick = () => load(true);
  refresh.onclick = () => load();
  window.addEventListener('pagehide', () => {
    seq++;
    admin.hidden = true;
    $('#replies').replaceChildren();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) load();
  });
  load();
})();
