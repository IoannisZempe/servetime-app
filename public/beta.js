(() => {
  'use strict';
  const DAY = 86400000;
  const store = 'servetime:counts';
  const preference = 'servetime:privacy';
  const blocked = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  const day = () => Math.floor(Date.now() / DAY);
  function enabled() {
    try {
      return !blocked && localStorage.getItem(preference) !== 'off' && !!crypto.randomUUID;
    } catch {
      return false;
    }
  }
  function load() {
    try {
      const row = JSON.parse(localStorage.getItem(store));
      if (Number.isInteger(row?.last) && Array.isArray(row.queue)) return row;
    } catch {}
    return { last: 0, queue: [] };
  }
  function write(row) {
    localStorage.setItem(store, JSON.stringify(row));
  }
  // If a first visit expires offline or is rejected, a queued return still
  // counts as a visit, but no longer has a matching retention denominator.
  function discardCohort(state, first) {
    if (state.first === first.day) delete state.first;
    for (const item of state.queue)
      if (item.event === 'day7_visit' && item.day === first.day + 7) item.event = 'visit';
  }
  let pending = Promise.resolve();
  function record(event) {
    if (!enabled()) return;
    const queue = async () => {
      if (!enabled()) return;
      const today = day();
      const state = load();
      const push = (kind, prior = 0) =>
        state.queue.push({ id: crypto.randomUUID(), day: today, event: kind, prior });
      if (state.last < today) {
        // A daily visit has exactly one type. Older installations know only their
        // last visit, so never infer their first day from a gap in activity.
        if (!state.last) {
          state.first = today;
          push('first_visit');
        } else {
          const daySeven = state.first === today - 7 && state.last >= state.first;
          push(daySeven ? 'day7_visit' : 'visit', Math.max(today - 31, state.last));
          if (state.first <= today - 7) delete state.first;
        }
        state.last = today;
      }
      if (event) push(event);
      const first = state.queue.find((q) => q?.event === 'first_visit');
      state.queue = state.queue
        .filter((q) => Number.isInteger(q?.day) && q.day >= today - 7 && q.day <= today)
        .slice(-100);
      if (first && !state.queue.includes(first)) discardCohort(state, first);
      write(state);
      let size = 20;
      while (navigator.onLine && state.queue.length && enabled()) {
        const batch = state.queue.slice(0, size);
        const response = await fetch('/api/activity', {
          method: 'POST',
          referrerPolicy: 'no-referrer',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
          keepalive: true,
          signal: AbortSignal.timeout(6000),
        });
        if (!enabled()) break;
        if (!response.ok) {
          if (response.status === 408 || response.status === 429 || response.status >= 500) break;
          // Split invalid batches before discarding anything, so valid siblings still count.
          if ([400, 413, 422].includes(response.status) && batch.length > 1) {
            size = Math.ceil(batch.length / 2);
            continue;
          }
          if (first && batch.includes(first)) discardCohort(state, first);
        } else if (!(await response.json()).ok || !enabled()) break;
        state.queue.splice(0, batch.length);
        write(state);
        size = 20;
      }
    };
    // Serialize writes across tabs. Failed deliveries remain queued for the next visit.
    pending = pending
      .then(() => (navigator.locks?.request ? navigator.locks.request(store, queue) : queue()))
      .catch(() => {});
  }
  function changePreference(on) {
    try {
      localStorage.setItem(preference, on ? 'on' : 'off');
      if (!on) localStorage.removeItem(store);
      else record();
    } catch {}
  }
  // Only an explicit navigation with this exact tag counts. Wait for a
  // background tab to become visible and consume the opening just once.
  let qrPending =
    window.location?.search === '?src=qr' &&
    window.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'navigate';
  function visit(e) {
    if (e?.persisted) qrPending = false;
    if (document.visibilityState !== 'visible') return;
    record(qrPending ? 'qr_open' : undefined);
    qrPending = false;
  }
  document.addEventListener('visibilitychange', visit);
  window.addEventListener('online', visit);
  window.addEventListener('pagehide', () => {
    qrPending = false;
  });
  window.addEventListener('pageshow', visit);
  visit();

  // Feedback and usage are separate. A failed submission stays in this form
  // until the cook retries or dismisses it. Nothing is silently sent later.
  let retry = null;
  function show(modal, icon) {
    modal(
      'Send feedback',
      `<form data-form="feedback" id="feedback-form">
       <p>How did ServeTime work for you?</p>
       <fieldset class="rating"><legend class="sr-only">Rate your experience out of five</legend>
       ${[1, 2, 3, 4, 5].map((i) => `<label><input type="radio" name="rating" value="${i}" aria-label="${i} star${i === 1 ? '' : 's'}">${icon('star', 29)}</label>`).join('')}
       <span id="rating-word" aria-live="polite"></span></fieldset>
       <fieldset class="topics"><legend class="sr-only">Feedback category</legend>
       ${[
         ['general', 'General'],
         ['idea', 'Idea'],
         ['issue', 'Problem'],
       ]
         .map(
           ([value, label], i) =>
             `<label><input name="category" type="radio" value="${value}" ${i === 0 ? 'checked' : ''}><span>${label}</span></label>`,
         )
         .join('')}</fieldset>
       <label class="field" for="comment">What would you like us to know?
       <textarea id="comment" name="message" rows="4" maxlength="1500" placeholder="What worked well? What could we improve?"></textarea></label>
       <p class="helper">This goes privately to the ServeTime owner. Please leave out personal details.</p>
       <details class="privacy"><summary>Usage &amp; privacy</summary>
       <p>We count visits, QR link opens, meals planned, and cooking starts and finishes. We save the first and latest visit dates on this browser to estimate repeat visits, including returns on day 7. These counts don’t include your dishes or recipe links. <a href="/privacy.html" target="_blank" rel="noopener noreferrer">Read the privacy policy</a>.</p>
       <label><input type="checkbox" id="share-counts" ${enabled() ? 'checked' : ''} ${blocked ? 'disabled' : ''}>${blocked ? 'Your browser has turned off usage counts.' : 'Share anonymous usage counts'}</label></details>
       <p class="error" id="feedback-error" role="alert" hidden></p>
       <div class="form-actions"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn mainbtn">Send feedback</button></div>
    </form>`,
    );
    const form = document.querySelector('#feedback-form');
    form.addEventListener('input', (e) => {
      form.querySelector('#feedback-error').hidden = true;
      if (e.target.name === 'rating')
        form.querySelector('#rating-word').textContent = ['', 'Poor', 'Fair', 'Okay', 'Good', 'Great'][
          e.target.value
        ];
      if (e.target.id === 'share-counts') changePreference(e.target.checked);
    });
  }

  async function send(form, modal, icon) {
    const button = form.querySelector('button[type=submit]');
    if (button.disabled) return;
    const message = form.elements.message.value.trim();
    const category = form.elements.category.value;
    const rating = Number(form.elements.rating.value) || null;
    const error = (text) => {
      const note = form.querySelector('#feedback-error');
      note.hidden = false;
      note.textContent = text;
      note.scrollIntoView({ block: 'nearest' });
    };
    if (!rating && !message) return error('Select a star rating or write a message.');
    if (!navigator.onLine)
      return error(
        'You’re offline. Your feedback hasn’t been sent. Keep this form open and try again when connected.',
      );
    button.disabled = true;
    button.textContent = 'Sending…';
    const draft = JSON.stringify([message, rating, category]);
    if (retry?.draft !== draft) retry = { draft, id: crypto.randomUUID() };
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: retry.id, rating, category, message }),
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json();
      if (!response.ok || !result.ok)
        return error(
          response.status === 429
            ? 'Please wait a minute and try again.'
            : 'Couldn’t send feedback. Check the message and try again.',
        );
      retry = null;
      if (form.closest('dialog[open]'))
        modal(
          'Thanks for your feedback!',
          `<div class="feedback-done">${icon('checkcircle', 44)}<p>Your feedback has been sent to the ServeTime owner.</p></div><div class="form-actions"><button class="btn mainbtn" data-action="close">Done</button></div>`,
        );
    } catch {
      error('We couldn’t confirm delivery. Check your connection and try again.');
    } finally {
      button.disabled = false;
      button.textContent = 'Send feedback';
    }
  }
  function track(event) {
    if (['plan', 'start', 'finish'].includes(event)) record(event);
  }
  window.Beta = { track, show, send };
})();
