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
    new Date(i * 86400000).toLocaleDateString('en-GB', { ...fmt, timeZone: 'UTC' });
  const categories = { idea: 'Idea', issue: 'Problem', general: 'General' };
  const state = $('#state'),
    admin = $('#admin'),
    more = $('#more'),
    refresh = $('#refresh');
  let period = 7,
    offset = 0,
    seq = 0;
  refresh.innerHTML = window.icon('refresh', 20);
  function message(code) {
    admin.hidden = true;
    state.hidden = false;
    $('#replies').replaceChildren();
    if (code === 401 || code === 403) {
      const action = el('a', code === 401 ? 'Sign in with ChatGPT' : 'Switch account', 'btn mainbtn');
      action.target = '_top';
      action.href =
        code === 401
          ? '/signin-with-chatgpt?return_to=%2Finsights'
          : '/signout-with-chatgpt?return_to=%2Finsights';
      state.replaceChildren(
        el('h2', 'Owner access'),
        el(
          'p',
          code === 401
            ? 'Sign in with the account that owns ServeTime to see usage and feedback.'
            : 'This account doesn’t have access to ServeTime insights.',
        ),
        action,
      );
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
    const show = (b, row) => {
      chart.querySelector('.selected')?.classList.remove('selected');
      b.classList.add('selected');
      label.textContent =
        day(row.day) + ' · ' + n(row.active) + (row.active === 1 ? ' visitor' : ' visitors');
    };
    for (const [i, row] of series.entries()) {
      const b = el('button');
      const height = row.active / max;
      b.setAttribute('aria-label', day(row.day) + ', ' + n(row.active) + ' visitors');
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
  function display({ totals, series, feedback, items }, append) {
    state.hidden = true;
    admin.hidden = false;
    $('#asof').textContent =
      day(series[0].day) +
      (period === 1 ? '' : ' – ' + day(series.at(-1).day)) +
      ' · Updated ' +
      new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) +
      ' UTC';
    for (const key of ['visitors', 'plans', 'starts', 'finishes']) $('#' + key).textContent = n(totals[key]);
    $('#mix').textContent =
      n(totals.newVisitors) + ' new · ' + n(totals.visitors - totals.newVisitors) + ' returning';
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
      offset = 0;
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
      const stamp = new Date(item.received).toLocaleString('en-GB', {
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
    offset += items.length;
    more.hidden = offset >= feedback.total;
  }
  async function load(append = false) {
    const id = ++seq;
    refresh.disabled = more.disabled = true;
    admin.setAttribute('aria-busy', 'true');
    try {
      const r = await fetch('/api/insights?days=' + period + '&offset=' + (append ? offset : 0), {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) {
        if (seq === id) message(r.status);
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
