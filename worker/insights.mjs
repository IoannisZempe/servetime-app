// An event receipt is single-use, allowing safe retries without tracking a person across events.
export const insights = (() => {
  const msDay = 86400000;
  const receipt = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const visits = ['visit', 'first_visit', 'day7_visit'];
  const events = [...visits, 'qr_open', 'plan', 'start', 'finish'];
  const windows = [1, 7, 30];
  const categories = ['general', 'idea', 'issue'];

  function respond(data, status = 200) {
    return Response.json(data, {
      status,
      headers: {
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
      },
    });
  }
  const problem = (status, error) => respond({ error }, status);
  const fields = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  const isReceipt = (v) => typeof v === 'string' && receipt.test(v);

  async function record(db, body, today) {
    if (!Array.isArray(body) || body.length < 1 || body.length > 20)
      return problem(400, 'Invalid activity batch.');
    const statements = [];
    for (const entry of body) {
      if (!fields(entry, ['id', 'day', 'event', 'prior'])) return problem(400, 'Invalid activity.');
      const { id, day, event, prior } = entry;
      if (
        !isReceipt(id) ||
        !events.includes(event) ||
        !Number.isInteger(day) ||
        day > today ||
        day < today - 7 ||
        !Number.isInteger(prior) ||
        prior < 0 ||
        prior >= day ||
        (event === 'day7_visit' ? prior < day - 7 : event !== 'visit' && prior !== 0)
      )
        return problem(400, 'Invalid activity.');
      statements.push(
        db
          .prepare(
            'INSERT INTO activity(receipt, day, event, prior_day) VALUES(?,?,?,?) ON CONFLICT(receipt) DO NOTHING',
          )
          .bind(id, day, event, prior ? Math.max(day - 31, prior) : 0),
      );
    }
    if (body.some((e) => visits.includes(e.event))) {
      statements.push(db.prepare('DELETE FROM activity WHERE day < ?').bind(today - 89));
    }
    await db.batch(statements);
    return respond({ ok: true });
  }
  async function collect(db, body, now) {
    if (
      !fields(body, ['id', 'category', 'rating', 'message']) ||
      !isReceipt(body.id) ||
      !categories.includes(body.category) ||
      typeof body.message !== 'string' ||
      body.message.length > 1500 ||
      (body.rating !== null && (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5)) ||
      (!body.rating && !body.message.trim())
    )
      return problem(400, 'Add a rating or a short message.');
    await db
      .prepare(
        'INSERT INTO feedback(receipt,received,category,rating,message) VALUES (?,?,?,?,?) ON CONFLICT(receipt) DO NOTHING',
      )
      .bind(body.id, now, body.category, body.rating, body.message.trim())
      .run();
    return respond({ ok: true }, 201);
  }
  async function report(db, params, today) {
    const days = Number(params.get('days') || 7);
    if (!windows.includes(days) || (params.has('offset') && params.get('offset') !== '0'))
      return problem(400, 'Check the report period.');
    const from = today - days + 1;
    const start = from * msDay;
    const end = (today + 1) * msDay;
    let before = end,
      tieBreaker = '';
    const cursor = params.get('cursor');
    if (cursor) {
      const marker = /^(\d{1,15})\.([0-9a-f-]{36})$/.exec(cursor);
      if (!marker || !isReceipt(marker[2])) return problem(400, 'Invalid page cursor.');
      before = Number(marker[1]);
      tieBreaker = marker[2];
      if (before < start || before >= end) return problem(400, 'Refresh the report to continue.');
    }
    // Keep the same number of days as the report, ending with the cohort
    // whose seventh day was yesterday. Today's returns are still incomplete.
    const cohortFrom = from - 8;
    const cohortTo = today - 8;
    // Count each browser only on its first active day in this range. Later visits
    // have a previous day within the range, so no visitor ID is needed.
    const [activity, cohorts, summary, inbox] = await db.batch([
      db
        .prepare(
          `WITH daily AS (
          SELECT day, event, prior_day, event IN ('visit','first_visit','day7_visit') AS is_visit
          FROM activity WHERE day BETWEEN ? AND ?
        )
        SELECT day,
        SUM(is_visit) AS active,
        SUM(CASE WHEN is_visit AND prior_day < ? THEN 1 ELSE 0 END) AS visitors,
        SUM(CASE WHEN is_visit AND prior_day=0 THEN 1 ELSE 0 END) AS newVisitors,
        SUM(CASE WHEN event='qr_open' THEN 1 ELSE 0 END) AS qrOpens,
        SUM(CASE WHEN event='plan' THEN 1 ELSE 0 END) AS plans,
        SUM(CASE WHEN event='start' THEN 1 ELSE 0 END) AS starts,
        SUM(CASE WHEN event='finish' THEN 1 ELSE 0 END) AS finishes
        FROM daily GROUP BY day ORDER BY day`,
        )
        .bind(from, today, from),
      db
        .prepare(
          `SELECT
          (SELECT COUNT(*) FROM activity WHERE event='first_visit' AND day BETWEEN ? AND ?) AS eligible,
          (SELECT COUNT(*) FROM activity WHERE event='day7_visit' AND day BETWEEN ? AND ?) AS returned`,
        )
        .bind(cohortFrom, cohortTo, cohortFrom + 7, cohortTo + 7),
      db
        .prepare(
          'SELECT COUNT(*) AS total, ROUND(AVG(rating),1) AS average, COUNT(rating) AS rated FROM feedback WHERE received>=? AND received<?',
        )
        .bind(start, end),
      db
        .prepare(
          'SELECT received,receipt,category,rating,message FROM feedback WHERE received>=? AND (received,receipt)<(?,?) ORDER BY received DESC,receipt DESC LIMIT 21',
        )
        .bind(start, before, tieBreaker),
    ]);
    const rows = new Map(activity.results.map((r) => [r.day, r]));
    const series = Array.from(
      { length: days },
      (_, i) =>
        rows.get(from + i) || {
          day: from + i,
          active: 0,
          visitors: 0,
          newVisitors: 0,
          qrOpens: 0,
          plans: 0,
          starts: 0,
          finishes: 0,
        },
    );
    const totals = {};
    for (const key of ['visitors', 'newVisitors', 'qrOpens', 'plans', 'starts', 'finishes'])
      totals[key] = series.reduce((sum, row) => sum + row[key], 0);
    const retention = { from: cohortFrom, to: cohortTo, ...cohorts.results[0] };
    // Keep paging below the last displayed row even if newer feedback arrives.
    const last = inbox.results[19];
    const nextCursor = inbox.results.length > 20 ? last.received + '.' + last.receipt : null;
    const items = inbox.results.slice(0, 20).map(({ received, category, rating, message }) => ({
      received,
      category,
      rating,
      message,
    }));
    return respond({ series, totals, retention, feedback: summary.results[0], items, nextCursor });
  }
  return async function insights(request, env, readLimited) {
    const url = new URL(request.url);
    const now = Date.now(),
      today = Math.floor(now / msDay);
    try {
      if (url.pathname === '/api/insights') {
        if (request.method !== 'GET') return problem(405, 'Use GET.');
        const access = typeof env?.authorize === 'function' ? await env.authorize(request) : null;
        if (access?.status !== 200) {
          const status = access?.status === 403 ? 403 : 401;
          const path = access?.authPath;
          const authPath =
            typeof path === 'string' && /^\/(?![\/\\])/.test(path) && new URL(path, url).origin === url.origin
              ? path
              : null;
          return respond({ error: 'Owner access is required.', authPath }, status);
        }
        return await report(env.DB, url.searchParams, today);
      }
      const feedback = url.pathname === '/api/feedback';
      let body;
      try {
        body = JSON.parse(await readLimited(request.body, 8192));
      } catch (e) {
        return problem(e.status === 413 ? 413 : 400, 'Check the message and try again.');
      }
      return feedback ? await collect(env.DB, body, now) : await record(env.DB, body, today);
    } catch {
      return problem(503, 'Temporarily unavailable. Please try again.');
    }
  };
})();
