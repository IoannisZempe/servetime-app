# Menu reader assets

[ServeTime’s menu reader](../public/menu-reader.js) loads these six files from `/ocr/v1/` to recognize text in the browser. The files total about 27.6 MB before compression. The reader runs the models locally and sends no photos to the model publishers.

## PaddleOCR models

The two ONNX models and the derived character table are distributed under the [Apache License 2.0](Paddle-LICENSE.txt). The links below point to the exact upstream revisions.

| File | Source and changes |
| --- | --- |
| `det.onnx` | [PaddlePaddle/PP-OCRv5_mobile_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx/tree/e6f4fa85f00e168c862bc462aebca69eef9b3d3d) detects text regions. Only the filename changed. |
| `rec.onnx` | [PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/tree/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b) reads English text. Only the filename changed. |
| `dict.json` | Derived from the English recognizer’s `character_dict`. The table preserves the original character order, with an empty string prepended for the CTC blank and a single space appended. |

To reproduce the table, write `JSON.stringify(['', ...character_dict, ' ']) + '\n'` as UTF-8. The 438 entries correspond to the recognizer’s output indices. Keep the table and recognizer together when updating.

## ONNX Runtime Web

The browser runtime comes from the `dist/` directory of [onnxruntime-web 1.31.1](https://www.npmjs.com/package/onnxruntime-web/v/1.31.1). Microsoft distributes it under the [MIT license](ONNX-LICENSE.txt). Keep its [third-party notices](ONNX-NOTICES.txt) with the runtime.

| File | Upstream filename |
| --- | --- |
| `ort.mjs` | `ort.wasm.min.mjs` |
| `ort-wasm-simd-threaded.mjs` | `ort-wasm-simd-threaded.mjs` |
| `ort-wasm-simd-threaded.wasm` | `ort-wasm-simd-threaded.wasm` |

## Checking a copy

Run `node --test tests/reader-files.test.mjs` from the repository root. It compares all six files against pinned SHA-256 digests without downloading anything. Git treats the files as binary to keep their bytes identical across platforms. For an intentional upgrade, verify the upstream sources and licenses first, then update the paths, digests and documentation together.
