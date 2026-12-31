import { extractRecipe } from './recipe.mjs';
import { insights } from './insights.mjs';

// The production bundle includes the browser files so the API and app share one origin.
const files = /* embed public */ {};
const decoded = new Map();
const personal = /* personal install */ false;
// The standalone build has no implicit identity provider or network access.
// The local server supplies trusted callbacks in process.
const hosted = /* hosting adapter */ null;
const maxPage = 4 * 1024 * 1024;
class ImportError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}
const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
function recipeURL(raw, ownHost) {
  const invalid = () => {
    throw new ImportError('Use a public HTTPS recipe link, such as https://example.com/recipe.', 400);
  };
  if (typeof raw !== 'string' || raw.length > 2048 || !raw.trim()) invalid();
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    invalid();
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    ownHost === host ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
    /(?:^|\.)(?:localhost|local|internal|localdomain|test|lan|home|invalid|onion|intranet|arpa)$/.test(
      host,
    ) ||
    host.length > 253
  )
    invalid();
  url.hash = '';
  return url;
}
async function readLimited(body, limit) {
  if (!body) return '';
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let n = 0,
    text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      n += value.byteLength;
      if (n > limit) {
        reader.cancel().catch(() => {});
        throw new ImportError('This page is too large to import. Try the direct recipe link.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
async function importRecipe(raw, ownHost, getPage) {
  let url = recipeURL(raw, ownHost);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12500);
  try {
    for (let i = 0; i < 5; i++) {
      // Only public web fetches, no caller cookies, tokens, arbitrary headers or automatic redirects.
      const res = await getPage(url.href, {
        redirect: 'manual',
        credentials: 'omit',
        signal: controller.signal,
        headers: {
          Accept: 'text/html, application/xhtml+xml, application/ld+json, application/json',
          'User-Agent': 'ServeTime/1.0 (recipe importer)',
        },
      });
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) {
        res.body?.cancel().catch(() => {});
        url = recipeURL(new URL(res.headers.get('location'), url).href, ownHost);
        continue;
      }
      if (!res.ok) {
        res.body?.cancel().catch(() => {});
        throw new ImportError(
          res.status === 404
            ? 'Recipe not found. Check the link or enter the recipe manually.'
            : 'This website did not allow the import. Try a different link or enter the recipe manually.',
        );
      }
      if (
        !/^(?:text\/html|application\/(?:xhtml\+xml|(?:ld\+)?json))(?:\s*;|$)/i.test(
          res.headers.get('content-type') || '',
        )
      ) {
        res.body?.cancel().catch(() => {});
        throw new ImportError('That link does not open a recipe page. Try the original website.');
      }
      const recipe = extractRecipe(await readLimited(res.body, maxPage));
      if (!recipe)
        throw new ImportError(
          'No readable recipe found. Try a direct recipe link or enter the steps manually.',
        );
      return { ...recipe, sourceUrl: url.href };
    }
    throw new ImportError('Too many redirects. Paste the final recipe page link.');
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError(
      controller.signal.aborted
        ? 'The website took too long to respond. Try again.'
        : 'Could not reach that website. Check the link or enter the recipe manually.',
      502,
    );
  } finally {
    clearTimeout(timeout);
  }
}
// Bounded, per-instance burst control. Without a trusted client address, apply
// a shared limit instead of trusting arbitrary forwarded request headers.
const recent = new Map();
const limits = new Map([
  ['/api/recipes/import', 12],
  ['/api/feedback', 5],
  ['/api/activity', 90],
]);
function validateSubmission(request, url, clientAddress) {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const site = request.headers.get('sec-fetch-site');
  if (
    request.headers.get('origin') !== url.origin ||
    (site && site !== 'same-origin') ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')
  )
    return json({ error: 'Open ServeTime to send this request.' }, 403);
  const bucket = url.pathname + ':' + (clientAddress || 'shared');
  const now = Date.now();
  const record = recent.get(bucket);
  if (record && now < record.expires) {
    if (++record.count > limits.get(url.pathname))
      return json({ error: 'Please wait a minute and try again.' }, 429);
    return null;
  }
  if (recent.size >= 2048) {
    for (const [key, value] of recent) if (now >= value.expires) recent.delete(key);
    if (recent.size >= 2048) recent.delete(recent.keys().next().value);
  }
  recent.set(bucket, { count: 1, expires: now + 60000 });
  return null;
}
async function api(request, env) {
  if (typeof env.getPage !== 'function')
    return json({ error: 'Link importing is unavailable on this server. Enter the recipe manually.' }, 503);
  const here = new URL(request.url);
  try {
    const payload = JSON.parse(await readLimited(request.body, 8192));
    return json(await importRecipe(payload?.url, here.hostname, env.getPage));
  } catch (e) {
    return e instanceof ImportError
      ? json({ error: e.message }, e.status)
      : json({ error: 'Enter a valid recipe link.' }, 400);
  }
}

export default {
  async fetch(request, bindings = {}) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (personal && pathname.startsWith('/api/') && pathname !== '/api/recipes/import')
      return new Response('Not found', { status: 404 });
    if (limits.has(pathname) || pathname === '/api/insights') {
      const env = hosted && typeof bindings.authorize !== 'function' ? hosted(request, bindings) : bindings;
      if (limits.has(pathname)) {
        const error = validateSubmission(request, url, env.clientAddress);
        if (error) return error;
      }
      if (pathname === '/api/recipes/import') return api(request, env);
      return insights(request, env, readLimited);
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const path =
      pathname === '/'
        ? '/index.html'
        : ['/insights', '/insights/'].includes(pathname)
          ? '/insights.html'
          : pathname;
    if (!Object.hasOwn(files, path)) return new Response('Not found', { status: 404 });
    const [mime, bytes] = files[path];
    const headers = {
      'content-type': mime,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control':
        mime.startsWith('font/') || mime.startsWith('image/') ? 'private, max-age=3600' : 'no-cache',
    };
    if (path === '/menu-reader.js') {
      headers['content-security-policy'] =
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'";
    }
    if (mime.startsWith('text/html')) {
      headers['content-security-policy'] =
        "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
      headers['x-frame-options'] = 'DENY';
      if (path === '/insights.html') {
        headers['cache-control'] = 'private, no-store';
      }
    }
    if (request.method === 'HEAD') return new Response(null, { headers });
    if (!decoded.has(path))
      decoded.set(
        path,
        Uint8Array.fromBase64
          ? Uint8Array.fromBase64(bytes)
          : Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)),
      );
    return new Response(decoded.get(path), { headers });
  },
};
