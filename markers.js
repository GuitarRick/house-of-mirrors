// Markers, result graphics and laser swatches, drawn on a 2D canvas. Ported from Markers.cs and ResultCallout.cs.
const TAU = Math.PI * 2;
const rgb = (v, a = 1) => `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${Math.max(0, Math.min(1, a))})`;
const frac = v => v - Math.floor(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = s => frac(Math.sin(s * 12.9898) * 43758.5453);
const easeOut = k => 1 - (1 - clamp(k, 0, 1)) ** 3;
const UI_FONT = '"Barlow", "Avenir Next Condensed", "Helvetica Neue", sans-serif';
const BLOCK_FONT = '"Anton", "HelveticaNeue-CondensedBlack", Impact, sans-serif';

const PAIRS = [0xFFB43C, 0x6FD8FF, 0xFF6A4A, 0xC58CFF, 0x5BE37D, 0xFF6FC4, 0xFFF27A, 0x4F9BFF,
  0xB9FF5A, 0xE8ECF6, 0x2FE0C0, 0xE08A5A, 0x9FB4FF, 0xFFA8A0, 0xA8E8B8, 0xE3C28A, 0x58C4E4, 0xFF5D5D, 0xD9A441, 0xFF9EDB];
const PAIR_NAMES = ['Ringed Planet', 'Crescent Moon', 'Meteor', 'Spiral Galaxy', 'Flying Saucer', 'Rocket', 'Sun', 'Earth',
  'Alien', 'Astronaut', 'Satellite', 'Gas Giant', 'Constellation', 'Red Planet', 'Pulsar', 'Black Hole',
  'Robot', 'Flag', 'Telescope', 'Lucky Star'];
const NAMES = { blast: 'Blast', lock: 'Mirror Lock', ricochet: 'Ricochet' };
const toneOf = shot => shot.kind === 'blast' ? 0xFF9440 : shot.kind === 'lock' || shot.pair < 0 ? 0xC9DAF2 : PAIRS[shot.pair % PAIRS.length];

// ---- Small drawing helpers; every one takes the canvas context first ----
function dot(g, s, x, y, r) { if (r <= 0) return; g.fillStyle = s; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
function paint(g, fill, line, w) {
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (line) { g.strokeStyle = line; g.lineWidth = w; g.stroke(); }
}
function oval(g, fill, line, w, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, Math.max(rx, 0), Math.max(ry, 0), 0, 0, TAU); paint(g, fill, line, w); }
function seg(g, s, w, x1, y1, x2, y2) { if (w <= 0) return; g.strokeStyle = s; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
function tracePoly(g, p) { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); }
function shape(g, fill, line, w, p) { tracePoly(g, p); paint(g, fill, line, w); }
function box(g, fill, line, w, x, y, bw, bh, r = 0) {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + bw, y, x + bw, y + bh, r); g.arcTo(x + bw, y + bh, x, y + bh, r);
  g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + bw, y, r); g.closePath(); paint(g, fill, line, w);
}
function turned(g, deg, x, y, draw) { g.save(); g.translate(x, y); g.rotate(deg * Math.PI / 180); g.translate(-x, -y); draw(); g.restore(); }
function clipped(g, r, draw) { g.save(); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.clip(); draw(); g.restore(); }
function spike(points, outer, inner, seed) {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = i * Math.PI / points + seed, r = i % 2 ? inner : outer * (0.74 + 0.26 * rnd(seed * 7 + i + 1));
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}
function star(g, s, x, y, r, n, inner = r * 0.32) {
  shape(g, s, null, 0, Array.from({ length: n * 2 }, (_, i) => {
    const a = i * Math.PI / n - Math.PI / 2, k = i % 2 ? inner : r;
    return [x + Math.cos(a) * k, y + Math.sin(a) * k];
  }));
}

// Draws a marker in a unit square centred on the origin.
function drawMarker(g, shot, seed, time, laser) {
  g.lineCap = g.lineJoin = 'round';
  if (shot.kind === 'blast') drawBlast(g, time, seed);
  else if (shot.kind === 'lock') drawLock(g, time, laser);
  else drawPair(g, shot.pair, time);
}

// ---- Blast: a cartoon bomb goes off, over and over ----
const INK = 0x1A0302;
const REDS = [0, 1, 2, 3].map(s => spike(13, 0.46, 0.29, s)), ORANGES = [0, 1, 2, 3].map(s => spike(11, 0.35, 0.215, s)),
  YELLOWS = [0, 1, 2, 3].map(s => spike(9, 0.24, 0.13, s));

function drawBlast(g, time, seed) {
  // Time 0 is the bang, so it lands with the sound.
  const boom = 3, fuse = 1.3, t = time % (boom + fuse);
  if (t < boom) explosion(g, t, boom, time, seed); else bomb(g, (t - boom) / fuse, time);
}

function sheen(g, stops) {
  const f = g.createRadialGradient(-0.134, -0.058, 0, -0.059, 0.041, 0.348);
  stops.forEach(([c, at]) => f.addColorStop(at, rgb(c)));
  return f;
}

