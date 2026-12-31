import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { gzipSync, deflateSync, brotliCompressSync } from 'node:zlib';
import { recipeFetcher } from '../scripts/recipe-fetch.mjs';

const source = 'https://food.example/meal';
const download = (read, signal = new AbortController().signal) => read(source, { headers: {}, signal });
function fixture(encoding, stream) {
  return recipeFetcher({
    resolve: async () => ['127.0.0.1', '1.1.1.1'],
    get(url, options, respond) {
      assert.equal(url, source);
      assert.equal(options.agent, false);
      options.lookup('food.example', {}, (err, ip, family) => {
        assert.ifError(err);
        assert.equal(ip, '1.1.1.1');
        assert.equal(family, 4);
      });
      stream.statusCode = 200;
      stream.headers = { 'content-encoding': encoding, 'content-type': 'text/html' };
      queueMicrotask(() => respond(stream));
      return new EventEmitter();
    },
  });
}
test('network adapter uses a checked address and decodes mixed-case compression', async () => {
  for (const [encoding, encode] of [
    ['GZip', gzipSync],
    [' DEFLATE ', deflateSync],
    ['Br', brotliCompressSync],
    ['identity', (data) => data],
  ]) {
    const stream = Readable.from([encode(Buffer.from('recipe'))]);
    const res = await download(fixture(encoding, stream));
    assert.equal(await res.text(), 'recipe');
  }
});
test('bad compression and interrupted upstream readers fail on the body without crashing', async () => {
  const bad = await download(fixture('gzip', Readable.from([Buffer.from('bad')])));
  await assert.rejects(bad.text());
  const broken = Readable.from(
    (async function* () {
      yield Buffer.from('not finished');
      throw Error('interrupted');
    })(),
  );
  const res = await download(fixture('br', broken));
  await assert.rejects(res.text());
  await assert.rejects(download(fixture('unknown', Readable.from([]))), /encoding/);
});
test('local network adapter refuses non-public addresses and observes early cancellation', async () => {
  let lookups = 0;
  const read = recipeFetcher({
    resolve: async () => {
      lookups++;
      return ['localhost', '127.0.0.1', '169.254.1.1', '::1', '10.0.0.1'];
    },
    get: () => assert.fail('Must not initiate a connection'),
  });
  await assert.rejects(download(read, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(lookups, 0);
  await assert.rejects(download(read), /public host/);
  assert.equal(lookups, 1);
});
