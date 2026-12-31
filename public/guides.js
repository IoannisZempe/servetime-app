// Illustrated techniques. Each frame is drawn from geometry, elapsed time and
// the step metadata. The preview and the encoder share exactly the same scene.
(function () {
  'use strict';
  const W = 560,
    H = 254,
    PI = Math.PI,
    tau = 2 * PI;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let c,
    frame = 0,
    stop = null;
  const clamp = (t) => Math.max(0, Math.min(1, t));
  const ease = (t) => {
    const x = clamp(t);
    return x * x * (3 - 2 * x);
  };
  const mix = (from, to, n) => from + (to - from) * n;
  const sin = Math.sin,
    cos = Math.cos;
  function layer(x, y, angle, scale, fn) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(scale, scale);
    fn();
    c.restore();
  }
  function color(fill, stroke, w = 1) {
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.lineWidth = w;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  function rect(x, y, w, h, r, fill, line, lw) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    color(fill, line, lw);
  }
  function oval(x, y, rx, ry, fill, edge, width, rot = 0) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, tau);
    color(fill, edge, width);
  }
  function path(points, fill, edge, width = 1, closed = true) {
    c.beginPath();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i === 0) c.moveTo(...p);
      else if (p.length === 2) c.lineTo(...p);
      else if (p.length === 4) c.quadraticCurveTo(...p);
      else c.bezierCurveTo(...p);
    }
    if (closed) c.closePath();
    color(fill, edge, width);
  }
  const line = (pts, edge, width = 1) => path(pts, null, edge, width, false);
  function gradient(x, y, x1, y1, colors) {
    const g = c.createLinearGradient(x, y, x1, y1);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function label(t, x, y, size, fill = '#254630') {
    c.fillStyle = fill;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold ' + size + 'px Arial';
    c.fillText(t, x, y);
  }
  function badge(t, x, y, w) {
    rect(x - w / 2, y - 17, w, 34, 10, '#204b3c');
    label(t, x, y + 1, 17, 'white');
  }
  function shadow(x, y, rx, ry, alpha = 0.16) {
    layer(x, y, 0, 1, () => {
      c.scale(rx / ry, 1);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, ry);
      g.addColorStop(0, 'rgba(63,47,24,' + alpha + ')');
      g.addColorStop(1, 'rgba(63,47,24,0)');
      oval(0, 0, ry, ry, g);
    });
  }
  function base() {
    rect(0, 0, W, H, 0, gradient(0, 0, W, H, ['#f2eddf', '#f6f1e7', '#eee9db']));
    layer(6, -45, -0.28, 1, () => {
      rect(-40, -20, 104, 380, 3, '#c7d7c3');
      for (let i = 0; i < 35; i++)
        line(
          [
            [-30, 8 * i],
            [64, 8 * i],
          ],
          '#f7f4e74d',
          2,
        );
      for (let i = 0; i < 9; i++)
        line(
          [
            [-32 + i * 12, -20],
            [-32 + i * 12, 340],
          ],
          '#edfaec80',
          3,
        );
      line(
        [
          [52, -15],
          [52, 340],
        ],
        '#618771',
        2,
      );
      line(
        [
          [57, -15],
          [57, 340],
        ],
        '#618771',
        1,
      );
    });
    for (let i = 0; i < 85; i++) oval((i * 97) % 565, (i * i * 31 + 21) % 257, 1, 0.65, '#bfac7e44');
  }
  function herb(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      line(
        [
          [-30, 0],
          [0, -3],
          [31, 0],
        ],
        '#436238',
        2.4,
      );
      for (let j = 0; j < 7; j++) {
        const h = 7 * j - 22;
        for (const d of [-1, 1])
          path(
            [
              [h, -1],
              [h + 3, d * 10, h + 15, d * 12],
              [h + 9, d * 1, h, -1],
            ],
            j % 2 ? '#44713d' : '#628444',
          );
      }
    });
  }
  function lemon(x, y, a, s) {
    layer(x, y, a, s, () => {
      oval(0, 4, 30, 30, '#d39226');
      oval(0, 0, 30, 30, '#ffc347');
      oval(0, 0, 26, 26, '#fff6ca');
      for (let k = 0; k < 8; k++) {
        c.beginPath();
        c.moveTo(0, 0);
        c.arc(0, 0, 23, (k * PI) / 4 + 0.06, ((k + 1) * PI) / 4 - 0.06);
        c.closePath();
        color(k % 2 ? '#ffe075' : '#ffce44');
      }
      oval(0, 0, 3, 3, '#fff8df');
    });
  }
  function board() {
    shadow(270, 218, 250, 42, 0.25);
    rect(65, 49, 423, 173, 29, '#b47643', '#945b33', 1.8);
    rect(65, 38, 423, 172, 29, gradient(65, 40, 490, 190, ['#e7b878', '#f2ca91', '#e6af6b']), '#bc8146', 2);
    rect(75, 48, 403, 152, 20, null, '#cc945766', 3);
    for (let j = 0; j < 11; j++) {
      const v = 56 + j * 13;
      line(
        [
          [84 + (j % 3) * 7, v],
          [176, v + 3, 315, v - 3, 464 - (j % 4) * 7, v + 1],
        ],
        '#93552e1a',
        1.6,
      );
    }
    rect(89, 96, 11, 52, 5.5, '#99532e');
    rect(90, 99, 10, 49, 5, '#eadac0');
    herb(467, 216, -0.62, 1.1);
    herb(505, 188, -1.23, 0.86);
  }
  function tray() {
    shadow(283, 209, 221, 47, 0.23);
    rect(64, 101, 432, 60, 15, '#2d4d47');
    rect(75, 114, 409, 34, 7, '#eee8d7');
    rect(92, 35, 376, 193, 25, '#314b45', '#2c433f', 2);
    rect(91, 29, 378, 191, 25, gradient(100, 30, 450, 210, ['#8caa99', '#4b7465', '#739485']), '#36564e', 2);
    rect(103, 41, 354, 167, 18, '#243f3d', '#abc0ad', 1.4);
    rect(111, 49, 338, 151, 14, '#efe0c4');
    for (const [x, y, a] of [
      [120, 59, 1],
      [440, 56, -1],
      [118, 190, -1],
      [440, 190, 1],
    ])
      line(
        [
          [x - 8, y + 5 * a],
          [x + 10, y - 4 * a],
        ],
        '#c5aa7d',
        1.5,
      );
  }
  function cube(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      oval(1, 6, 25, 21, '#8e4f2244');
      path(
        [
          [-20, 14],
          [-22, -4],
          [-14, -21],
          [13, -20],
          [23, -8],
          [20, 12],
          [12, 21],
          [-9, 22],
        ],
        gradient(-15, -18, 14, 24, ['#fff0a7', '#efa638', '#c97721']),
        '#b5722c',
        1.5,
      );
      path(
        [
          [-20, 0],
          [-13, -18],
          [11, -17],
          [19, -8],
          [12, 8],
          [-15, 12],
        ],
        '#ffda70',
      );
      line(
        [
          [-13, -14],
          [4, -15],
        ],
        '#fff0ae',
        3,
      );
      oval(10, 12, 4, 2, '#b27029');
      oval(12, -5, 1.5, 2, '#c78231');
    });
  }
  function carrot(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      oval(1, 3, 22, 12, '#ba4a20');
      oval(0, 0, 22, 12, '#f77a26', '#cb5821', 1.2);
      oval(0, 0, 13, 6, '#ffb43f');
      line(
        [
          [-10, -7],
          [7, -10],
        ],
        '#ffb486',
        1.9,
      );
    });
  }
  function floret(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      path(
        [
          [-6, 21],
          [-5, 4],
          [-14, -6],
          [13, -5],
          [6, 6],
          [5, 21],
        ],
        '#8eb444',
        '#457637',
        1.5,
      );
      line(
        [
          [0, 15],
          [0, 2],
          [9, -7],
        ],
        '#d2dd70',
        2.7,
      );
      for (const [dx, dy, r] of [
        [-13, -8, 10],
        [13, -8, 11],
        [1, -15, 14],
        [-5, -6, 9],
        [7, -6, 8],
      ]) {
        oval(dx, dy, r, r, '#306c39');
        oval(dx - 1, dy - 3, r * 0.87, r * 0.84, '#509339');
        oval(dx - 2, dy - 6, r * 0.57, r * 0.42, '#85b539');
        oval(dx + 3, dy - 3, 1.8, 1.8, '#457d3b');
      }
    });
  }
  function mushroom(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      path(
        [
          [-7, -1],
          [-9, 17],
          [9, 17],
          [7, -1],
        ],
        '#f5d9b2',
        '#82583d',
        1.5,
      );
      path(
        [
          [-24, 0],
          [-24, -27, 24, -27, 24, 0],
          [24, 8, -24, 8, -24, 0],
        ],
        '#b77f51',
        '#754934',
        1.6,
      );
      line(
        [
          [-17, -7],
          [-12, -14, -3, -14],
        ],
        '#e4b475',
        3,
      );
    });
  }
  function chicken(x, y, a, s = 1) {
    layer(x, y, a, s, () => {
      shadow(0, 11, 71, 55, 0.43);
      path(
        [
          [-54, -5],
          [-58, -29, -24, -48, 5, -42],
          [46, -46, 71, -8, 50, 21],
          [33, 42, 11, 46, -19, 38],
          [-46, 35, -55, 19, -54, -5],
        ],
        gradient(-20, -47, 21, 44, ['#fac168', '#dd7c32', '#a64019']),
        '#913e1e',
        2,
      );
      path(
        [
          [-46, -9],
          [-30, -39, 8, -43, 32, -31],
          [59, -10, 37, 15, 12, 25],
          [-15, 38, -57, 8, -46, -9],
        ],
        gradient(3, -38, 9, 26, ['#ffe3a1', '#ee9c47', '#c26128']),
      );
      line(
        [
          [-39, -13],
          [-26, -31, -10, -31],
        ],
        '#fff1bf',
        4,
      );
      for (let i = 0; i < 17; i++) {
        const dx = sin(i * 4.43) * (18 + i),
          dy = cos(i * 3.43) * 24;
        oval(dx, dy, 2 + (i % 4), 1.75, i % 3 ? '#a1431bc9' : '#82361ab0', null, 0, i);
      }
    });
  }
  function mainTray() {
    tray();
    chicken(188, 109, -0.6, 1.11);
    chicken(347, 104, 0.14, 1.14);
    chicken(266, 154, 0.16, 0.96);
    lemon(406, 160, 1, 0.86);
    lemon(137, 160, 0.4, 0.75);
    herb(212, 81, 0.32, 0.94);
    herb(319, 159, -0.56, 0.9);
    herb(367, 105, -1, 0.76);
  }
  function knife(x, y, a) {
    layer(x, y, a, 1, () => {
      path(
        [
          [-13, 108],
          [-14, 0],
          [22, 0],
          [26, 77, 2, 130, -12, 149],
        ],
        gradient(-14, 0, 25, 0, ['#f9ffff', '#b3c7c9', '#f6fbf9']),
        '#506567',
        1.6,
      );
      path(
        [
          [16, 2],
          [23, 2],
          [24, 76, 3, 125, -11, 146],
          [11, 90, 16, 2],
        ],
        '#f8fbf8',
      );
      rect(-15, -73, 25, 78, 7, '#2a453f', '#1f3a38', 1.5);
      rect(-15, -5, 26, 9, 2, '#94a6aa');
      oval(-3, -48, 3, 3, '#dfdbc3');
      oval(-3, -19, 3, 3, '#dfdbc3');
    });
  }
  function cut(t, type) {
    board();
    const carrotMode = type === 'slice';
    const count = 3,
      u = Math.min(2.999, t * 3.72),
      k = Math.floor(u),
      p = u - k;
    const down = ease((p - 0.12) / 0.32) - ease((p - 0.59) / 0.32),
      sep = ease((p - 0.46) / 0.34);
    for (let n = 0; n < 4; n++) {
      const gap = n > k ? 0 : n === k ? sep : 1;
      const x = 185 + n * 43 + (n < k ? -(k - n) * 11 : 0) - gap * 11;
      const y = 131 + gap * (n % 2 ? -6 : 7);
      layer(x, y, (n % 2 ? 1 : -1) * 0.12 * gap, 1, () => {
        if (carrotMode) {
          const l = 25 - n * 3;
          path(
            [
              [-22, -l],
              [22, 3 - l],
              [22, l - 3],
              [-22, l],
            ],
            '#f38529',
            '#c9571c',
            1.3,
          );
          oval(-20, 0, 6, l, '#ffbd50', '#d36524', 1.4);
          line(
            [
              [-9, -l + 7],
              [7, -l + 8],
            ],
            '#ffb156',
            3,
          );
        } else {
          const r = n === 0 ? [24, 3, 3, 24] : n === 3 ? [2, 22, 22, 2] : 2;
          rect(-21.7, -23, 44, 55, r, '#d39b43', '#ad7732', 1.1);
          rect(-21.7, -30, 43.5, 52, r, '#ffe493', '#c68c41', 1.2);
          line(
            [
              [-11, -22],
              [11, -22],
            ],
            '#fff1bc',
            3,
          );
        }
      });
    }
    if (carrotMode) {
      floret(420, 90, 0.35, 1.25);
      floret(399, 148, -0.47, 0.96);
      carrot(390, 105, -0.2, 0.9);
    } else {
      cube(412, 147, 0.15, 0.86);
      cube(399, 94, -0.43, 0.93);
      cube(445, 112, 0.07, 0.68);
    }
    const bladeX = 206 + 43 * (k + ease((p - 0.81) / 0.19));
    shadow(bladeX + 9, 134, 31, 68, 0.19);
    knife(bladeX, 32 + down * 32, -0.045 + 0.055 * down);
    if (!carrotMode) {
      badge('2 cm', 149, 66, 68);
      line(
        [
          [128, 95],
          [128, 88],
          [170, 88],
          [170, 95],
        ],
        '#346047',
        2,
      );
    }
  }
  function steam(t, x, y, scale = 1) {
    for (let i = 0; i < 4; i++) {
      const f = (t * 2 + i * 0.27) % 1;
      layer(x + (i - 1.5) * 41 * scale, y - 40 * f * scale, 0, scale, () => {
        c.globalAlpha = sin(f * PI) * 0.88;
        line(
          [
            [0, 0],
            [15, -14, -16, -23, 3, -38],
          ],
          '#a3ada4',
          7,
        );
        line(
          [
            [0, 0],
            [15, -14, -16, -23, 3, -38],
          ],
          'white',
          4.5,
        );
      });
    }
  }
  function heat(t) {
    const phase = ease((t - 0.05) / 0.55);
    shadow(280, 209, 188, 43, 0.35);
    rect(100, 47, 360, 164, 22, '#1f3934');
    rect(100, 42, 360, 161, 22, gradient(0, 42, 0, 194, ['#547469', '#345449']), '#294d42', 2);
    rect(124, 67, 153, 95, 12, '#1e322e', '#7c958b', 2);
    label(
      useF ? Math.round(68 + 332 * phase) + '°F' : Math.round(20 + 180 * phase) + '°C',
      200,
      113,
      36,
      '#ffcb86',
    );
    for (let i = 0; i < 10; i++) {
      let a = 2.2 + i * 0.55;
      line(
        [
          [366 + cos(a) * 56, 122 + sin(a) * 56],
          [366 + cos(a) * 62, 122 + sin(a) * 62],
        ],
        '#dce4d8',
        2.7,
      );
    }
    oval(366, 127, 47, 47, '#172d27');
    oval(366, 122, 47, 47, '#ebece6', '#263f36', 2);
    oval(366, 122, 39, 39, '#fafbf7', '#b8c2bb', 1.4);
    layer(366, 122, 2.2 + phase * 3.51, 1, () =>
      line(
        [
          [18, 0],
          [36, 0],
        ],
        '#c85025',
        6,
      ),
    );
    rect(146, 176, 112, 5, 3, '#233c36');
    if (phase > 0) rect(146, 176, phase * 112, 5, 3, '#feab62');
  }

  function roast(t) {
    tray();
    for (let i = 0; i < 15; i++) {
      const phase = ease((t - 0.03 * (i % 7)) / 0.43),
        a = i * 2.9;
      const x = mix(280 + cos(a) * 53, 151 + (i % 5) * 64, phase),
        y = mix(120 + sin(a) * 40, 76 + Math.floor(i / 5) * 49, phase);
      cube(x, y, cos(i * 74) * 0.62 + phase * 1.1, 0.94);
    }
    herb(182, 111, 0.58, 0.7);
    herb(329, 144, -0.54, 0.6);
    herb(377, 71, 0.34, 0.65);
  }
  function season(t) {
    mainTray();
    const x = 246 + 95 * cos(t * tau),
      y = 51 + 9 * sin(t * tau * 2);
    for (let i = 0; i < 32; i++) {
      const f = (t * 4 + 0.217 * i) % 1;
      const sx = 233 + 95 * cos((t - f / 4) * tau) + sin(i * 7) * 22;
      const sy = 69 + f * f * (52 + (i % 6) * 10);
      oval(sx, sy, 1.8, 2.1, i % 3 ? '#fffef3' : '#553522');
    }
    layer(x, y, -1 + 0.12 * sin(t * tau * 7), 1, () => {
      rect(-19, -50, 38, 78, 11, '#e6f0e9', '#38594c', 2);
      rect(-15, -29, 30, 51, 7, '#fffefa');
      rect(-19, 15, 39, 16, 5, '#809a8e', '#38594c', 2);
      for (const dx of [-11, 0, 11]) oval(dx, 25, 2.5, 2, '#214535');
    });
  }
  function pan(handle = false) {
    shadow(274, 213, 201, 37, 0.28);
    if (handle) {
      rect(388, 120, 165, 36, 16, '#2d453d');
      rect(411, 120, 132, 27, 13, '#4e6259');
      oval(520, 134, 13, 6, '#efebdc');
    } else {
      rect(58, 123, 443, 50, 21, '#2c4941');
      rect(70, 135, 420, 22, 10, '#eee8d7');
    }
    oval(272, 141, 175, 97, '#2f4d45');
    oval(272, 130, 176, 98, '#9bafa3', '#3d5a50', 2);
    oval(272, 130, 167, 90, '#243b37');
    oval(272, 134, 154, 79, '#3b5349');
    oval(272, 135, 143, 70, '#42594e');
  }
  function greens(t) {
    pan();
    for (let i = 0; i < 29; i++) {
      const a = i * 2.46,
        rad = Math.sqrt(i / 29);
      const x = 272 + 118 * cos(a) * rad,
        y = 132 + 59 * sin(a) * rad;
      if (i % 3 === 0) carrot(x, y, -a, 0.87);
      else if (i % 3 === 1) floret(x, y, a, 0.88);
      else
        layer(x, y, a, 0.8, () => {
          rect(-34, -5, 68, 11, 5, '#72a54c', '#254d2c', 1.5);
          line(
            [
              [-27, -2],
              [18, -2],
            ],
            '#bed57b',
            1.6,
          );
        });
    }
    const h = 87 * (1 - ease((t - 0.14) / 0.44) + ease((t - 0.84) / 0.16));
    layer(0, -h, 0, 1, () => {
      oval(272, 126, 171, 94, '#c7e1d177', '#a9bdb3', 5);
      oval(272, 118, 153, 82, '#e2efe330', '#ffffff94', 1.6);
      line(
        [
          [145, 106],
          [155, 65, 215, 54],
        ],
        '#f5fcf2cf',
        8,
      );
      oval(272, 112, 39, 21, '#375247');
      rect(242, 90, 60, 24, 10, '#314439');
      oval(272, 94, 30, 14, '#547567', '#284336', 1.5);
    });
    steam(t, 258, 75 - h * 0.3, 1.2);
  }
  function probe(t, key) {
    const poultry = key === 'chicken';
    if (poultry) mainTray();
    else {
      pan(true);
      protein(key, 0);
    }
    const a = ease((t - 0.06) / 0.39) - ease((t - 0.83) / 0.17);
    const x = 460 - a * 57,
      y = 20 + a * 44;
    const tipX = 375 - a * 100,
      tipY = 91 + a * 51;
    line(
      [
        [x, y],
        [tipX, tipY],
      ],
      '#38534e',
      8,
    );
    line(
      [
        [x, y - 1],
        [tipX, tipY - 1],
      ],
      '#e4eeee',
      4,
    );
    oval(tipX, tipY, 5, 4, '#532c1f');
    rect(x - 49, y - 19, 119, 51, 14, '#214a3b', '#f4f4e9', 2);
    rect(x - 40, y - 10, 74, 32, 5, '#e9f2d5');
    label(
      a > 0.94 ? (useF ? (poultry ? '165°F' : '145°F') : poultry ? '74°C' : '63°C') : useF ? '— °F' : '— °C',
      x - 3,
      y + 7,
      20,
    );
    oval(x + 50, y + 6, 7, 7, a > 0.94 ? '#b9e791' : '#f0aa71');
    steam(t, 173, 81, 0.8);
  }
  function protein(type, angle) {
    layer(274, 133, angle, 1, () => {
      if (type === 'salmon') {
        rect(-103, -42, 205, 96, 23, '#cd6944', '#a44729', 2);
        rect(-103, -52, 205, 96, 23, '#fa9163', '#bf5134', 2);
        for (let i = 0; i < 8; i++)
          line(
            [
              [-88 + 24 * i, -42],
              [-97 + 24 * i, -14, -65 + 24 * i, -8, -83 + 24 * i, 35],
            ],
            '#ffd4ae',
            5,
          );
      } else {
        path(
          [
            [-109, 11],
            [-98, -50, -65, -52, -20, -52],
            [33, -52, 108, -41, 106, -3],
            [105, 51, 36, 60, -26, 45],
            [-68, 45, -112, 51, -109, 11],
          ],
          '#a3512c',
          '#e29155',
          5,
        );
        for (let j = 0; j < 7; j++)
          line(
            [
              [-74 + 25 * j, -29],
              [-92 + 25 * j, 29],
            ],
            '#65341f',
            6,
          );
      }
      herb(53, 15, -0.7, 0.92);
    });
  }
  function cover(t, dish) {
    if (dish === 'chicken') mainTray();
    else if (dish === 'steak') {
      pan(true);
      protein('steak', 0);
    } else pan(false);
    const dy = (1 - ease((t - 0.05) / 0.43) + ease((t - 0.82) / 0.18)) * 180;
    layer(0, -dy, 0, 1, () => {
      path(
        [
          [81, 177],
          [128, 71],
          [359, 44],
          [472, 114],
          [477, 186],
          [260, 215],
        ],
        gradient(118, 77, 413, 183, ['#dce4e1', '#abbab9', '#f5faf7', '#a8b7b6']),
        '#6b8481',
        1.6,
      );
      path(
        [
          [82, 177],
          [185, 116],
          [361, 44],
          [464, 113],
          [284, 164],
        ],
        '#eaf1ee',
        '#94a6a4',
      );
      path(
        [
          [82, 177],
          [128, 71],
          [186, 116],
        ],
        '#bccdca',
      );
      path(
        [
          [186, 116],
          [128, 71],
          [361, 44],
        ],
        '#fafffd',
      );
      path(
        [
          [285, 163],
          [477, 186],
          [260, 215],
        ],
        '#90a4a3',
      );
      line(
        [
          [260, 214],
          [285, 163],
          [361, 44],
        ],
        '#fff',
        2,
      );
    });
    steam(t, 294, 88, 1.13);
  }
  function toss(t, key) {
    const salad = key === 'salad';
    if (salad) {
      shadow(277, 219, 206, 35, 0.28);
      oval(277, 139, 174, 95, '#627e75');
      oval(277, 130, 178, 97, '#e7f2e9', '#668476', 3);
      oval(277, 130, 161, 87, '#d7e5d5', '#9eb6a5', 1.7);
    } else pan(true);
    for (let j = 0; j < 40; j++) {
      let a = 2.4 * j + 1.9 * tau * ease(t) + 0.15 * sin(3 * tau * t + j),
        r = Math.sqrt(j / 40);
      let x = 273 + 118 * r * cos(a),
        y = 130 + 61 * r * sin(a);
      if (key === 'mushrooms') mushroom(x, y, a * 0.42, 0.76);
      else if (salad) {
        if (j % 5 === 0) {
          oval(x, y, 16, 14, '#d84927', '#8c4527', 1.5);
          oval(x - 3, y - 5, 6, 3, '#ffb084');
        } else {
          layer(x, y, a, 0.92, () => {
            oval(0, 0, 33, 17, j % 2 ? '#66a441' : '#a3c963', '#487840', 1.5);
            line(
              [
                [-27, 0],
                [20, 0],
              ],
              '#e9ecae',
              1.5,
            );
          });
        }
      } else if (key === 'rice' || key === 'water') {
        if (j === 0) oval(273, 131, 129, 62, '#eef2dc', '#b7c8b3', 3);
        for (let i = 0; i < 6; i++)
          oval(x + sin(i * 18) * 15, y + cos(i * 15) * 8, 6, 2.3, '#fffefa', '#d6d3bc', 0.7, a + i);
      } else {
        layer(x, y, a, 1, () => {
          rect(-21, -8, 42, 16, 6, key === 'pasta' ? '#eb8b36' : '#eebb58', '#a95925', 1.2);
          line(
            [
              [-15, -4],
              [15, -4],
            ],
            '#ffda7c',
            2,
          );
          oval(17, 0, 4, 7, '#ae5725');
        });
      }
    }
    const angle = t * tau * 2;
    if (key === 'water') {
      line(
        [
          [285, -5],
          [285, 103],
        ],
        '#81bdd2',
        21,
      );
      line(
        [
          [280, -6],
          [280, 98],
        ],
        '#d6f1fa',
        5,
      );
      for (let i = 0; i < 6; i++) {
        const f = (i * 0.39 + t * 2) % 1;
        oval(284 + sin(i) * 33, 103 + f * 20, 42 * f, 13 * f, null, '#7dbbcb', 1.8);
      }
      return;
    }
    const x = 273 + 76 * cos(angle),
      y = 128 + 38 * sin(angle);
    layer(x, y, 0.59 + 0.14 * sin(angle), 1, () => {
      rect(-9, -189, 18, 190, 9, '#c08441', '#925022', 2);
      oval(0, 1, 23, 34, '#d49c60', '#93562e', 2);
      oval(0, 3, 15, 25, '#b7793e');
      line(
        [
          [-3, -168],
          [-3, -39],
        ],
        '#edba7c',
        3,
      );
    });
    if (!salad) steam(t, 220, 86, 0.88);
  }
  function riceSteam(t) {
    toss(t, 'rice');
    steam(t, 200, 94, 0.85);
    steam(t, 300, 85, 0.86);
  }
  const guides = {
    heat: ['Preheat the oven', 'Set the oven to 200°C (400°F).', heat],
    season: ['Season the chicken', 'Season evenly across all pieces.', season],
    chicken: [
      'Check the temperature',
      'Check the thickest part away from the bone. Look for at least 74°C (165°F).',
      (t) => probe(t, 'chicken'),
    ],
    foil: ['Rest the chicken', 'Tent loosely with foil while the chicken rests.', (t) => cover(t, 'chicken')],
    chunks: ['Cut even chunks', 'Cut the potatoes into roughly 2 cm chunks.', (t) => cut(t, 'potato')],
    layer: ['Arrange on a tray', 'Spread the potatoes in one layer with space between pieces.', roast],
    slice: [
      'Prepare the vegetables',
      'Slice the carrots evenly and keep the florets small.',
      (t) => cut(t, 'slice'),
    ],
    steam: ['Steam the vegetables', 'Put the vegetables in a steamer and cover with a lid.', greens],
    fish: [
      'Check the salmon',
      'Check the centre of the fillet for at least 63°C (145°F).',
      (t) => probe(t, 'salmon'),
    ],
    steak: [
      'Check the steak',
      'Check for at least 63°C (145°F), then rest for at least 3 minutes.',
      (t) => probe(t, 'steak'),
    ],
    tent: ['Rest the steak', 'Let the meat rest before slicing.', (t) => cover(t, 'steak')],
    rinse: ['Rinse rice', 'Rinse the grains until the water runs clear.', (t) => toss(t, 'water')],
    fluff: ['Fluff the rice', 'Gently separate the cooked grains before serving.', riceSteam],
    pasta: ['Toss the pasta', 'Stir gently to coat the pasta with sauce.', (t) => toss(t, 'pasta')],
    salad: [
      'Toss the salad',
      'Fold the leaves through the dressing just before serving.',
      (t) => toss(t, 'salad'),
    ],
    mushrooms: [
      'Sauté mushrooms',
      'Move the sliced mushrooms around the skillet for even browning.',
      (t) => toss(t, 'mushrooms'),
    ],
  };
  const steps = {
    chicken: ['season', 'chicken', 'foil'],
    potatoes: ['chunks', 'layer'],
    vegetables: ['slice', 'steam'],
    salmon: [null, 'fish'],
    rice: ['rinse', null, 'fluff'],
    pasta: [null, null, null, 'pasta'],
    steak: [null, 'steak', 'tent'],
    salad: [null, 'salad'],
    mushrooms: [null, 'mushrooms'],
  };
  function applyDemos(records) {
    for (const recipe of records) recipe.steps.forEach((s, i) => (s.guide = steps[recipe.id]?.[i] || ''));
  }
  function nameOf(q) {
    return q.id === 'heat' && !q.byRecipe ? 'heat' : q.guide || '';
  }
  function draw(ctx, key, t) {
    c = ctx;
    c.save();
    c.scale(ctx.canvas.width / W, ctx.canvas.height / H);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    base();
    guides[key][2](t);
    c.restore();
  }
  function reset() {
    if (stop) stop();
    stop = null;
    cancelAnimationFrame(frame);
  }
  let useF = false;
  function setTemperature(unit) {
    useF = unit === 'F';
  }
  function show(container, key) {
    reset();
    if (!guides[key]) return;
    const [name, description] = guides[key];
    const alt = window.Session.temperature(description, useF ? 'F' : 'C');
    container.innerHTML = `<div class="guide"><canvas width="840" height="381" role="img" aria-label="${alt}"></canvas><div class="guide-controls">
 <button type="button" class="guide-play">Play</button>
 <button type="button" class="guide-replay">Replay</button>
 <button type="button" class="guide-download">Save GIF</button></div><p>${alt}</p></div>`;
    const canvas = container.querySelector('canvas'),
      ctx = canvas.getContext('2d');
    const play = container.querySelector('.guide-play'),
      save = container.querySelector('.guide-download');
    let elapsed = reduce.matches ? 2500 : 0,
      run = !reduce.matches,
      last = performance.now();
    function paint(t) {
      if (!canvas.isConnected || !container.closest('dialog[open]')) {
        cancelAnimationFrame(frame);
        return;
      }
      if (run) {
        elapsed += Math.min(t - last, 130);
        last = t;
      }
      draw(ctx, key, (elapsed % 3800) / 3800);
      if (run) frame = requestAnimationFrame(paint);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      play.textContent = run ? 'Pause' : 'Play';
      last = performance.now();
      paint(last);
    }
    play.onclick = () => {
      run = !run;
      refresh();
    };
    container.querySelector('.guide-replay').onclick = () => {
      elapsed = 0;
      run = true;
      refresh();
    };
    save.onclick = async () => {
      save.disabled = true;
      save.textContent = 'Saving…';
      try {
        const blob = await encode(key);
        const url = URL.createObjectURL(blob),
          a = document.createElement('a');
        a.href = url;
        a.download = 'servetime-' + name.toLowerCase().replace(/[^a-z]+/g, '-') + '.gif';
        container.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        save.textContent = 'Save GIF';
      } catch (e) {
        save.textContent = 'Retry GIF';
        console.error(e);
      } finally {
        save.disabled = false;
      }
    };
    stop = () => {
      run = false;
      play.onclick = null;
    };
    refresh();
  }
  async function encode(key) {
    if (!window.GifEncoderLib) await import('./assets/gifenc.js');
    const { GIFEncoder, quantize, applyPalette } = window.GifEncoderLib;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }),
      gif = GIFEncoder();
    const samples = new Uint8ClampedArray(W * H * 4 * 3);
    [0, 0.45, 0.8].forEach((t, i) => {
      draw(ctx, key, t);
      samples.set(ctx.getImageData(0, 0, W, H).data, i * W * H * 4);
    });
    const palette = quantize(samples, 176);
    for (let i = 0; i < 48; i++) {
      draw(ctx, key, i / 48);
      const rgba = ctx.getImageData(0, 0, W, H).data;
      const indexed = applyPalette(rgba, palette);
      gif.writeFrame(indexed, W, H, { palette: i === 0 ? palette : undefined, delay: 80, repeat: 0 });
      if (i % 5 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    gif.finish();
    return new Blob([gif.bytes()], { type: 'image/gif' });
  }
  window.Guides = { setTemperature, applyDemos, nameOf, show, reset, guides, draw, encode };
})();
