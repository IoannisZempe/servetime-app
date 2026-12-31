// Run the same bundled handler locally. Resolve and pin a public address for
// each HTTPS hop so a link can never connect the preview to a local service.
import './build.mjs';
import { createServer } from 'node:http';
import https from 'node:https';
import { resolve4 } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { readFile, mkdir } from 'node:fs/promises';
import { localDatabase } from './local-db.mjs';
const bundle = await readFile('dist/server/index.js');
const { default: worker } = await import('data:text/javascript;base64,' + bundle.toString('base64'));
const denied = new BlockList();
for (const cidr of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
]) {
  const [ip, bits] = cidr.split('/');
  denied.addSubnet(ip, Number(bits));
}
async function getPage(href, { headers, signal }) {
  const url = new URL(href);
  const addresses = await Promise.race([
    resolve4(url.hostname),
    new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(Error('Timeout')), { once: true }),
    ),
  ]);
  const ip = addresses.find((a) => !denied.check(a));
  if (!ip) throw Error('Not a public host');
  return new Promise((resolve, reject) => {
    const req = https.get(
      href,
      { signal, headers, agent: false, family: 4, lookup: (_host, _opts, cb) => cb(null, ip, 4) },
      (res) => {
        const transforms = { br: createBrotliDecompress, gzip: createGunzip, deflate: createInflate };
        const encoding = res.headers['content-encoding'];
        const make = Object.hasOwn(transforms, encoding) ? transforms[encoding] : null;
        const stream = make ? res.pipe(make()) : res;
        resolve(
          new Response([204, 205, 304].includes(res.statusCode) ? null : Readable.toWeb(stream), {
            status: res.statusCode,
            headers: res.headers,
          }),
        );
      },
    );
    req.on('error', reject);
  });
}
const port = Number(process.env.PORT || 43127);
const origin = 'http://127.0.0.1:' + port;
await mkdir('.local-data', { recursive: true, mode: 0o700 });
const DB = localDatabase('.local-data/servetime.sqlite');
createServer(async (req, res) => {
  try {
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const streaming = !['GET', 'HEAD'].includes(req.method);
    const localOrigin = 'http://' + req.headers.host;
    const request = new Request(localOrigin + req.url, {
      method: req.method,
      headers: req.headers,
      ...(streaming ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    });
    const response = await worker.fetch(request, {
      getPage,
      DB,
      // Local preview is bound exclusively to the user's loopback interface.
      isLocalOwner: () =>
        req.socket.remoteAddress === '127.0.0.1' &&
        ['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site']) &&
        (!req.headers.origin || req.headers.origin === localOrigin),
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Preview error');
  }
}).listen(port, '127.0.0.1', () => console.log(origin + '/'));
