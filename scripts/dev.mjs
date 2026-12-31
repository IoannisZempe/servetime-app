// The default preview is loopback-only. Public personal installs have no DB,
// report access or feedback API, even when running behind a local proxy.
import './build.mjs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { mkdir } from 'node:fs/promises';
import { localDatabase } from './local-db.mjs';
import { recipeFetcher } from './recipe-fetch.mjs';
const { default: worker } = await import(new URL('../dist/server/index.js', import.meta.url));
const getPage = recipeFetcher();
const port = Number(process.env.PORT || 43127);
const personal = process.argv.includes('--personal');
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
if (!personal) {
  await mkdir('.local-data', { recursive: true, mode: 0o700 });
  DB = localDatabase('.local-data/servetime.sqlite');
}
createServer(async (req, res) => {
  try {
    const hosts = personal ? [domain] : ['127.0.0.1:' + port, 'localhost:' + port];
    if (!hosts.includes(req.headers.host) || !req.url.startsWith('/')) {
      res.writeHead(403);
      res.end();
      return;
    }
    const streaming = !['GET', 'HEAD'].includes(req.method);
    const localOrigin = personal ? origin : 'http://' + req.headers.host;
    const request = new Request(localOrigin + req.url, {
      method: req.method,
      headers: req.headers,
      ...(streaming ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    });
    const response = await worker.fetch(request, {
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
    const body = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(body);
  } catch (error) {
    // Keep diagnostics useful without logging request content or private URLs.
    console.error('ServeTime request failed', error.name, error.code || '');
    if (!res.headersSent) res.writeHead(500);
    res.end('Server error');
  }
}).listen(port, personal ? '0.0.0.0' : '127.0.0.1', () => console.log(origin + '/'));