function bomb(g, k, time) {
  const drop = clamp(k / 0.16, 0, 1), rage = k * k;
  const throb = (1 + 0.10 * rage * Math.sin(time * (16 + 26 * k)) + 0.14 * rage * rage) * (0.4 + 0.6 * drop);
  const squash = k < 0.30 ? 0.16 * Math.sin(clamp((k - 0.13) / 0.17, 0, 1) * Math.PI) : 0, rattle = 0.022 * rage;
  g.save();
  g.translate(Math.sin(time * 83) * rattle, Math.cos(time * 71) * rattle - (1 - drop * drop) * 0.45);
  g.translate(0, 0.34); g.scale(throb * (1 + squash), throb * (1 - squash)); g.translate(0, -0.34);
  const on = s => [(1 - s) * (1 - s) * 0.13 + 2 * s * (1 - s) * 0.20 + s * s * 0.36, (1 - s) * (1 - s) * -0.19 + 2 * s * (1 - s) * -0.40 + s * s * -0.30];
  const left = 1 - 0.85 * k;
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < 6; i++)
      seg(g, pass ? rgb(i % 2 ? 0xB98A4C : 0xF2D29A) : rgb(INK), pass ? 0.038 : 0.075, ...on(left * i / 6), ...on(left * (i + 1) / 6));
  turned(g, 32, 0.11, -0.17, () => box(g, rgb(0xAEBBD6), rgb(INK), 0.035, 0.02, -0.22, 0.18, 0.10, 0.02));
  oval(g, sheen(g, [[0x8FA2C8, 0], [0x3A4566, 0.42], [0x10142A, 1]]), rgb(INK), 0.045, -0.03, 0.07, 0.29, 0.29);
  if (rage > 0.02) {
    g.save(); g.globalAlpha *= 0.85 * rage;
    oval(g, sheen(g, [[0xFFF6B0, 0], [0xFF8A1C, 0.5], [0xE01808, 1]]), null, 0, -0.03, 0.07, 0.27, 0.27);
    g.restore();
  }
  const bone = rgb(0xFFF6E2);
  box(g, bone, rgb(INK), 0.022, -0.105, 0.10, 0.15, 0.13, 0.03);
  oval(g, bone, rgb(INK), 0.022, -0.03, 0.05, 0.155, 0.13);
  g.fillStyle = bone; g.fillRect(-0.09, 0.09, 0.12, 0.07);
  for (const s of [-1, 1]) {
    dot(g, rgb(INK), -0.03 + s * 0.066, 0.065, 0.046);
    dot(g, rgb(0xFF3A10, k * 1.6), -0.03 + s * 0.066, 0.065, 0.026);
    seg(g, rgb(INK), 0.02, -0.03 + s * 0.022, 0.175, -0.03 + s * 0.022, 0.225);
  }
  shape(g, rgb(INK), null, 0, [[-0.03, 0.10], [-0.05, 0.14], [-0.01, 0.14]]);
  turned(g, -38, -0.18, -0.09, () => oval(g, rgb(0xFFFFFF, 0.85), null, 0, -0.18, -0.09, 0.075, 0.034));
  const [tx, ty] = on(left);
  for (let i = 0; i < 6; i++) {
    const n = time * 3.1 + i / 6, life = frac(n), a = rnd(i + Math.floor(n) * 7) * TAU;
    dot(g, rgb(i % 2 ? 0xFF8A28 : 0xFFF3A0, 1 - life), tx + Math.cos(a) * life * 0.17, ty + Math.sin(a) * life * 0.17 + life * life * 0.06, 0.018);
  }
  turned(g, time * 400 % 360, tx, ty, () => {
    const f = 0.12 + 0.03 * Math.sin(time * 47);
    star(g, rgb(0xFF9A1C), tx, ty, f, 6, f * 0.45);
    star(g, rgb(0xFFFBD8), tx, ty, f * 0.6, 4, f * 0.22);
  });
  g.restore();
}

function explosion(g, t, length, time, seed) {
  const pop = (1 - (1 - clamp(t / 0.16, 0, 1)) ** 3) * (1 + 0.30 * Math.exp(-t * 7) * Math.cos(t * 16));
  const end = clamp((t - (length - 0.22)) / 0.22, 0, 1), size = Math.max(pop * (1 - end * end), 0.001), n = seed & 3;
  if (t < 0.55) {
    const k = t / 0.55;
    oval(g, null, rgb(0xFFFFFF, 1 - k), 0.05 * (1 - k), 0, 0, 0.2 + k * 0.62, 0.2 + k * 0.62);
    for (let i = 0; i < 12; i++) {
      const a = (i + 0.5 * rnd(seed + i)) * TAU / 12, f = 0.30 + 0.34 * k, to = f + 0.20 * (1 - k);
      seg(g, rgb(0xFFE98A, 1 - k), 0.028, Math.cos(a) * f, Math.sin(a) * f, Math.cos(a) * to, Math.sin(a) * to);
    }
  }
  g.save(); g.scale(size, size);
  for (let pass = 0; pass < 3; pass++)
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 9 + seed, far = 0.30 + 0.05 * rnd(seed + i) + 0.03 * Math.min(t, 1.5);
      const x = Math.cos(a) * far, y = Math.sin(a) * far, r = 0.095 + 0.03 * rnd(seed * 3 + i) + 0.012 * Math.sin(time * 2.4 + i * 1.7);
      if (pass === 0) dot(g, rgb(INK), x, y, r + 0.022);
      else if (pass === 1) dot(g, rgb(0x5B3A5E), x, y, r);
      else dot(g, rgb(0x8E6388), x - 0.02, y - 0.025, r * 0.62);
    }
  const layer = (p, fill, line, scale, turn) => turned(g, turn, 0, 0, () => { g.scale(scale, scale); shape(g, fill, line, 0.035, p); });
  const boil = 1 + 0.045 * Math.sin(time * 13), lick = 1 + 0.06 * Math.sin(time * 17 + 2);
  layer(REDS[n], rgb(0xE3260B), rgb(INK), boil, 7 * Math.sin(time * 1.9));
  layer(ORANGES[n], rgb(0xFF7A12), null, lick, -10 * Math.sin(time * 1.6 + 1));
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < 14; i++) {
      const a = (i + ring * 0.5) * TAU / 14 + time * 0.12, d = 0.235 - ring * 0.04;
      dot(g, rgb(0xFFC21A), Math.cos(a) * d, Math.sin(a) * d, 0.016 - ring * 0.003);
    }
  layer(YELLOWS[n], rgb(0xFFD83A), null, boil, 14 * Math.sin(time * 2.3 + 2));
  layer(YELLOWS[(n + 1) & 3], rgb(0xFFFBE0), null, 0.56 * lick, -18 * Math.sin(time * 2.1));
  for (let i = 0; i < 3; i++) {
    const wink = Math.max(0, Math.sin(time * 3.2 + i * 2.1)), a = i * 2.2 + seed;
    if (wink > 0.05) star(g, '#fff', Math.cos(a) * 0.33, Math.sin(a) * 0.33, 0.12 * wink, 4, 0.022 * wink);
  }
  g.restore();
  if (t < 1.1) for (let i = 0; i < 8; i++) {
    const a = rnd(seed * 31 + i) * TAU, v = 0.55 + 0.45 * rnd(seed * 17 + i), k = t / 1.1;
    g.save();
    g.translate(Math.cos(a) * v * (1 - (1 - k) * (1 - k)) * 0.75, Math.sin(a) * v * k * 0.7 - 0.25 * k + 0.75 * k * k);
    g.rotate(t * (8.7 + 5.2 * rnd(i)) * (i % 2 ? -1 : 1));
    g.globalAlpha *= Math.min(1, (1 - k) * 2.5);
    shape(g, rgb(i % 3 ? 0x3A4566 : 0xFFC21A), rgb(INK), 0.014, [[-0.035, 0.025], [0.04, 0.03], [0, -0.045]]);
    g.restore();
  }
  if (t < 0.12) dot(g, rgb(0xFFFFFF, 1 - t / 0.12), 0, 0, 0.46);
}

