import { createHash, timingSafeEqual } from 'node:crypto';
import { lstatSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import { localDatabase } from './local-db.mjs';

export function webRequest(req, url, headers = req.headers) {
  const streaming = !['GET', 'HEAD'].includes(req.method);
  return new Request(url, {
    method: req.method,
    headers,
    ...(streaming ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
  });
}

const digest = (token) => createHash('sha256').update(token).digest();
const privateHeaders = { 'cache-control': 'private, no-store', 'x-frame-options': 'DENY' };

// Use behind an HTTPS endpoint configured to route only this public hostname.
// The proxy's incoming headers cannot grant privileges or select a rate-limit bucket.
export function productionServer(env, worker, getPage) {
  const domain = env.SERVETIME_DOMAIN || env.RAILWAY_PUBLIC_DOMAIN;
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    throw Error(
      'Set SERVETIME_DOMAIN to your lowercase public HTTPS hostname without a scheme, port or path.',
    );
  const origin = 'https://' + domain;
  const port = Number(env.PORT);
  if (!/^\d+$/.test(env.PORT) || port < 1 || port > 65535) throw Error('Set PORT to 1–65535.');
  const mount = env.RAILWAY_VOLUME_MOUNT_PATH;
  if (!mount || !isAbsolute(mount) || !statSync(mount, { throwIfNoEntry: false })?.isDirectory())
    throw Error('Set RAILWAY_VOLUME_MOUNT_PATH to an existing absolute persistent directory.');
  const file = join(mount, 'servetime.sqlite');
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw Error('The SQLite database must be a regular file.');
  const DB = localDatabase(file);
  const password = env.SERVETIME_ADMIN_PASSWORD;
  const expected = /^[!-~]{32,}$/.test(password)
    ? digest(Buffer.from('owner:' + password).toString('base64'))
    : null;

  async function handle(req) {
    if (req.url === '/healthz') {
      const status = ['GET', 'HEAD'].includes(req.method) ? 200 : 405;
      return new Response(null, { status, headers: { 'cache-control': 'no-store' } });
    }
    if (req.headers.host !== domain || req.headersDistinct?.host?.length > 1 || !req.url.startsWith('/'))
      return new Response(null, { status: 403 });

    // Use the same normalized path for authorization and routing. Forward only
    // the headers used by the worker's same-origin JSON submission checks.
    const url = new URL(origin + req.url);
    const ownerRoute = /^\/(?:api\/)?insights(?:[./]|$)/.test(url.pathname);
    if (ownerRoute) {
      if (!expected) return new Response(null, { status: 503, headers: privateHeaders });
      const token = /^Basic +([A-Za-z0-9+/]+={0,2})$/i.exec(req.headers.authorization)?.[1];
      if (
        !token ||
        req.headersDistinct?.authorization?.length > 1 ||
        !timingSafeEqual(expected, digest(token))
      )
        return new Response(null, {
          status: 401,
          headers: {
            ...privateHeaders,
            'www-authenticate': 'Basic realm="ServeTime owner", charset="UTF-8"',
          },
        });
    }
    const headers = new Headers();
    for (const name of ['origin', 'sec-fetch-site', 'content-type']) {
      if (req.headers[name] !== undefined) headers.set(name, req.headers[name]);
    }
    if (url.pathname.startsWith('/ocr/') && req.headers['accept-encoding'])
      headers.set('accept-encoding', req.headers['accept-encoding']);
    const response = await worker.fetch(webRequest(req, url, headers), {
      DB,
      getPage,
      clientAddress: null,
      authorize: () => ({ status: ownerRoute ? 200 : 403 }),
    });
    if (ownerRoute) {
      for (const [name, value] of Object.entries(privateHeaders)) response.headers.set(name, value);
    }
    return response;
  }
  return { port, handle, close: () => DB.close() };
}
