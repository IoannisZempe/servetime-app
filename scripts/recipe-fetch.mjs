import { get as httpsGet } from 'node:https';
import { resolve4 } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { Readable, pipeline } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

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

async function publicAddress(hostname, signal, resolve) {
  signal.throwIfAborted();
  let onAbort;
  const stop = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const addresses = await Promise.race([resolve(hostname), stop]);
    const ip = addresses.find((address) => isIPv4(address) && !denied.check(address));
    if (!ip) throw Error('Not a public host');
    return ip;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

function pageResponse(res) {
  const status = res.statusCode;
  const headers = new Headers();
  for (const key of ['content-type', 'location']) {
    if (res.headers[key]) headers.set(key, res.headers[key]);
  }
  if (status >= 300 || [204, 205].includes(status)) {
    res.destroy();
    return new Response(null, { status, headers });
  }
  const encoding = (res.headers['content-encoding'] || 'identity').trim().toLowerCase();
  const transforms = { br: createBrotliDecompress, gzip: createGunzip, deflate: createInflate };
  if (encoding === 'identity') return new Response(Readable.toWeb(res), { status, headers });
  if (!Object.hasOwn(transforms, encoding)) throw Error('Unsupported content encoding');
  const decoded = transforms[encoding]();
  const response = new Response(Readable.toWeb(decoded), { status, headers });
  // The consumer gets stream errors through the response body. Pipeline tears
  // down both ends on a network failure, malformed data or a size-limit cancel.
  pipeline(res, decoded, (error) => {
    if (error && !decoded.destroyed) decoded.destroy(error);
  });
  return response;
}

// Each redirect gets a fresh resolution. Connect only to that checked address
// while retaining the original hostname for HTTPS certificate verification.
export function recipeFetcher({ resolve = resolve4, get = httpsGet } = {}) {
  return async (href, { headers, signal }) => {
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) throw Error('Expected HTTPS');
    const ip = await publicAddress(url.hostname, signal, resolve);
    signal.throwIfAborted();
    return new Promise((resolvePage, reject) => {
      const req = get(
        href,
        {
          headers,
          signal,
          agent: false,
          family: 4,
          lookup: (_hostname, _options, done) => done(null, ip, 4),
        },
        (res) => {
          res.on('error', reject);
          try {
            resolvePage(pageResponse(res));
          } catch (error) {
            res.destroy();
            reject(error);
          }
        },
      );
      req.on('error', reject);
    });
  };
}
