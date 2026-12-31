// An event receipt is single-use, allowing safe retries without tracking a person across events.
export const insights = (() => {
  const msDay = 86400000;
  const receipt = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const events = ['visit', 'plan', 'start', 'finish'];
  const windows = [1, 7, 30];
  const categories = ['general', 'idea', 'issue'];
  const recent = new Map();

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
  function accept(request, feedback) {
    // Short, bounded, in-memory throttle. No address goes into the database.
    const ip = request.headers.get('cf-connecting-ip');
    if (!ip) return true;
    const time = Date.now();
    const bucket = (feedback ? 'f' : 'a') + ip;
    const last = recent.get(bucket);
    if (last && time < last.until) return ++last.hits <= (feedback ? 5 : 90);
    if (recent.size >= 2048) {
      for (const [key, item] of recent) if (time >= item.until) recent.delete(key);
      if (recent.size >= 2048) recent.delete(recent.keys().next().value);
    }
    recent.set(bucket, { hits: 1, until: time + 60000 });
    return true;
  }
  async function authorize(request, env) {
    // The local adapter is supplied in process by the loopback server only.
    if (typeof env?.isLocalOwner === 'function' && env.isLocalOwner(request)) return 200;
    const subject = request.headers.get('oai-authenticated-user-id');
    const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
    if (!subject || !email) return 401;
    const owner = env?.SERVETIME_OWNER_EMAIL?.trim().toLowerCase();
    if (!owner || email !== owner) return 403;
    // Bootstrap from the configured owner's signed-in email, then pin the site-scoped ID.
    const db = env.DB;
    const prior = await db.prepare('SELECT subject FROM owner WHERE slot=1').first();
    if (prior) return prior.subject === subject ? 200 : 403;
    const [, read] = await db.batch([
      db.prepare('INSERT INTO owner (slot,subject) VALUES (1,?) ON CONFLICT(slot) DO NOTHING').bind(subject),
      db.prepare('SELECT subject FROM owner WHERE slot=1'),
    ]);
    return read.results[0]?.subject === subject ? 200 : 403;
  }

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
        (event !== 'visit' && prior !== 0)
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
    if (body.some((e) => e.event === 'visit')) {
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
    const offset = Number(params.get('offset') || 0);
    if (!windows.includes(days) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
      return problem(400, 'Check the report period.');
    const from = today - days + 1;
    const start = from * msDay;
    const end = (today + 1) * msDay;
    // Count each browser only on its first active day in this range. Later visits
    // have a previous day within the range, so no visitor ID is needed.
    const [activity, summary, inbox] = await db.batch([
      db
        .prepare(
          `SELECT day,
        SUM(CASE WHEN event='visit' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN event='visit' AND prior_day < ? THEN 1 ELSE 0 END) AS visitors,
        SUM(CASE WHEN event='visit' AND prior_day=0 THEN 1 ELSE 0 END) AS newVisitors,
        SUM(CASE WHEN event='plan' THEN 1 ELSE 0 END) AS plans,
        SUM(CASE WHEN event='start' THEN 1 ELSE 0 END) AS starts,
        SUM(CASE WHEN event='finish' THEN 1 ELSE 0 END) AS finishes
        FROM activity WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day`,
        )
        .bind(from, from, today),
      db
        .prepare(
          'SELECT COUNT(*) AS total, ROUND(AVG(rating),1) AS average, COUNT(rating) AS rated FROM feedback WHERE received>=? AND received<?',
        )
        .bind(start, end),
      db
        .prepare(
          'SELECT received,category,rating,message FROM feedback WHERE received>=? AND received<? ORDER BY received DESC,receipt DESC LIMIT 20 OFFSET ?',
        )
        .bind(start, end, offset),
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
          plans: 0,
          starts: 0,
          finishes: 0,
        },
    );
    const totals = {};
    for (const key of ['visitors', 'newVisitors', 'plans', 'starts', 'finishes'])
      totals[key] = series.reduce((sum, row) => sum + row[key], 0);
    return respond({ series, totals, feedback: summary.results[0], items: inbox.results });
  }
  return async function insights(request, env, readLimited) {
    const url = new URL(request.url);
    const now = Date.now(),
      today = Math.floor(now / msDay);
    try {
      if (url.pathname === '/api/insights') {
        if (request.method !== 'GET') return problem(405, 'Use GET.');
        const permission = await authorize(request, env);
        if (permission !== 200)
          return problem(
            permission,
            permission === 401 ? 'Sign in to view insights.' : 'Only the site owner can view insights.',
          );
        return await report(env.DB, url.searchParams, today);
      }
      if (request.method !== 'POST') return problem(405, 'Use POST.');
      const origin = request.headers.get('origin');
      const site = request.headers.get('sec-fetch-site');
      if (
        origin !== url.origin ||
        (site && site !== 'same-origin') ||
        !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')
      )
        return problem(403, 'Open ServeTime to send this request.');
      const feedback = url.pathname === '/api/feedback';
      if (!accept(request, feedback)) return problem(429, 'Please wait a minute and try again.');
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
