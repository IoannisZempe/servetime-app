import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// These hashes cover the exact distributed bytes, including line endings.
// See ocr/README.md for the source revisions and dictionary generation.
const files = {
  'det.onnx': 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d',
  'dict.json': 'ef84489f927fb92b64714c7f110404e5bfb83c4067bd609fe4c41d5f23e25659',
  'ort-wasm-simd-threaded.mjs': '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  'ort-wasm-simd-threaded.wasm': '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
  'ort.mjs': 'c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234',
  'rec.onnx': 'b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f',
};

for (const [file, digest] of Object.entries(files)) {
  test('menu reader SHA-256 matches ' + file, async () => {
    const bytes = await readFile(new URL('../ocr/v1/' + file, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  });
}
