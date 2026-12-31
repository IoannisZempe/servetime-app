import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Duplex, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { constants, createBrotliCompress } from 'node:zlib';

// Keep the optional reader outside the embedded app and its install-time cache.
// Change the versioned URL and service worker list whenever these files change.
const prefix = '/ocr/v1/';
const assets = new Map([
  ['ort.mjs', 'text/javascript'],
  ['ort-wasm-simd-threaded.mjs', 'text/javascript'],
  ['ort-wasm-simd-threaded.wasm', 'application/wasm'],
  ['det.onnx', 'application/octet-stream'],
  ['rec.onnx', 'application/octet-stream'],
  ['dict.json', 'application/json'],
]);
const root = fileURLToPath(new URL('../ocr/v1/', import.meta.url));
const missing = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });

function acceptsBrotli(headers) {
  return headers
    .get('accept-encoding')
    ?.split(',')
    .some((item) => {
      const match = /^\s*br\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(item);
      return match && Number(match[1] ?? 1) > 0;
    });
}

function streamFile(file, compress) {
  const body = Readable.toWeb(createReadStream(file), { strategy: { highWaterMark: 1 } });
  if (!compress) return body;
  const encoder = createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
  return body.pipeThrough(Duplex.toWeb(encoder));
}

export function withOcrAssets(app, directory = root) {
  return {
    async fetch(request, bindings) {
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith('/ocr/')) return app.fetch(request, bindings);
      if (!pathname.startsWith(prefix)) return missing();
      const name = pathname.slice(prefix.length);
      const mime = assets.get(name);
      if (!mime) return missing();
      if (!['GET', 'HEAD'].includes(request.method))
        return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
      const file = join(directory, name);
      const info = await lstat(file).catch(() => null);
      if (!info?.isFile() || !info.size) return missing();
      const wasm = mime === 'application/wasm';
      const compress = wasm && acceptsBrotli(request.headers);
      const body = request.method === 'HEAD' ? null : streamFile(file, compress);
      return new Response(body, {
        headers: {
          ...(wasm && { vary: 'Accept-Encoding' }),
          ...(compress ? { 'content-encoding': 'br' } : { 'content-length': String(info.size) }),
          'content-type': mime,
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
          'cross-origin-resource-policy': 'same-origin',
        },
      });
    },
  };
}
