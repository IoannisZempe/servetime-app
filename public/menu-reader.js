// On-device text detection and line recognition. The only network requests
// are GETs for the local runtime, models and character table.
'use strict';
const base = '/ocr/v1/';
const progress = (message) => postMessage({ message });
const context = (width, height) =>
  new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });

function pixels(ort, ctx, detector = false, width = ctx.canvas.width) {
  const { height } = ctx.canvas;
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const stride = ctx.canvas.width * height;
  const tensor = new Float32Array(stride * 3);
  const mean = detector ? [0.485, 0.456, 0.406] : [0.5, 0.5, 0.5];
  const std = detector ? [0.229, 0.224, 0.225] : [0.5, 0.5, 0.5];
  for (let i = 0; i < height; i++) {
    for (let x = 0; x < width; x++) {
      const n = i * ctx.canvas.width + x,
        p = 4 * (i * width + x);
      for (let c = 0; c < 3; c++) tensor[c * stride + n] = (rgba[p + 2 - c] / 255 - mean[c]) / std[c];
    }
  }
  return new ort.Tensor('float32', tensor, [1, 3, height, ctx.canvas.width]);
}

// Each connected region of the probability map is the core of one text line.
// Fit its long axis so that a slightly tilted menu reads horizontally.
function textBoxes(map, w, h) {
  const stack = new Int32Array(w * h),
    used = new Uint8Array(w * h),
    boxes = [];
  for (let i = 0; i < map.length; i++) {
    if (used[i] || map[i] < 0.3) continue;
    let n = 1,
      sx = 0,
      sy = 0,
      xx = 0,
      yy = 0,
      xy = 0,
      score = 0;
    stack[0] = i;
    used[i] = 1;
    for (let j = 0; j < n; j++) {
      const p = stack[j],
        x = p % w,
        y = Math.floor(p / w);
      score += map[p];
      sx += x;
      sy += y;
      xx += x * x;
      yy += y * y;
      xy += x * y;
      for (let row = -1; row <= 1; row++)
        for (let col = -1; col <= 1; col++) {
          const a = p + row * w + col;
          if (x + col >= 0 && x + col < w && a >= 0 && a < map.length && !used[a] && map[a] >= 0.3) {
            used[a] = 1;
            stack[n++] = a;
          }
        }
    }
    if (n < 26 || score / n < 0.53) continue;
    const cx = sx / n,
      cy = sy / n;
    let angle = 0.5 * Math.atan2(2 * (xy / n - cx * cy), xx / n - cx * cx - yy / n + cy * cy);
    if (Math.abs(angle) > 0.48) angle = 0;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    let L = Infinity,
      R = -Infinity,
      T = Infinity,
      B = -Infinity;
    for (let j = 0; j < n; j++) {
      const x = (stack[j] % w) - cx,
        y = Math.floor(stack[j] / w) - cy;
      const a = x * cos + y * sin,
        b = y * cos - x * sin;
      L = Math.min(L, a);
      R = Math.max(R, a);
      T = Math.min(T, b);
      B = Math.max(B, b);
    }
    const width = R - L + 1,
      height = B - T + 1;
    if (width < 6 || height < 3 || height > width * 1.6) continue;
    const pad = (0.72 * width * height) / (width + height);
    boxes.push({
      x: cx + ((R + L) * cos - (B + T) * sin) / 2,
      y: cy + ((R + L) * sin + (B + T) * cos) / 2,
      width: width + pad * 2,
      height: height + pad * 2,
      angle,
    });
  }
  return boxes.sort((a, b) => a.y - b.y);
}

function decode(result, alphabet) {
  const n = result.dims.at(-1),
    v = result.data;
  if (n !== alphabet.length) throw Error('Reader character table mismatch');
  let text = '',
    prev = -1,
    score = 0,
    count = 0;
  for (let p = 0; p < v.length; p += n) {
    let best = 0;
    for (let i = 1; i < n; i++) if (v[p + i] > v[p + best]) best = i;
    if (best !== 0 && prev !== best) {
      text += alphabet[best];
      score += v[p + best];
      count++;
    }
    prev = best;
  }
  return { text: text.trim(), confidence: score / (count || 1) };
}
function order(lines) {
  const groups = [];
  for (const line of lines) {
    const same = groups.find((g) => Math.abs(g.y - line.y) < Math.min(line.height, g.height) * 0.48);
    if (same) same.items.push(line);
    else groups.push({ y: line.y, height: line.height, items: [line] });
  }
  return groups
    .map((g) =>
      g.items
        .sort((a, b) => a.x - b.x)
        .map((l) => l.text)
        .join(' '),
    )
    .join('\n');
}

async function file(name) {
  const response = await fetch(base + name);
  if (!response.ok) throw Error('Reader files unavailable');
  return response;
}
async function scan(input) {
  progress('Loading the menu reader…');
  const ort = await import(base + 'ort.mjs');
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL(base, location.origin).href;
  ort.env.wasm.proxy = false;
  const options = {
    executionProviders: ['wasm'],
    logSeverityLevel: 3,
    enableCpuMemArena: false,
    enableMemPattern: false,
  };
  const session = async (name) =>
    ort.InferenceSession.create(await (await file(name)).arrayBuffer(), options);
  const [det, rec, alphabet] = await Promise.all([
    session('det.onnx'),
    session('rec.onnx'),
    file('dict.json').then((r) => r.json()),
  ]);
  progress('Finding the lines on your menu…');
  const src = context(input.width, input.height);
  src.putImageData(input, 0, 0);
  const ratio = Math.min(1, 832 / Math.max(input.width, input.height));
  const size = (n) => Math.max(32, 32 * Math.round((n * ratio) / 32));
  const w = size(input.width),
    h = size(input.height);
  const small = context(w, h);
  small.drawImage(src.canvas, 0, 0, w, h);
  const infer = async (model, tensor) =>
    (await model.run({ [model.inputNames[0]]: tensor }))[model.outputNames[0]];
  const regions = await infer(det, pixels(ort, small, true));
  const boxes = textBoxes(regions.data, regions.dims.at(-1), regions.dims.at(-2));
  await det.release();
  const lines = [];
  const max = 32;
  for (const [i, box] of boxes.slice(0, max).entries()) {
    progress('Reading line ' + (i + 1) + ' of ' + Math.min(boxes.length, max) + '…');
    const width = Math.max(16, Math.min(1280, Math.round((48 * box.width) / box.height)));
    const row = context(Math.max(320, width), 48);
    row.fillStyle = 'white';
    row.fillRect(0, 0, width, 48);
    row.translate(width / 2, 24);
    row.scale(width / box.width, 48 / box.height);
    row.rotate(-box.angle);
    row.translate(-box.x, -box.y);
    row.drawImage(src.canvas, 0, 0, w, h);
    const line = decode(await infer(rec, pixels(ort, row, false, width)), alphabet);
    if (line.confidence >= 0.38 && /[\p{Letter}\d]/u.test(line.text)) lines.push({ ...box, ...line });
  }
  await rec.release();
  return {
    text: order(lines),
    uncertain: lines.some((l) => l.confidence < 0.86) || lines.length < boxes.length,
    truncated: boxes.length > max,
  };
}
onmessage = async ({ data }) => {
  try {
    postMessage({ result: await scan(data) });
  } catch {
    postMessage({ error: true });
  }
};