// ---- Mirror Lock: two facing mirrors with the laser trapped between them ----
function glass(g, x0, y0, x1, y1) {
  const f = g.createLinearGradient(x0, y0, x1, y1);
  [[0, 0xFFFFFF], [0.4, 0x7E93B0], [0.55, 0xE6EEF8], [1, 0x5F7391]].forEach(([at, c]) => f.addColorStop(at, rgb(c)));
  return f;
}
function drawLock(g, time, laser) {
  const p = [0, 1, 2, 3, 4].map(i => [i % 2 ? 0.27 : -0.27, -0.27 + i * 0.135]);
  for (const [s, w] of [[rgb(laser, 0.28), 0.10], [rgb(laser), 0.045], [rgb(0xFFFFFF, 0.9), 0.014]]) {
    g.strokeStyle = s; g.lineWidth = w; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
  }
  const s = Math.abs(frac(time * 0.55) * 2 - 1) * 4, i = Math.min(Math.floor(s), 3), f = s - i;
  const x = p[i][0] + (p[i + 1][0] - p[i][0]) * f, y = p[i][1] + (p[i + 1][1] - p[i][1]) * f;
  dot(g, rgb(laser, 0.5), x, y, 0.10); dot(g, '#fff', x, y, 0.05);
  for (const side of [-1, 1]) {
    const l = side * 0.335 - 0.05;
    box(g, glass(g, l, -0.37, l + 0.10, 0.37), rgb(0xC79A4E), 0.022, l, -0.37, 0.10, 0.74, 0.03);
  }
}

