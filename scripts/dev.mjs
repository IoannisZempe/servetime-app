// The default preview is loopback-only. Public personal installs have no DB,
// report access or feedback API, even when running behind a local proxy.
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { localDatabase } from './local-db.mjs';
import { withOcrAssets } from './ocr-assets.mjs';
import { recipeFetcher } from './recipe-fetch.mjs';
import { productionServer, webRequest } from './production.mjs';

const personal = process.argv.includes('--personal');
const production = process.argv.includes('--production');
if (personal && production) throw Error('Choose either --personal or --production.');
await import('./build.mjs');
const { default: app } = await import(new URL('../dist/server/index.js', import.meta.url));
const worker = withOcrAssets(app);
const getPage = recipeFetcher();
const deployment = production ? productionServer(process.env, worker, getPage) : null;
const port = deployment?.port ?? Number(process.env.PORT || 43127);
const domain = process.env.SERVETIME_DOMAIN || process.env.RAILWAY_PUBLIC_DOMAIN;
if (
  personal &&
  (!domain ||
    !/^[a-z0-9.-]+$/i.test(domain) ||
    !domain.includes('.') ||
    new URL('https://' + domain).host !== domain)
) {
  throw Error('Set SERVETIME_DOMAIN to your public HTTPS hostname without a scheme, port or path.');
}
const origin = personal ? 'https://' + domain : 'http://127.0.0.1:' + port;
let DB;
if (!personal && !production) {
  await mkdir('.local-data', { recursive: true, mode: 0o700 });
  DB = localDatabase('.local-data/servetime.sqlite');
}
async function preview(req) {
  const hosts = personal ? [domain] : ['127.0.0.1:' + port, 'localhost:' + port];
  if (!hosts.includes(req.headers.host) || !req.url.startsWith('/')) {
    return new Response(null, { status: 403 });
  }
  const localOrigin = personal ? origin : 'http://' + req.headers.host;
  return worker.fetch(webRequest(req, localOrigin + req.url), {
    getPage,
    DB,
    clientAddress: personal ? null : req.socket.remoteAddress,
    authorize() {
      const allowed =
        !personal &&
        req.socket.remoteAddress === '127.0.0.1' &&
        ['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site']) &&
        (!req.headers.origin || req.headers.origin === localOrigin);
      return { status: allowed ? 200 : 403 };
    },
  });
}
const handle = deployment?.handle ?? preview;
const server = createServer(async (req, res) => {
  try {
    const response = await handle(req);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), res);
    else res.end();
  } catch (error) {
    // Keep diagnostics useful without logging request content or private URLs.
    if (!production) console.error('ServeTime request failed', error.name, error.code || '');
    if (res.headersSent || res.destroyed) return res.destroy();
    res.writeHead(500);
    res.end('Server error');
  }
});
server.on('close', () => {
  deployment?.close();
  DB?.close();
});
server.listen(port, personal || production ? '0.0.0.0' : '127.0.0.1', () => {
  if (!production) console.log(origin + '/');
});