// ---- Ricochet: twenty things found in space, one for every pair a 10 by 10 grid can have ----
let MOON, ALIEN;
function drawPair(g, pair, time) {
  const B = rgb;
  switch (pair % PAIRS.length) {
    case 0:
      turned(g, -22, 0, 0, () => {
        oval(g, null, B(0x7FE0E8), 0.055, 0, 0, 0.41, 0.12);
        dot(g, B(0xFFB43C), 0, 0, 0.24);
        clipped(g, 0.24, () => { g.fillStyle = B(0xE0862A); g.fillRect(-0.3, -0.12, 0.6, 0.06); g.fillStyle = B(0xFFD37A); g.fillRect(-0.3, 0.09, 0.6, 0.05); });
        g.beginPath(); g.ellipse(0, 0, 0.41, 0.12, 0, 0, Math.PI); g.strokeStyle = B(0x7FE0E8); g.lineWidth = 0.055; g.stroke();
      });
      break;
    case 1:
      MOON ??= new Path2D('M0.037,-0.325 A0.33,0.33 0 1 0 0.192,0.253 A0.31,0.31 0 0 1 0.037,-0.325 Z');
      g.fillStyle = B(0xCDEFFF); g.fill(MOON);
      dot(g, B(0x8FC4DE), -0.22, 0.05, 0.045); dot(g, B(0x8FC4DE), -0.14, 0.20, 0.03);
      star(g, '#fff', 0.18, -0.12, 0.09 + 0.02 * Math.sin(time * 4), 4);
      break;
    case 2:
      for (let i = 0; i < 3; i++) {
        const w = 0.17 - i * 0.05, l = 0.62 - i * 0.12 + 0.03 * Math.sin(time * 14 + i);
        shape(g, B([0xFF4A2A, 0xFF9A30, 0xFFE890][i], 0.9), null, 0, [[-0.13 - w * 0.7, 0.13 - w * 0.7], [-0.13 + l * 0.75, 0.13 - l * 0.75], [-0.13 + w * 0.7, 0.13 + w * 0.7]]);
      }
      dot(g, B(0x8E5A48), -0.14, 0.14, 0.17); dot(g, B(0x5E382E), -0.19, 0.10, 0.045); dot(g, B(0x5E382E), -0.09, 0.19, 0.035);
      break;
    case 3:
      turned(g, -time * 40 % 360, 0, 0, () => {
        for (let arm = 0; arm < 2; arm++) for (let i = 0; i < 17; i++) {
          const a = arm * Math.PI + i * 0.24, r = 0.06 + i * 0.020;
          dot(g, B(i % 3 ? 0xC58CFF : 0xFFFFFF, 1 - i * 0.03), Math.cos(a) * r, Math.sin(a) * r, 0.058 - i * 0.002);
        }
        dot(g, B(0xFFF0FF), 0, 0, 0.09);
      });
      break;
    case 4:
      shape(g, B(0x5BE37D, 0.30 + 0.15 * Math.sin(time * 5)), null, 0, [[-0.10, 0.05], [0.10, 0.05], [0.26, 0.40], [-0.26, 0.40]]);
      oval(g, B(0xA8FFD0, 0.9), null, 0, 0, -0.09, 0.17, 0.18);
      oval(g, B(0xB8C4D4), null, 0, 0, 0, 0.39, 0.12);
      oval(g, B(0x7C8CA2), null, 0, 0, 0.05, 0.27, 0.06);
      for (let i = -2; i <= 2; i++) dot(g, B(Math.floor(time * 5 + i + 2) % 5 ? 0x2FC45A : 0xFFFFFF), i * 0.145, 0, 0.035);
      break;
    case 5:
      turned(g, 35, 0, 0, () => {
        const f = 0.14 + 0.04 * Math.sin(time * 30);
        shape(g, B(0xFFB030), null, 0, [[-0.08, 0.18], [0.08, 0.18], [0, 0.20 + f * 1.4]]);
        for (const s of [-1, 1]) shape(g, B(0xFF3F9E), null, 0, [[s * 0.10, 0.02], [s * 0.24, 0.24], [s * 0.08, 0.18]]);
        oval(g, '#fff', null, 0, 0, -0.08, 0.13, 0.30);
        g.save(); g.beginPath(); g.rect(-0.3, -0.5, 0.6, 0.27); g.clip(); oval(g, B(0xFF3F9E), null, 0, 0, -0.08, 0.13, 0.30); g.restore();
        dot(g, B(0x2A3A60), 0, -0.10, 0.065); dot(g, B(0x7FD0FF), 0, -0.10, 0.042);
      });
      break;
    case 6:
      turned(g, time * 14 % 360, 0, 0, () => star(g, B(0xFFD02A), 0, 0, 0.42, 12, 0.27));
      dot(g, B(0xFFF27A), 0, 0, 0.235); dot(g, B(0xFFFFE0), -0.05, -0.05, 0.11);
      break;
    case 7:
      dot(g, B(0x7FC0FF, 0.35), 0, 0, 0.37); dot(g, B(0x2468E8), 0, 0, 0.32);
      clipped(g, 0.32, () => {
        const land = B(0x3FCB5A);
        shape(g, land, null, 0, [[-0.24, -0.24], [-0.02, -0.26], [0.02, -0.12], [-0.10, -0.04], [-0.16, 0.02], [-0.28, -0.08]]);
        shape(g, land, null, 0, [[-0.10, 0.03], [0.03, 0.08], [0, 0.20], [-0.07, 0.29], [-0.12, 0.14]]);
        shape(g, land, null, 0, [[0.12, -0.16], [0.32, -0.20], [0.34, 0.10], [0.20, 0.20], [0.16, 0.02]]);
        oval(g, '#fff', null, 0, 0, -0.33, 0.17, 0.06); oval(g, '#fff', null, 0, 0, 0.33, 0.17, 0.06);
      });
      break;
    case 8:
      ALIEN ??= new Path2D('M0,0.38 C-0.16,0.30 -0.34,0.06 -0.32,-0.12 C-0.30,-0.44 0.30,-0.44 0.32,-0.12 C0.34,0.06 0.16,0.30 0,0.38 Z');
      g.fillStyle = B(0xB9FF5A); g.fill(ALIEN);
      for (const s of [-1, 1]) {
        turned(g, s * -28, s * 0.14, -0.01, () => oval(g, B(0x05070F), null, 0, s * 0.14, -0.01, 0.075, 0.125));
        dot(g, '#fff', s * 0.14 + 0.03, -0.06, 0.022);
      }
      seg(g, B(0x4C7A18), 0.025, -0.05, 0.24, 0.05, 0.24);
      break;
    case 9:
      box(g, B(0xAAB4C6), null, 0, -0.37, -0.10, 0.74, 0.22, 0.05);
      dot(g, B(0xF2F5FA), 0, 0, 0.33);
      box(g, B(0xF0A020), null, 0, -0.24, -0.17, 0.48, 0.32, 0.14);
      box(g, B(0x18204A), null, 0, -0.21, -0.14, 0.42, 0.26, 0.12);
      seg(g, B(0xFFFFFF, 0.85), 0.035, -0.12, 0, -0.04, -0.09);
      break;
    case 10:
      turned(g, -30, 0, 0, () => {
        for (const x of [-0.44, 0.14]) {
          box(g, B(0x1F6FD8), B(0x2FE0C0), 0.025, x, -0.12, 0.30, 0.24);
          seg(g, B(0x2FE0C0), 0.018, x + 0.15, -0.12, x + 0.15, 0.12); seg(g, B(0x2FE0C0), 0.018, x, 0, x + 0.30, 0);
        }
        box(g, B(0xE8D08A), null, 0, -0.10, -0.17, 0.20, 0.34, 0.03);
        seg(g, B(0xE8ECF6), 0.03, 0, -0.17, 0, -0.30);
        dot(g, B(frac(time) < 0.5 ? 0xFF4040 : 0x702020), 0, -0.32, 0.045);
      });
      break;
    case 11:
      dot(g, B(0xE8B08A), 0, 0, 0.35);
      clipped(g, 0.35, () => {
        [0xB86A42, 0xF6D8B8, 0x9C5030, 0xF0C49A].forEach((c, i) => { g.fillStyle = B(c); g.fillRect(-0.4, -0.27 + i * 0.145, 0.8, 0.075); });
        oval(g, B(0xD8341C), B(0xF6D8B8), 0.02, 0.11, 0.10, 0.095, 0.06);
      });
      break;
    case 12: {
      const d = [[-0.36, -0.22], [-0.18, -0.26], [-0.05, -0.12], [0.10, -0.02], [0.07, 0.24], [0.32, 0.27], [0.36, 0.02]], th = B(0x9FB4FF, 0.8);
      for (let i = 1; i < d.length; i++) seg(g, th, 0.028, ...d[i - 1], ...d[i]);
      seg(g, th, 0.028, ...d[6], ...d[3]);
      d.forEach(([x, y], i) => star(g, '#fff', x, y, 0.085 + 0.02 * Math.sin(time * 3 + i * 2), 4));
      break;
    }
    case 13:
      dot(g, B(0xD8432E), 0, 0, 0.29);
      clipped(g, 0.29, () => oval(g, B(0xFFE4DC), null, 0, 0, -0.28, 0.15, 0.06));
      dot(g, B(0x96281C), -0.12, 0, 0.06); dot(g, B(0x96281C), 0.10, 0.12, 0.08); dot(g, B(0x96281C), 0.11, -0.09, 0.035);
      dot(g, B(0xFFC8C0), Math.cos(time) * 0.40, Math.sin(time) * 0.40, 0.05);
      dot(g, B(0xFFC8C0), Math.cos(time * 1.6 + 2) * 0.37, Math.sin(time * 1.6 + 2) * 0.37, 0.035);
      break;
    case 14: {
      turned(g, time * 90 % 360, 0, 0, () => { for (const s of [-1, 1]) shape(g, B(0xA8E8B8, 0.75), null, 0, [[0, 0], [-0.10, s * 0.44], [0.10, s * 0.44]]); });
      const ping = frac(time * 1.2);
      oval(g, null, B(0x58D088, 1 - ping), 0.03, 0, 0, 0.12 + ping * 0.28, 0.12 + ping * 0.28);
      dot(g, B(0x1E9E58), 0, 0, 0.15); dot(g, '#fff', 0, 0, 0.09);
      break;
    }
    case 16:
      turned(g, 10 * Math.sin(time * 1.5), 0, 0, () => {
        seg(g, B(0xC8D2E4), 0.03, 0, -0.30, 0, -0.40); dot(g, B(frac(time) < 0.5 ? 0xFF4040 : 0x802828), 0, -0.41, 0.045);
        for (const s of [-1, 1]) box(g, B(0x7C8CA2), null, 0, s * 0.33 - 0.045, -0.10, 0.09, 0.20, 0.03);
        box(g, B(0x3FA9C8), null, 0, -0.30, -0.30, 0.60, 0.60, 0.10);
        for (const s of [-1, 1]) { dot(g, '#fff', s * 0.13, -0.08, 0.085); dot(g, B(0x10203A), s * 0.13 + 0.03 * Math.sin(time * 2), -0.08, 0.042); }
        box(g, B(0x10203A), null, 0, -0.17, 0.11, 0.34, 0.09, 0.02);
        for (let i = -1; i <= 1; i++) seg(g, '#fff', 0.02, i * 0.085, 0.12, i * 0.085, 0.19);
      });
      break;
    case 17: {
      oval(g, B(0xB4BAC8), null, 0, 0, 0.36, 0.38, 0.13); oval(g, B(0x868EA2), null, 0, -0.17, 0.35, 0.06, 0.025);
      const w = i => 0.03 * Math.sin(time * 5 + i * 2);
      seg(g, '#fff', 0.045, -0.20, 0.33, -0.20, -0.42);
      shape(g, B(0xFF5D5D), null, 0, [[-0.18, -0.41], [0.02, -0.41 + w(1)], [0.22, -0.41 + w(2)], [0.40, -0.41 + w(3)], [0.40, -0.05 + w(3)], [0.22, -0.05 + w(2)], [0.02, -0.05 + w(1)], [-0.18, -0.05]]);
      star(g, '#fff', 0.11, -0.22 + w(1.5), 0.13, 5, 0.055);
      break;
    }
    case 18:
      for (const x of [-0.24, 0, 0.24]) seg(g, B(0x8C96AA), 0.045, 0, 0.06, x, 0.42);
      turned(g, -32 + 5 * Math.sin(time), 0, 0, () => {
        box(g, B(0xD9A441), null, 0, -0.34, -0.09, 0.40, 0.18, 0.03); box(g, B(0xF0C878), null, 0, 0.02, -0.13, 0.32, 0.26, 0.03);
        box(g, B(0x8A5A1E), null, 0, -0.42, -0.06, 0.09, 0.12, 0.02); oval(g, B(0x9FE4FF), null, 0, 0.35, 0, 0.035, 0.12);
      });
      dot(g, B(0x5E6880), 0, 0.05, 0.06);
      break;
    case 19:
      turned(g, 8 * Math.sin(time * 2), 0, 0, () => {
        g.lineJoin = 'round'; tracePoly(g, Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 0.20 : 0.40; return [Math.cos(a) * r, Math.sin(a) * r]; }));
        paint(g, B(0xFF9EDB), B(0xFF9EDB), 0.07);
        for (const s of [-1, 1]) dot(g, B(0x4A1038), s * 0.085, -0.04, 0.04);
        g.beginPath(); g.arc(0, 0.04, 0.09, 0.2, Math.PI - 0.2); g.strokeStyle = B(0x4A1038); g.lineWidth = 0.03; g.stroke();
      });
      break;
    default:
      oval(g, null, B(0xE3C28A, 0.55), 0.03, 0, 0, 0.36, 0.36);
      oval(g, null, B(0xFFD890), 0.075, 0, 0, 0.26, 0.26);
      dot(g, '#000', 0, 0, 0.225);
      turned(g, -14, 0, 0, () => oval(g, null, B(0xFFB060), 0.05, 0, 0.03, 0.43, 0.075));
  }
}

function label(g, text, x, y, size, fill, weight = 600) {
  g.font = `${weight} ${size * 1.36}px ${UI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = fill; g.fillText(text, x, y + size * 0.48);
}

// ---- The result graphics: 470 x 84 units, drawn into any canvas ----
const Callout = {
  shot: null, start: 0, laser: 0, words: {},
  show(shot, laser, now) { this.shot = shot; this.laser = laser; this.start = now; },
  clear() { this.shot = null; },
  draw(canvas, now) {
    const g = canvas.getContext('2d'), k = canvas.width / 470;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.shot) return;
    g.setTransform(k, 0, 0, k, canvas.width / 2, canvas.height / 2);
    g.lineCap = g.lineJoin = 'round';
    const t = now - this.start;
    if (this.shot.kind === 'blast') this.blast(g, t); else if (this.shot.kind === 'lock') this.lock(g, t); else this.ricochet(g, t);
  },
  icon(g, x, y, size, t) { g.save(); g.translate(x, y); g.scale(size, size); drawMarker(g, this.shot, 3, t, this.laser); g.restore(); },

  // Lettering is painted once at 3x and then moved about as a picture.
  sprite(key, w, h, draw) {
    if (this.words[key]) return this.words[key];
    const c = document.createElement('canvas'); c.width = w * 3; c.height = h * 3;
    const g = c.getContext('2d'); g.scale(3, 3); g.translate(w / 2, h / 2); g.lineJoin = g.lineCap = 'round';
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; draw(g);
    return this.words[key] = { c, w, h };
  },
  stamp(g, s) { g.drawImage(s.c, -s.w / 2, -s.h / 2, s.w, s.h); },
  letter(ch) {
    return this.sprite('b' + ch, 90, 100, g => {
      g.font = `50px ${BLOCK_FONT}`; const y = 21;
      g.lineWidth = 6;
      for (let d = 6; d >= 1; d--) { g.strokeStyle = rgb(INK); g.strokeText(ch, d * 0.75, y + d); g.fillStyle = rgb(0xA3160A); g.fillText(ch, d * 0.75, y + d); }
      g.strokeText(ch, 0, y);
      const face = this.sprite('f' + ch, 90, 100, f => {
        f.font = g.font; const fire = f.createLinearGradient(0, -22, 0, 22);
        [[0, 0xFFFFF0], [0.30, 0xFFE468], [0.60, 0xFF9418], [1, 0xD42408]].forEach(([a, c]) => fire.addColorStop(a, rgb(c)));
        f.fillStyle = fire; f.fillText(ch, 0, y);
        f.globalCompositeOperation = 'source-atop'; oval(f, rgb(0xFFFFFF, 0.45), null, 0, -5, -21, 24, 15);
      });
      this.stamp(g, face);
    });
  },
  blast(g, t) {
    const shake = 7 * Math.exp(-t * 4), glow = g.createRadialGradient(0, 0, 0, 0, 0, 225);
    glow.addColorStop(0, rgb(0xFFB030, 0.75 * Math.exp(-t * 1.6) + 0.22 + 0.06 * (0.5 + 0.5 * Math.sin(t * 9)))); glow.addColorStop(0.55, rgb(0xFF3A08, 0.16)); glow.addColorStop(1, rgb(0xFF2000, 0));
    g.save(); g.scale(1, 0.28); dot(g, glow, 0, 0, 225); g.restore();
    for (let i = 0; i < 26; i++) {
      const a = rnd(i) * TAU, sp = 60 + 190 * rnd(i + 50), life = (t * 0.55 + rnd(i + 90)) % 1, e = easeOut(t / 0.9);
      const [x, y] = t < 0.9 ? [Math.cos(a) * sp * e, Math.sin(a) * sp * 0.35 * e] : [(rnd(i + 7) - 0.5) * 330, 38 - life * 80];
      dot(g, rgb(i % 3 ? 0xFF8A28 : 0xFFF0A0, t < 0.9 ? 1 - t / 0.9 : Math.sin(life * Math.PI) * 0.8), x, y, 2.1);
    }
    for (const s of [-1, 1]) this.icon(g, s * 190, 0, 76, t + (s > 0 ? 0.09 : 0));
    g.save(); g.translate(Math.sin(t * 71) * shake, Math.cos(t * 83) * shake * 0.6);
    const burst = this.sprite('burst', 330, 96, b => {
      const p = k => Array.from({ length: 36 }, (_, i) => { const a = i * Math.PI / 18, r = (i % 2 ? 0.66 : 0.86 + 0.14 * rnd(i + 300)) * k; return [Math.cos(a) * 158 * r, Math.sin(a) * 45 * r]; });
      shape(b, rgb(0xE3260B), rgb(INK), 3, p(1)); shape(b, rgb(0xFFC21A), null, 0, p(0.86)); b.clip();
      for (let row = -5; row <= 5; row++) for (let c = -19; c <= 19; c++) {
        const x = c * 9 + (row & 1) * 4.5, y = row * 8;
        dot(b, rgb(0xFF7A12), x, y, clamp((Math.sqrt(x * x / 23000 + y * y / 1500) - 0.35) * 4.6, 0, 3.6));
      }
    });
    const grow = easeOut(t / 0.22) * (1 + 0.02 * Math.sin(t * 7));
    g.save(); g.scale(grow || 0.001, grow || 0.001); this.stamp(g, burst); g.restore();
    [['B', -78, 1, -10, 1.14], ['L', -41, -4, 7, 0.96], ['A', -5, 3, -5, 1.08], ['S', 35, -3, 8, 1], ['T', 73, 0, -7, 1.16]].forEach(([ch, x, y, tilt, size], i) => {
      const k = clamp((t - 0.05 - i * 0.07) / 0.24, 0, 1); if (!k) return;
      const pop = size * (k + 0.45 * Math.sin(k * Math.PI));
      g.save(); g.translate(x, y + 1.6 * Math.sin(t * 5 + i * 1.3)); g.rotate((tilt + 2.2 * Math.sin(t * 6 + i * 1.9) + (1 - k) * 70) * Math.PI / 180); g.scale(pop, pop);
      this.stamp(g, this.letter(ch)); g.restore();
    });
    g.restore();
  },
  lock(g, t) {
    const x = 226 - 14 * easeOut(t / 0.35), legs = 6, head = clamp((t - 0.15) / 0.7, 0, 1) * legs;
    const at = s => { const l = Math.min(Math.floor(s), legs - 1), side = l % 2 ? -1 : 1; return [(-side + 2 * side * (s - l)) * (x - 7), -30 + s * 60 / legs]; };
    for (let i = 0; i < legs && head > i; i++) {
      const a = at(i), b = at(Math.min(head, i + 0.9999));
      seg(g, rgb(this.laser, 0.20), 9, ...a, ...b); seg(g, rgb(this.laser, 0.75), 3.5, ...a, ...b); seg(g, rgb(0xFFFFFF, 0.8), 1.1, ...a, ...b);
    }
    if (head >= legs) { const p = at(Math.abs(t * 0.35 % 2 - 1) * (legs - 0.001)); dot(g, rgb(this.laser, 0.45), ...p, 9); dot(g, '#fff', ...p, 3.5); }
    const chrome = this.sprite('chrome', 340, 70, c => {
      c.font = `700 52px ${UI_FONT}`; const f = c.createLinearGradient(0, -19, 0, 19);
      [[0, 0xFFFFFF], [0.36, 0xC4D2E6], [0.50, 0x46536C], [0.58, 0xB4C2D8], [1, 0xF6FAFF]].forEach(([a, v]) => f.addColorStop(a, rgb(v)));
      c.fillStyle = f; c.fillText('MIRROR LOCK', 0, 18);
    });
    const edge = this.sprite('edge', 340, 70, c => { c.font = `700 52px ${UI_FONT}`; c.lineWidth = 9; c.strokeStyle = rgb(0x05070F, 0.85); c.strokeText('MIRROR LOCK', 0, 18); });
    g.save(); g.globalAlpha = easeOut(t / 0.3); g.translate(0, -5); this.stamp(g, edge); this.stamp(g, chrome);
    const sweep = t % 2.6 / 0.9 * 1.4 - 0.2;
    if (sweep < 1.2) {                          // a glint runs across the metal
      const s = this.glint ??= Object.assign(document.createElement('canvas'), { width: 1020, height: 210 }), c = s.getContext('2d');
      c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, 1020, 210); c.drawImage(chrome.c, 0, 0); c.globalCompositeOperation = 'source-in';
      const m = 1020 * sweep, f = c.createLinearGradient(m - 100, 60, m + 100, 120); f.addColorStop(0, 'rgba(255,255,255,0)'); f.addColorStop(0.5, '#fff'); f.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = f; c.fillRect(0, 0, 1020, 210); g.drawImage(s, -170, -35, 340, 70);
    }
    g.restore();
    for (const s of [-1, 1]) { const l = s * x - 6; box(g, glass(g, l, 0, l + 12, 0), rgb(0xC79A4E), 2, l, -38, 12, 76, 4); }
  },
  ricochet(g, t) {
    const s = this.shot, c = s.pair >= 0 ? PAIRS[s.pair % PAIRS.length] : this.laser, reach = 192;
    for (let i = 0; i < 34; i++)
      dot(g, rgb(0xFFFFFF, 0.25 + 0.5 * Math.abs(Math.sin(t * 1.6 + i))), ((rnd(i) + t * (0.010 + 0.03 * rnd(i + 40))) % 1 - 0.5) * 470, (rnd(i + 80) - 0.5) * 84, 1.1);
    const run = clamp((t - 0.05) / 0.55, 0, 1) * 2;
    const beam = (x1, y1, x2, y2, k) => { const q = [x1, y1, x1 + (x2 - x1) * k, y1 + (y2 - y1) * k]; seg(g, rgb(this.laser, 0.22), 9, ...q); seg(g, rgb(this.laser, 0.85), 3.5, ...q); seg(g, rgb(0xFFFFFF, 0.9), 1.2, ...q); };
    beam(-162, 6, 0, 26, Math.min(run, 1)); if (run > 1) beam(0, 26, 162, 6, run - 1);
    const f = g.createRadialGradient(-3, 31, 0, 0, 35, 9); f.addColorStop(0, '#fff'); f.addColorStop(0.45, rgb(0xC6D0E2)); f.addColorStop(1, rgb(0x3A465E)); dot(g, f, 0, 35, 9);
    if (run > 1) { const k = clamp(Math.exp(-(t - 0.32) * 5), 0, 1); dot(g, rgb(0xFFFFFF, 0.25 + 0.75 * k), 0, 26, 3 + 9 * k); }
    const word = this.sprite('r' + c, 260, 70, w => {
      w.transform(1, 0, -0.18, 1, 0, 0); w.font = `700 50px ${UI_FONT}`;
      w.lineWidth = 10; w.strokeStyle = rgb(c, 0.22); w.strokeText('RICOCHET', 0, 17); w.lineWidth = 6; w.strokeStyle = rgb(0x05070F); w.strokeText('RICOCHET', 0, 17);
      const p = w.createLinearGradient(0, -18, 0, 18), dim = [16, 8, 0].reduce((v, b) => v | Math.floor(((c >> b) & 255) * 0.55) << b, 0);
      p.addColorStop(0, '#fff'); p.addColorStop(0.55, rgb(c)); p.addColorStop(1, rgb(dim)); w.fillStyle = p; w.fillText('RICOCHET', 0, 17);
    });
    const slide = easeOut(t / 0.4); g.save(); g.globalAlpha = slide; g.translate((1 - slide) * -120, -10); this.stamp(g, word); g.restore();
    [[-reach, s.entry, 0], [reach, s.exit ?? s.entry, 0.55]].forEach(([x, port, delay]) => {
      const k = clamp((t - delay) / 0.35, 0, 1); if (!k) return;
      const pop = k + 0.35 * Math.sin(k * Math.PI);
      g.save(); g.translate(x, 0); g.scale(pop, pop);
      if (s.pair >= 0) { this.icon(g, 0, -12, 52, t); label(g, port, 0, 29, 20, rgb(c), 700); } else label(g, port, 0, 0, 34, rgb(c), 700);
      g.restore();
    });
  },
};

// ---- Lasers ----
const skin = (name, a, b, o) => ({ name, a, b, width: 0.045, glow: 1, dashF: 0, dashD: 0, sway: 0, swayF: 0, flow: 4, rainbow: 0, jitter: 0, flicker: 0, ...o });
const SKINS = [
  skin('Ruby Classic', 0xFF2030, 0xFF2848),
  skin('Emerald Arcade', 0x20FF60, 0x50FFA0, { dashF: 3, dashD: 0.35, flow: 7 }),
  skin('Sapphire Helix', 0x2C7BFF, 0x30E0FF, { width: 0.030, sway: 0.11, swayF: 5, flow: 6 }),
  skin('Plasma Arc', 0xFF30D0, 0x8A35FF, { width: 0.036, sway: 0.05, swayF: 8, jitter: 0.12, flow: 9, flicker: 0.25 }),
  skin('Storm Bolt', 0xB8D8FF, 0x6FA4FF, { width: 0.022, glow: 1.5, jitter: 0.34, flicker: 0.45 }),
  skin('Prism', 0xFFFFFF, 0xFFFFFF, { width: 0.055, rainbow: 1 }),
  skin('Photon Pulse', 0xFFB020, 0xFF7A10, { width: 0.060, dashF: 7, dashD: 0.95, flow: 9 }),
  skin('Solar Flare', 0xFFE040, 0xFF4A08, { width: 0.075, jitter: 0.06, flicker: 0.2, flow: 6 }),
  skin('Stardust', 0x40FFE8, 0xF0FFFF, { width: 0.038, dashF: 20, dashD: 0.9, sway: 0.03, swayF: 3, flow: 5 }),
  skin('Phantom Violet', 0x7A20FF, 0xC070FF, { width: 0.095, glow: 0.8, dashF: 1.2, dashD: 0.55, flow: 2 }),
];

function drawSwatch(canvas, k) {
  const g = canvas.getContext('2d'), w = canvas.width, h = canvas.height, unit = h * 1.5;
  g.fillStyle = '#04060e'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighter';
  for (let x = 0; x < w; x += 2) {
    const s = x / unit, m = 0.5 + 0.5 * Math.sin(s * 2.1), n = Math.floor(s * 5), f = s * 5 - n;
    const mix = b => ((k.a >> b) & 255) * (1 - m) + ((k.b >> b) & 255) * m;
    const c = k.rainbow ? `hsla(${x / w * 330},100%,60%,` : `rgba(${mix(16)},${mix(8)},${mix(0)},`;
    const sway = k.sway * Math.sin(s * k.swayF) + k.jitter * ((rnd(n + 5) * (1 - f) + rnd(n + 6) * f) - 0.5), d = 0.5 + 0.5 * Math.sin(s * k.dashF);
    const a = 1 - k.dashD * (1 - d * d);
    for (const side of k.sway || k.jitter ? [-1, 1] : [0]) for (const [r, o] of [[k.width * 3.2, 0.25], [k.width * 1.4, 0.9]]) {
      g.fillStyle = c + o * a + ')'; g.fillRect(x, h / 2 + side * sway * unit - r * unit / 2, 2, r * unit);
    }
  }
}
