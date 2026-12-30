// The ray-traced board. The shader is Scene.fx carried over to WebGL 2; the overlay follows SceneView.cs.
const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec4 C[104]; uniform vec2 Res;
uniform float Half;   // half the playing grid: 4 or 5 squares
uniform float Row;    // how deep a square is; it is always 1 wide
uniform vec2 Edge;    // half-size of the painted board
uniform sampler2D Decal, Env, EnvSoft, Stars;
out vec4 frag;
#define CamPos C[0]
#define CamX C[1]
#define CamY C[2]
#define CamZ C[3]
#define Ball(i) C[4+(i)]
#define Tint(i) C[14+(i)]
#define Ripple C[24]
#define BeamA C[25]
#define BeamB C[26]
#define BeamP C[27]
#define BeamQ C[28]
#define Head C[29]
#define Hover C[30]
#define Hover2 C[31]
#define Seg(i) C[32+(i)]
#define Turn(i) C[96+(i)]
const float R = 0.41, CORNER = 0.40, RIM = 0.09;

// GLSL leaves smoothstep undefined when the edges run downwards, which the scene relies on.
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
vec2 ss(float a, float b, vec2 x) { vec2 t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float sat(float x) { return clamp(x, 0., 1.); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.547); }
vec2 dome(vec3 d) { return d.xz / (1. + abs(d.y)) * 0.495 + 0.5; }
vec3 room(vec3 d) { vec3 c = textureLod(Env, dome(d), 0.).rgb; return c * c * 5. * (d.y < 0. ? 0.3 : 1.); }
vec3 roomSoft(vec3 d) { vec3 c = textureLod(EnvSoft, dome(d), 0.).rgb; return c * c * 5.; }

vec3 flip(vec3 r, vec2 p, float shift) {
  float x = 0.5 + 0.5 * sin(r.x * 7.5 - r.z * 6. + sin(p.x * 0.55 + p.y * 0.35) * 0.55 + 0.4 + shift);
  vec3 c = mix(vec3(0.004, 0.50, 0.13), vec3(0.006, 0.10, 0.85), ss(0.08, 0.52, x));
  return mix(c, vec3(0.26, 0.008, 0.56), ss(0.50, 0.92, x));
}
float boardDistance(vec2 p) { vec2 q = abs(p) - (Edge - CORNER); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - CORNER; }
vec3 withDecal(vec3 col, vec2 p, float amount) {
  vec4 d = textureLod(Decal, p / (2. * Edge) + 0.5, 0.);
  return col * (1. - d.a * amount) + d.rgb * d.rgb * amount;
}
vec3 beamColour(float s) {
  vec3 c = mix(BeamA.rgb, BeamB.rgb, 0.5 + 0.5 * sin(s * 2.1 - CamPos.w * BeamQ.x * 0.6));
  vec3 hue = 0.5 + 0.5 * cos(6.2832 * (s * 0.16 - CamPos.w * 0.35 + vec3(0., 0.33, 0.67)));
  return mix(c, hue * hue * 1.6, BeamQ.y);
}
vec3 beamGlow(vec3 ro, vec3 rd, float tmax) {
  float along = 0., best = 1.3; vec3 at = vec3(0.);
  for (int i = 0; i < 64; i++) {
    if (float(i) >= Hover.w) break;
    vec4 g = Seg(i); float len = length(g.zw);
    vec3 u = vec3(g.z, 0., g.w) / max(len, 0.001), w = ro - vec3(g.x, R, g.y);
    float b = dot(rd, u), d = dot(rd, w), e = dot(u, w);
    float s = clamp((e - b * d) / max(1. - b * b, 0.001), 0., len), t = clamp(b * s - d, 0., tmax);
    vec3 off = w + rd * t - u * s; float d2 = dot(off, off) + step(len, 0.001) * 9.;
    if (d2 < best) { float side = dot(off, vec3(u.z, 0., -u.x)); best = d2; at = vec3(d2 - side * side, side, along + s); }
    along += len;
  }
  vec3 sum = vec3(0.);
  if (best < 1.3) {
    float a = at.z, width2 = BeamA.w * BeamA.w, k = a * 5., k0 = floor(k), tick = floor(CamPos.w * 20.);
    float bolt = mix(hash(vec2(k0, tick)), hash(vec2(k0 + 1., tick)), k - k0) - 0.5;
    float sway = abs(BeamP.z * sin(a * BeamP.w - CamPos.w * BeamQ.x) + BeamQ.z * bolt);
    float near = 9.;
    for (int i = 0; i < 8; i++) {
      vec4 d = abs(Turn(i) - a); near = min(near, min(min(d.x, d.y), min(d.z, d.w)));
      if (Turn(i).w < -50.) break;
    }
    sway *= ss(0., 0.7, near);
    float strand = abs(at.y) - sway, near2 = at.x + strand * strand;
    float dash = 0.5 + 0.5 * sin(a * BeamP.x - CamPos.w * BeamQ.x * 2.); dash = 1. - BeamP.y * (1. - dash * dash);
    float core = exp(-near2 / width2), halo = width2 / (near2 + width2 * 2.5) * (1. - best / 1.3);
    sum = (beamColour(a) * (core * 2.4 + halo * 0.42) + pow(core, 6.) * 0.55) * dash;
    sum *= BeamB.w * (1. - BeamQ.w * hash(vec2(tick, 3.)));
  }
  vec3 h = vec3(Head.x, R, Head.y) - ro; float ht = clamp(dot(h, rd), 0., tmax), hd = dot(h - rd * ht, h - rd * ht);
  return sum + (beamColour(Head.w) + 0.5) * Head.z * (0.010 / (hd + 0.006));
}
vec3 beamOnBoard(vec2 p) {
  float sum = 0.;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= Hover.w) break;
    vec4 g = Seg(i); vec2 v = p - g.xy; float l2 = dot(g.zw, g.zw);
    vec2 o = v - g.zw * sat(dot(v, g.zw) / max(l2, 0.0001));
    sum += step(0.0001, l2) / (1. + 14. * dot(o, o));
  }
  vec2 h = p - Head.xy;
  return beamColour(p.x + p.y) * BeamB.w * (sum * 0.45 + Head.z * 0.8 / (1. + 6. * dot(h, h)));
}
vec3 effective(vec4 t) { return mix(vec3(1.), t.rgb * (1. + 1.3 * t.w), 0.16 + 0.82 * t.w); }
vec3 boardSimple(vec2 p, vec3 rd) {
  vec3 c = flip(vec3(rd.x * 0.3, -rd.y, rd.z * 0.3), p, 0.) * 0.62;
  vec2 f = abs(fract(p / vec2(1., Row)) - 0.5); c *= 1. - 0.85 * ss(0.38, 0.48, max(f.x, f.y));
  return withDecal(c, p, 0.8);
}
vec3 boardFull(vec2 p, vec3 rd) {
  vec2 g = p / vec2(1., Row), f = fract(g) - 0.5, a = abs(f), q = abs(g);
  float play = 1. - step(Half, max(q.x, q.y)), tile = 1. - step(Half, min(q.x, q.y));
  vec2 e = ss(0.385, 0.475, a) * tile;
  vec3 n = normalize(vec3(sign(f.x) * e.x * 0.24, 1., sign(f.y) * e.y * 0.24)), r = reflect(rd, n); r.y = abs(r.y);
  float dr = length(p - Ripple.xy) - Ripple.z, wave = exp(-dr * dr * 5.) * Ripple.w;
  vec3 paint = flip(r + vec3(p.x, 0., p.y) * 0.0135, p, wave * 2.5), refl = roomSoft(r), thrown = vec3(0.); float shade = 1.;
  vec3 pos = vec3(p.x, 0., p.y), key = normalize(vec3(-0.45, 1., -0.55));
  float best = 0.; vec4 mirror = vec4(0.), tint = vec4(0.);
  for (int i = 0; i < 10; i++) {
    if (float(i) >= CamZ.w) break;
    vec4 B = Ball(i), T = Tint(i); vec3 oc = B.xyz - pos;
    if (B.w > 0.01 && dot(oc.xz, oc.xz) < 4.) {
      float rad = B.w, near2 = dot(oc.xz, oc.xz), len2 = dot(oc, oc), b = dot(oc, r), soft = rad * (0.10 + 0.16 * max(b, 0.));
      float cover = ss(rad + soft, rad - soft, sqrt(max(len2 - b * b, 0.))) * step(0., b);
      if (cover > best) { best = cover; mirror = vec4(oc, rad); tint = T; }
      float kb = dot(oc, key);
      shade *= 1. - 0.55 * ss(rad * 1.35, rad * 0.55, sqrt(max(len2 - kb * kb, 0.))) * step(0., kb);
      shade *= 1. - 0.65 * rad * rad / (rad * rad + 5. * near2);
      thrown += T.rgb * T.w * exp(-near2 * 1.5);
    }
  }
  if (best > 0.) {
    float b = dot(mirror.xyz, r), d2 = dot(mirror.xyz, mirror.xyz) - b * b;
    vec3 br = reflect(r, normalize(r * (b - sqrt(max(mirror.w * mirror.w - d2, 0.))) - mirror.xyz));
    vec3 seen = br.y > 0. ? roomSoft(br) : paint * 0.35;
    refl = mix(refl, (seen + tint.rgb * tint.w * 0.8) * effective(tint), best * 0.9);
  }
  float fres = pow(1. - sat(dot(-rd, n)), 4.);
  vec3 col = paint * (0.075 + refl * 0.78) * shade + refl * (0.030 + 0.35 * fres) * shade;
  float fl = hash(floor(p * 40.));
  col += paint * ss(0.05, 0., abs(fl - fract(r.x * 2.3 + r.z * 1.7))) * 0.10 * shade;
  col *= mix(0.42, 1., play);
  col *= 1. - 0.85 * ss(0.478, 0.492, max(a.x, a.y)) * tile;
  col += paint * wave * 1.2 + thrown * (paint * 0.8 + 0.30);
  if (BeamB.w > 0.001) col += beamOnBoard(p) * (paint * 0.8 + 0.06 + 0.25 * max(e.x, e.y));
  vec2 h1 = abs(p - Hover.xy) / vec2(1., Row), h2 = abs(p - Hover2.xy) / vec2(1., Row), m = vec2(max(h1.x, h1.y), max(h2.x, h2.y));
  vec2 ring = ss(0.50, 0.47, m) * (0.18 + ss(0.36, 0.46, m)) * vec2(Hover.z, Hover2.z);
  col += (paint + 0.25) * (ring.x + ring.y);
  return withDecal(col, p, 1.);
}
vec3 space(vec2 uv) {
  vec2 s = (uv - 0.5) * vec2(min(1., CamY.w), min(1., 1. / CamY.w)) * 0.92 + 0.5 + CamZ.xz * 0.10 - vec2(0., -0.035);
  vec3 c = textureLod(Stars, s, 0.).rgb; float tw = sin(s.x * 310. + CamPos.w * 1.7) * sin(s.y * 270. - CamPos.w * 1.3);
  c *= c; return c * (1. + 0.7 * tw * ss(0.12, 0.5, max(c.r, c.b))) * 1.5;
}
vec3 trimMetal(vec2 p, vec3 rd, float sd) {
  vec2 o = max(abs(p) - (Edge - CORNER), 0.) * sign(p); o /= max(length(o), 0.001);
  float k = sd / RIM * 2. - 1.; vec3 r = reflect(rd, normalize(vec3(o.x * k, 0.55, o.y * k)));
  return (roomSoft(r) * 1.3 + 0.05) * mix(vec3(1.), flip(r, p, 0.) * 2.2, 0.35);
}
vec3 lower(vec3 v) { return vec3(v.x, v.y * 0.530 - v.z * 0.848, v.y * 0.848 + v.z * 0.530); }
vec3 mirrorSky(vec3 r) {
  r.y = abs(r.y); vec3 s = textureLod(Stars, (dome(r) - 0.5) * 0.7 + 0.5, 0.).rgb;
  return room(r) + s * s * 3.5 + vec3(0.015, 0.02, 0.045);
}
vec3 ballColour(vec4 ball, vec4 tint, vec3 n, vec3 rd) {
  n = lower(n); rd = lower(rd);
  vec3 pos = ball.xyz + n * ball.w, r = reflect(rd, n), c = mirrorSky(r); float tmax = 40.;
  if (r.y < -0.001) {
    float t = -pos.y / r.y; vec2 q = pos.xz + r.xz * t; float edge = boardDistance(q);
    if (edge < 0.) {
      float d = length(q - pos.xz);
      c = mix(c, boardSimple(q, r) * (1. - 0.7 * exp(-d * d * 7.)), sat(-edge * 2.5) * ss(0.02, 0.12, -r.y)); tmax = t;
    }
  }
  float hitAt = tmax; vec3 hc = vec3(0.); vec4 ht = vec4(0.);
  for (int i = 0; i < 10; i++) {
    if (float(i) >= CamZ.w) break;
    vec4 B = Ball(i); vec3 oc = B.xyz - pos; float b = dot(oc, r), h = B.w * B.w - dot(oc, oc) + b * b, t = b - sqrt(max(h, 0.));
    if (h > 0. && b > 0.05 && B.w > 0.01 && t < hitAt) { hitAt = t; hc = oc; ht = Tint(i); }
  }
  if (hitAt < tmax) {
    tmax = hitAt; vec3 r2 = reflect(r, normalize(r * hitAt - hc));
    c = r2.y > 0. ? mirrorSky(r2) : flip(-r2, pos.xz, 0.) * (0.12 + 0.5 * roomSoft(-r2));
    c = c * effective(ht) + ht.rgb * ht.w * 0.35;
  }
  float energy = tint.w, edge = pow(1. - sat(dot(-rd, n)), 3.);
  c = c * mix(effective(tint), vec3(1.), edge * 0.4) + tint.rgb * energy * (0.24 + 1.2 * edge);
  if (BeamB.w > 0.001) c += beamGlow(pos, r, tmax) * mix(vec3(1.), tint.rgb * 1.4, 0.5);
  return c;
}
void main() {
  vec2 uv = vec2(gl_FragCoord.x / Res.x, 1. - gl_FragCoord.y / Res.y);
  vec3 ro = CamPos.xyz, rd = normalize(CamZ.xyz + CamX.xyz * (uv.x * 2. - 1.) + CamY.xyz * (1. - uv.y * 2.));
  float t = -ro.y / min(rd.y, -0.001); vec2 p = ro.xz + rd.xz * t; float px = CamX.w * t, sd = boardDistance(p);
  vec3 col = vec3(0.);
  if (sd < px) col = boardFull(p, rd);
  if (sd > -px) {
    vec3 o = space(uv); float gl = max(sd - RIM, 0.);
    o += flip(vec3(p.x * 0.06, 1., p.y * 0.06), p, CamPos.w * 0.15) * (0.30 * exp(-gl * 5.) + 0.05 * exp(-gl * 1.2));
    if (sd < RIM + px) o = mix(trimMetal(p, rd, sd), o, sat((sd - RIM) / px + 0.5));
    col = mix(col, o, sat(sd / px + 0.5));
  }
  float nearest = 1000., cover = 0.; vec4 ball = vec4(0.), tint = vec4(0.);
  for (int i = 0; i < 10; i++) {
    if (float(i) >= CamZ.w) break;
    vec4 B = Ball(i); vec3 oc = B.xyz - ro; float b = dot(oc, rd);
    float c = sat((B.w - sqrt(max(dot(oc, oc) - b * b, 0.))) / (CamX.w * b) + 0.5);
    if (c > 0. && b < nearest && B.w > 0.01) { nearest = b; cover = c; ball = B; tint = Tint(i); }
  }
  if (cover > 0.) {
    vec3 oc = ball.xyz - ro; float tb = nearest - sqrt(max(ball.w * ball.w - dot(oc, oc) + nearest * nearest, 0.));
    col = mix(col, ballColour(ball, tint, normalize(ro + rd * tb - ball.xyz), rd), cover); if (cover > 0.5) t = tb;
  }
  if (BeamB.w > 0.001 && sd < 0.6) col += beamGlow(ro, rd, t);
  col = 1. - exp(-col * 1.35);
  frag = vec4(pow(max(col, 0.), vec3(0.4545)), 1.);
}`;

// ---- Textures, all painted in code ----
const stepT = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function domeTexture(size, light, blur) {
  let img = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1, r2 = Math.min(u * u + v * v, 1.2), h = Math.max((1 - r2) / (1 + r2), 0);
    const dx = u * (1 + h), dz = v * (1 + h), l = Math.hypot(dx, h, dz) || 1;
    img.set(light(dx / l, h / l, dz / l), (y * size + x) * 3);
  }
  if (blur) for (const across of [true, false]) {
    const src = img; img = new Float32Array(src.length); const reach = Math.floor(blur * 2.5);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
      let sum = 0, total = 0;
      for (let k = -reach; k <= reach; k++) {
        const sx = clamp(across ? x + k : x, 0, size - 1), sy = clamp(across ? y : y + k, 0, size - 1), g = Math.exp(-k * k / (2 * blur * blur));
        sum += src[(sy * size + sx) * 3 + c] * g; total += g;
      }
      img[(y * size + x) * 3 + c] = sum / total;
    }
  }
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const d = Math.random();
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(Math.sqrt(clamp(img[i * 3 + c] / 5, 0, 1)) * 255 + d, 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}

function mirrorLight(x, dy, z) {
  const y = Math.max(dy, 0.04), h = (1 - dy) ** 3.2;
  const pane = stepT(0.52, 0.34, Math.abs(x / y + 0.85)) * stepT(0.42, 0.26, Math.abs(z / y + 0.62));
  const strip = stepT(0.45, 0, Math.abs(x / y - 1.6)) * stepT(1.4, 0.4, Math.abs(z / y));
  return [0.80 * h + 4.6 * pane + 0.45 * strip, 0.95 * h + 4.7 * pane + 0.52 * strip, 1.20 * h + 4.8 * pane + 0.70 * strip];
}

function hallLight(x, dy, z) {
  const y = Math.max(dy, 0.04), k = (1 - dy) ** 2.6, az = Math.atan2(z, x) / TAU * 6 + 0.25, across = az - Math.round(az), ab = Math.abs(across);
  const panel = stepT(0.40, 0.34, ab) * stepT(0.50, 0.42, dy), dim = 1 - 0.72 * (1 - panel) * stepT(0.62, 0.40, dy), lift = panel * (0.5 + across);
  const bulb = Math.exp(-((ab - 0.5) ** 2 * 420 + (dy - 0.20) ** 2 * 420)), wx = Math.abs(x / y + 0.62), wz = Math.abs(z / y + 0.60);
  const pane = stepT(0.44, 0.40, wx) * stepT(0.36, 0.32, wz) * stepT(0.018, 0.035, wx) * stepT(0.018, 0.035, wz);
  const strip = stepT(0.30, 0.05, Math.abs(x / y - 1.25)) * stepT(1.3, 0.7, Math.abs(z / y));
  return [[0.035, 0.50, 0.42, 5.0, 4.7, 0.95], [0.045, 0.56, 0.44, 3.4, 4.7, 1.0], [0.085, 0.68, 0.50, 1.8, 4.6, 1.15]]
    .map(c => (c[0] + (c[1] - c[0]) * k) * dim + c[2] * lift + c[3] * bulb + c[4] * pane + c[5] * strip);
}

function starfield() {
  const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 0xFFFFFF) / 0x1000000; };
  const noise = (x, y) => {
    const fx = Math.floor(x), fy = Math.floor(y); let u = x - fx, v = y - fy; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const a = hash(fx, fy), b = hash(fx + 1, fy), c = hash(fx, fy + 1), d = hash(fx + 1, fy + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
  const fbm = (x, y) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * noise(x, y); [x, y] = [x * 1.62 - y * 1.21 + 11.3, x * 1.21 + y * 1.62 + 4.7]; a *= 0.5; } return s; };
  // The nebula is soft, so it is worked out small and enlarged; the stars are drawn sharp on top.
  const n = 320, small = Object.assign(document.createElement('canvas'), { width: n, height: n }), sg = small.getContext('2d'), img = sg.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const px = x / n * 6, py = y / n * 6, warp = fbm(px + 3.1, py + 7.7), cloud = fbm(px * 0.9 + warp * 2.2, py * 0.9 - warp * 1.6);
    const lane = Math.exp(-(((x * 0.55 + (n - y)) / n - 0.80 + (warp - 0.5) * 0.35) ** 2) * 14), dust = stepT(0.42, 0.75, cloud), tone = fbm(px * 0.6 + 9, py * 0.6 + 1);
    const base = [0.0025, 0.004, 0.011], lo = [0.04, 0.12, 0.50], hi = [0.46, 0.06, 0.36], haze = [0.05, 0.03, 0.05], i = (y * n + x) * 4, d = Math.random();
    for (let c = 0; c < 3; c++) img.data[i + c] = Math.sqrt(base[c] + (lo[c] + (hi[c] - lo[c]) * tone) * dust * (0.015 + 0.24 * lane) + haze[c] * lane * cloud * cloud) * 255 + d;
    img.data[i + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  const S = 2048, big = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = big.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, S, S); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * S, y = Math.random() * S, roll = Math.random(), mag = Math.random() ** 14 * 3 + 0.12;
    const tint = roll < 0.2 ? '255,225,190' : roll < 0.5 ? '206,228,255' : '255,255,255', a = Math.min(1, Math.sqrt(mag));
    if (mag > 1.6) {
      for (const [w, h] of [[24, 1.6], [1.6, 24]]) { const f = g.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, `rgba(${tint},0.8)`); f.addColorStop(1, `rgba(${tint},0)`); g.save(); g.translate(x, y); g.scale(w / 2, h / 2); g.fillStyle = f; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); }
      dot(g, `rgba(${tint},1)`, x, y, 1.9);
    } else dot(g, `rgba(${tint},${a})`, x, y, 0.95);
  }
  return big;
}

const portCentre = p => { const [c, r] = portStart(p); return [c + 0.5 - HALF, r + 0.5 - HALF]; };
const cellCentre = id => { const { c, r } = cellAt(id); return [c + 0.5 - HALF, r + 0.5 - HALF]; };

// ---- Camera: shared by the shader, the overlay and touch, so they always agree ----
// Everything on the board is measured in squares. On the ground a square is 1 wide and `row` deep.
const TRIM = 0.05, RIM = 0.09;
class Camera {
  get edge() { return [HALF + 1 + TRIM, (HALF + 1) * this.row + TRIM]; }
  ground([x, z]) { return [x, z * this.row]; }
  constructor() { this.row = 1; this.dist = 20; this.offX = this.offY = 0; this.frame(1, 1, { x: 0, y: 0, w: 1, h: 1 }); }
  frame(w, h, free) {
    this.w = w; this.h = h; this.aspect = w / h; this.tanY = Math.max(0.17, 0.09 / this.aspect); this.tanX = this.tanY * this.aspect;
    this.pixel = 2 * this.tanY / h; this.offX = this.offY = 0;
    const bounds = () => { const [ex, ez] = this.edge, p = [];
      this.aim(0, 0); for (const a of [-1, 1]) for (const b of [-1, 1]) p.push(this.project(a * (ex + RIM), b * (ez + RIM)));
      const xs = p.map(q => q[0]), ys = p.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    let b;
    const fit = tall => {
      let near = 8, far = 400;
      for (let i = 0; i < 40; i++) { this.dist = (near + far) / 2; b = bounds(); if (b[2] - b[0] <= free.w && b[3] - b[1] <= tall) far = this.dist; else near = this.dist; }
    };
    // Fill the width first, then make the rows deeper or shallower to use the height, but not so deep that the board looks stretched.
    this.row = 1;
    for (let i = 0; i < 4; i++) { fit(1e9); this.row = clamp(this.row * free.h / (b[3] - b[1]), 0.88, 1.3); }
    fit(free.h);
    this.offX = (free.x + free.w / 2 - (b[0] + b[2]) / 2) / w * 2; this.offY = -(free.y + free.h / 2 - (b[1] + b[3]) / 2) / h * 2; this.aim(0, 0);
  }
  aim(lx, ly) {
    const p = (70 + ly) * Math.PI / 180, y = lx * Math.PI / 180, bk = [Math.cos(p) * Math.sin(y), Math.sin(p), Math.cos(p) * Math.cos(y)];
    this.pos = bk.map(v => v * this.dist); this.fwd = bk.map(v => -v); this.right = [Math.cos(y), 0, -Math.sin(y)];
    const [a, f] = [this.right, this.fwd]; this.up = [a[1] * f[2] - a[2] * f[1], a[2] * f[0] - a[0] * f[2], a[0] * f[1] - a[1] * f[0]];
    this.X = a.map(v => v * this.tanX); this.Y = this.up.map(v => v * this.tanY); this.Z = f.map((v, i) => v - this.X[i] * this.offX - this.Y[i] * this.offY);
  }
  project(x, z, y = 0) {
    const v = [x - this.pos[0], y - this.pos[1], z - this.pos[2]], d = a => v[0] * a[0] + v[1] * a[1] + v[2] * a[2], depth = d(this.fwd);
    return [(d(this.right) / depth / this.tanX + this.offX + 1) / 2 * this.w, (1 - d(this.up) / depth / this.tanY - this.offY) / 2 * this.h];
  }
  unproject(px, py) {
    const nx = px / this.w * 2 - 1, ny = 1 - py / this.h * 2, d = this.Z.map((v, i) => v + this.X[i] * nx + this.Y[i] * ny);
    if (d[1] > -0.01) return null; const t = -this.pos[1] / d[1]; return [this.pos[0] + d[0] * t, this.pos[2] + d[2] * t];
  }
}

// ---- The scene ----
const EARTH = [0xF2581A, 0xFFB414, 0x86B81E, 0xA8480F, 0xE8604E, 0x2E9C86, 0xC9862B, 0xA8324E, 0x5C7A1C, 0xE0A070];
const SEG_ROOM = 64, TURN_ROOM = 32;   // what the shader can hold
const linear = v => [16, 8, 0].map(b => (((v >> b) & 255) / 255) ** 2);
const LINGER = 2.4, BEAM_SPEED = 5.5;

const Scene = {
  cam: new Camera(), time: 0, last: 0, round: null, wrong: null, missed: null, hover: null, loupe: null, beam: null, lastTrace: null,
  born: new Map(), impacts: [], ripple: { at: [0, 0], age: 99 }, scale: Math.min(devicePixelRatio || 1, 2), slow: 0, C: new Float32Array(416),
  opts: { skin: 0, width: 1, brightness: 1, speed: 1, contact: 0.32 }, onStrike() {},
  balls: EARTH.map(c => ({ cell: null, at: [0, 0], h: 0, v: 0, r: 0, e: 0, tint: linear(c), held: false })),

  init(glCanvas, fxCanvas) {
    this.glc = glCanvas; this.fxc = fxCanvas; this.fx = fxCanvas.getContext('2d');
    glCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.ready = false; });
    glCanvas.addEventListener('webglcontextrestored', () => this.setup());
    return this.setup();
  },
  setup() {
    const gl = this.gl = this.glc.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) return false;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) { console.error(gl.getShaderInfoLog(s)); return false; }
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return false; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.uC = gl.getUniformLocation(prog, 'C'); this.uRes = gl.getUniformLocation(prog, 'Res'); this.uHalf = gl.getUniformLocation(prog, 'Half'); this.uRow = gl.getUniformLocation(prog, 'Row'); this.uEdge = gl.getUniformLocation(prog, 'Edge');
    this.art ??= { env: domeTexture(384, mirrorLight), soft: domeTexture(96, hallLight, 2.6), stars: starfield() };
    const tex = (unit, name, source, size) => {
      gl.activeTexture(gl.TEXTURE0 + unit); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      if (size) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform1i(gl.getUniformLocation(prog, name), unit); return t;
    };
    tex(1, 'Env', this.art.env, 384); tex(2, 'EnvSoft', this.art.soft, 96); tex(3, 'Stars', this.art.stars);
    this.decalTex = tex(0, 'Decal'); this.ready = true; this.resize(); this.refresh(); return true;
  },
  resize(free) {
    if (free) this.free = free; if (!this.free) return;
    const w = this.w = innerWidth, h = this.h = innerHeight, d = Math.min(devicePixelRatio || 1, 3);
    this.glc.width = Math.round(w * this.scale); this.glc.height = Math.round(h * this.scale);
    this.fxScale = Math.min(d, 2.5); this.fxc.width = Math.round(w * this.fxScale); this.fxc.height = Math.round(h * this.fxScale);
    const row = this.cam.row; this.cam.frame(w, h, this.free);
    if (Math.abs(row - this.cam.row) < 1e-6 && this.painted === this.cam.row) return;
    if (this.beam) {                             // squares changed shape: lay the beam out again where it was
      const b = this.beam, n = this.plan(this.lastTrace, b.done);
      this.impacts = []; n.head = b.head / b.total * n.total; n.after = b.after; this.strike(n, this.time - 1); this.beam = n;
    }
    this.refresh();
  },

  // Changes between 8 by 8 and 10 by 10. Square numbers mean something else afterwards, so the balls are cleared.
  useGrid(n) {
    if (n === SIZE) return;
    setGrid(n); this.cancelBeam(); this.hover = this.loupe = null; this.ripple.age = 99;
    this.balls.forEach(b => Object.assign(b, { cell: null, r: 0, h: 0, v: 0, e: 0, held: false })); this.resize();
  },

  // Arrows, marker plates, crossed-off squares and wrong guesses, painted onto the board.
  refresh() {
    const S = 1024, c = this.decal ??= Object.assign(document.createElement('canvas'), { width: S, height: S }), g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); const [ex, ez] = this.cam.edge; g.setTransform(S / 2 / ex, 0, 0, S / 2 / ez * this.cam.row, S / 2, S / 2); this.painted = this.cam.row; g.lineCap = g.lineJoin = 'round';
    for (let p = 1; p <= PORTS; p++) {
      const [x, y] = portCentre(p), shot = this.round?.byPort.get(p);
      if (shot && this.born.has(p)) box(g, rgb(0x04060E, 0.9), rgb(toneOf(shot)), 0.035, x - 0.46, y - 0.46, 0.92, 0.92, 0.12);
      else { const [, , dx, dy] = portStart(p), [ax, ay] = this.portSpots(p).arrow; g.strokeStyle = rgb(0xFFFFFF, 0.6); g.lineWidth = 0.055; g.beginPath(); g.moveTo(ax - dx * 0.07 - dy * 0.13, ay - dy * 0.07 + dx * 0.13); g.lineTo(ax + dx * 0.08, ay + dy * 0.08); g.lineTo(ax - dx * 0.07 + dy * 0.13, ay - dy * 0.07 - dx * 0.13); g.stroke(); }
    }
    const cross = ([x, y], r, s, w) => { seg(g, s, w, x - r, y - r, x + r, y + r); seg(g, s, w, x - r, y + r, x + r, y - r); };
    this.round?.notes.forEach(n => cross(cellCentre(n), 0.14, rgb(0xFFFFFF, 0.75), 0.055));
    this.missed?.forEach(n => { oval(g, null, rgb(0xFFE9A8, 0.35), 0.14, ...cellCentre(n), 0.42, 0.42); oval(g, null, rgb(0xFFF6D8), 0.05, ...cellCentre(n), 0.42, 0.42); });
    this.wrong?.forEach(n => { oval(g, rgb(0x300408, 0.75), rgb(0xFF4050), 0.05, ...cellCentre(n), 0.34, 0.34); cross(cellCentre(n), 0.16, rgb(0xFF6070), 0.07); });
    if (!this.ready) return;
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  },
  showRound(round, landed) { this.round = round; this.wrong = this.missed = null; this.born.clear(); if (landed) round?.byPort.forEach((_, p) => this.born.set(p, this.time - 1)); this.refresh(); },
  // Marks the bad guesses, and lights the balls that were not found until the next game.
  showAnswer(answer, guesses) {
    this.wrong = [...guesses].filter(n => !answer.has(n)); this.missed = new Set([...answer].filter(n => !guesses.has(n)));
    this.setBalls(answer); this.refresh();
  },
  markerAppeared(shot) { this.born.set(shot.entry, this.time); if (shot.exit) this.born.set(shot.exit, this.time); this.ripple = { at: portCentre(shot.entry), age: 0 }; this.refresh(); },

  setBalls(cells) {
    for (const b of this.balls) if (b.cell !== null && !cells.has(b.cell)) b.cell = null;
    for (const id of cells) {
      if (this.balls.some(b => b.cell === id)) continue;
      const b = this.balls.filter(b => b.cell === null).sort((a, z) => a.r - z.r)[0]; if (!b) return;
      Object.assign(b, { cell: id, at: cellCentre(id), h: 2.2, v: 0, e: 0, r: BALL_R, held: false });
    }
  },

  get beamRunning() { return !!this.beam && this.beam.after === 0; },
  plan(trace, done) {
    const { pts, retrace } = beamPath(trace, this.opts.contact), at = pts.map(p => this.cam.ground([p.c + 0.5 - HALF, p.r + 0.5 - HALF])), along = [0];
    for (let i = 1; i < at.length; i++) along[i] = along[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]);
    const fwd = along[along.length - 1], home = retrace === null ? 0 : along[retrace];
    return { at, along, corners: pts, fwd, home, total: fwd + home, head: 0, after: 0, reached: 0, lit: new Set(), done };
  },
  playBeam(trace, done) { this.cancelBeam(); this.lastTrace = trace; this.beam = this.plan(trace, done); },
  previewContact(v) {
    this.opts.contact = v; if (!this.lastTrace) return false; if (this.beamRunning) return true;
    const b = this.beam = this.plan(this.lastTrace, null); b.head = b.total; b.after = 0.001; this.impacts = []; this.strike(b, this.time - 1); return true;
  },
  cancelBeam() { this.beam = this.lastTrace = null; this.impacts = []; },
  fade(b = this.beam) { return b ? clamp(1 - (b.after - LINGER) / 1.2, 0, 1) : 0; },
  strike(b, when) {
    while (b.reached + 1 < b.corners.length && b.head >= b.along[b.reached + 1] - 1e-6) {
      const p = b.corners[++b.reached]; if (!p.ball) continue;
      b.lit.add(cellId(p.ball.c, p.ball.r));
      const [bx, bz] = this.cam.ground([p.ball.c + 0.5 - HALF, p.ball.r + 0.5 - HALF]);   // balls stay round, so step off from the centre
      this.impacts.push({ turn: b.at[b.reached], hit: [bx + p.hc - p.ball.c, bz + p.hr - p.ball.r], face: Math.atan2(p.hr - p.ball.r, p.hc - p.ball.c), born: when });
      if (when === this.time) this.onStrike();
    }
  },
  pointAlong(b, s) {
    if (s > b.fwd) s = b.home - (s - b.fwd);
    for (let i = 1; i < b.at.length; i++) if (s <= b.along[i]) { const l = b.along[i] - b.along[i - 1], k = l > 0 ? (s - b.along[i - 1]) / l : 0, a = b.at[i - 1], z = b.at[i]; return [a[0] + (z[0] - a[0]) * k, a[1] + (z[1] - a[1]) * k]; }
    return b.at[b.at.length - 1];
  },

  frame(now) {
    if (!this.ready || !this.free) return;
    const raw = now - this.last, b = this.beam, busy = b || this.ripple.age < 2 || this.hover || this.balls.some(q => q.held || q.h > 0 || (q.e > 0 && !this.missed?.has(q.cell)) || (q.cell === null && q.r > 0));
    if (!busy && raw < 0.030) return;            // half rate when nothing moves, to save the battery
    this.last = now; const dt = Math.min(raw, 0.1); this.time += dt;
    // If the phone cannot keep up, draw the scene with fewer pixels; the overlay stays sharp.
    if (busy && raw < 0.2) {
      this.slow = raw > 0.021 ? this.slow + 1 : Math.max(0, this.slow - 2);
      const floor = raw > 0.040 ? 1 : 1.5;
      if (this.slow > 45 && this.scale > floor) { this.scale = Math.max(floor, this.scale * 0.8); this.slow = 0; this.resize(); }
    }

    for (const q of this.balls) {
      if (q.cell === null) { q.r = Math.max(0, q.r - dt * 2.2); q.e = 0; continue; }
      if (q.held) { q.h = 0.35; q.v = 0; }
      else if (q.h > 0 || q.v > 0) { q.v -= 26 * dt; q.h += q.v * dt; if (q.h <= 0) { q.h = 0; q.v = q.v < -2.5 ? -q.v * 0.35 : 0; } }
      q.e = b?.lit.has(q.cell) ? Math.min(1, q.e + dt * 14) : Math.max(0, q.e - dt * 0.45);
      if (!b?.lit.has(q.cell) && this.missed?.has(q.cell)) q.e = Math.max(q.e, 0.82 + 0.18 * Math.sin(this.time * 3));   // a missed ball keeps glowing
    }
    if (b) {
      if (b.head < b.total) { b.head = Math.min(b.total, b.head + dt * BEAM_SPEED * this.opts.speed); this.strike(b, this.time); }
      else { b.after += dt; const done = b.done; b.done = null; done?.(); if (this.fade(b) <= 0 && this.beam === b) { this.beam = null; this.impacts = []; } }
    }
    this.ripple.age += dt;
    this.feed(); this.overlay();
  },

  feed() {
    const C = this.C, set = (i, ...v) => C.set(v, i * 4), k = this.cam, o = this.opts, s = SKINS[o.skin], b = this.beam, gl = this.gl;
    set(0, ...k.pos, this.time); set(1, ...k.X, 2 * k.tanY / this.glc.height); set(2, ...k.Y, k.aspect); set(3, ...k.Z, this.balls.reduce((n, q, i) => q.r > 0.01 ? i + 1 : n, 0));
    this.balls.forEach((q, i) => { const [x, z] = k.ground(q.at); set(4 + i, x, q.r + q.h, z, q.r); set(14 + i, ...q.tint, q.e); });
    const age = this.ripple.age; set(24, ...k.ground(this.ripple.at), age * 6.5, age < 2 ? (1 - age / 2) ** 2 : 0);
    set(25, ...linear(s.a), s.width * o.width); set(26, ...linear(s.b), this.fade() * o.brightness * s.glow);
    set(27, s.dashF, s.dashD, s.sway, s.swayF); set(28, s.flow, s.rainbow, s.jitter, s.flicker);
    const head = b ? Math.min(b.head, b.total) : 0;
    for (let i = 0; i < SEG_ROOM; i++) {
      if (b && i + 1 < b.at.length && head > b.along[i]) { const a = b.at[i], z = head >= b.along[i + 1] ? b.at[i + 1] : this.pointAlong(b, head); set(32 + i, a[0], a[1], z[0] - a[0], z[1] - a[1]); } else set(32 + i, 0, 0, 0, 0);
    }
    const turns = b ? b.along.filter((_, i) => b.corners[i].ball) : []; for (let i = 0; i < TURN_ROOM; i++) C[96 * 4 + i] = turns[i] ?? -99;
    const run = this.beamRunning; set(29, ...(run ? this.pointAlong(b, head) : [0, 0]), run ? Math.min(o.brightness, 1.2) : 0, head);
    const h = this.hover, at = h?.port ? portCentre(h.port) : h?.cell != null ? cellCentre(h.cell) : null, mate = h?.port ? this.partner(h.port) : null;
    set(30, ...k.ground(at ?? [0, 0]), at ? 0.9 : 0, b ? b.at.length - 1 : 0); set(31, ...k.ground(mate ? portCentre(mate) : [0, 0]), mate ? 0.8 : 0, 0);
    gl.viewport(0, 0, this.glc.width, this.glc.height); gl.uniform4fv(this.uC, C); gl.uniform2f(this.uRes, this.glc.width, this.glc.height); gl.uniform1f(this.uHalf, HALF); gl.uniform1f(this.uRow, k.row); gl.uniform2f(this.uEdge, ...k.edge); gl.drawArrays(gl.TRIANGLES, 0, 3);
  },
  partner(p) { const s = this.round?.byPort.get(p); return s?.kind === 'ricochet' ? (s.entry === p ? s.exit : s.entry) : null; },

  // ---- Overlay: numbers, animated markers, bounce flashes, the magnifier ----
  // Places a drawing on the board. It keeps its shape even where the squares are deeper than they are wide.
  onBoard(x, row, scale, draw) {
    const g = this.fx, k = this.cam, y = row * k.row, c = k.project(x, y), l = k.project(x - 0.5, y), r = k.project(x + 0.5, y), t = k.project(x, y - 0.5), b = k.project(x, y + 0.5);
    g.save(); g.transform((r[0] - l[0]) * scale, (r[1] - l[1]) * scale, (b[0] - t[0]) * scale, (b[1] - t[1]) * scale, c[0], c[1]); draw(g); g.restore();
  },
  overlay() {
    const g = this.fx; g.setTransform(this.fxScale, 0, 0, this.fxScale, 0, 0); g.clearRect(0, 0, this.w, this.h); g.lineCap = g.lineJoin = 'round';
    this.drawImpacts(g);
    const hot = this.hover?.port, mate = hot ? this.partner(hot) : null, laser = SKINS[this.opts.skin].a;
    for (let p = 1; p <= PORTS; p++) {
      const born = this.born.get(p), shot = born === undefined ? null : this.round?.byPort.get(p), at = this.portSpots(p);
      const number = () => this.onBoard(...at.num, p === hot || p === mate ? 1.25 : 1, q => {
        q.font = `700 0.46px ${UI_FONT}`; q.textAlign = 'center'; q.lineWidth = 0.13; q.strokeStyle = 'rgba(3,5,14,0.85)'; q.strokeText(p, 0, 0.165);
        q.fillStyle = rgb(shot ? toneOf(shot) : 0xF2F5FC); q.fillText(p, 0, 0.165);
      });
      if (!shot) { number(); continue; }
      const age = this.time - born, pop = age < 0.45 ? 1 + 1.1 * Math.sin(age / 0.45 * Math.PI) * (1 - age / 0.45) : 1;
      this.onBoard(...at.mark, pop * at.size, q => drawMarker(q, shot, p, age, laser)); number();
    }
    if (this.loupe) this.drawLoupe(g);
  },
  drawLoupe(g) {
    const { x, y } = this.loupe, R = 52, z = 1.9, cx = clamp(x, R + 6, this.w - R - 6), cy = Math.max(R + 6, y - 92), k = this.scale, r = R / z;
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fillStyle = '#05070f'; g.fill(); g.clip();
    // Copy only what is really on the canvas; reading past its edge fails in Safari.
    const l = Math.max(0, x - r), t = Math.max(0, y - r), e = Math.min(this.w, x + r), b = Math.min(this.h, y + r);
    if (e > l && b > t) g.drawImage(this.glc, l * k, t * k, (e - l) * k, (b - t) * k, cx + (l - x) * z, cy + (t - y) * z, (e - l) * z, (b - t) * z);
    g.restore(); oval(g, null, rgb(0xFFFFFF, 0.9), 2.5, cx, cy, R, R);
    if (this.hover?.port) { g.font = `700 15px ${UI_FONT}`; box(g, '#f2f5fc', null, 0, cx - 19, cy + R - 13, 38, 25, 12.5); label(g, this.hover.port, cx, cy + R, 13, '#0a0f20', 700); }
  },
  drawImpacts(g) {
    const s = SKINS[this.opts.skin], laser = s.rainbow ? 0xFFFFFF : s.a, hold = this.fade(), k = this.cam;
    for (const m of this.impacts) {
      const age = this.time - m.born, burst = clamp(1 - age / 0.55, 0, 1), [x, y] = k.project(...m.hit, BALL_R);
      const l = k.project(m.hit[0] - 0.5, m.hit[1], BALL_R), r = k.project(m.hit[0] + 0.5, m.hit[1], BALL_R), px = Math.hypot(r[0] - l[0], r[1] - l[1]);
      const tip = k.project(...m.turn, BALL_R), dx = tip[0] - x, dy = tip[1] - y, len = Math.hypot(dx, dy);
      if (len > px * 0.08) {
        const f = g.createLinearGradient(x, y, ...tip), wx = -dy / len * px * 0.10, wy = dx / len * px * 0.10; f.addColorStop(0, rgb(0xFFFFFF, 0.75 * hold)); f.addColorStop(1, rgb(laser, 0.28 * hold));
        shape(g, f, null, 0, [[x, y], [tip[0] + wx, tip[1] + wy], [tip[0] - wx, tip[1] - wy]]);
      }
      const rr = px * (0.24 + 0.50 * burst), f = g.createRadialGradient(x, y, 0, x, y, rr);
      f.addColorStop(0, rgb(0xFFFFFF, hold)); f.addColorStop(0.12, rgb(0xFFFFFF, hold)); f.addColorStop(0.34, rgb(laser, 0.6 * hold)); f.addColorStop(1, rgb(laser, 0)); dot(g, f, x, y, rr);
      if (burst > 0) {
        const ring = px * (0.15 + 0.75 * (1 - burst * burst)); oval(g, null, rgb(0xFFFFFF, burst), px * 0.05 * burst, x, y, ring, ring);
        for (let i = 0; i < 9; i++) { const a = m.face + (i - 4) * 0.30, d = px * (1.15 - burst) * (0.55 + 0.3 * (i * 7 % 5) / 4); seg(g, rgb(i % 2 ? laser : 0xFFFFFF, burst), px * 0.035, x + Math.cos(a) * d * 0.55, y + Math.sin(a) * d * 0.55, x + Math.cos(a) * d, y + Math.sin(a) * d); }
      }
      const sp = px * (0.26 + 0.04 * Math.sin(this.time * 11) + 0.5 * burst), th = px * 0.028, w = rgb(0xFFFFFF, 0.95 * hold);
      shape(g, w, null, 0, [[x + sp, y], [x, y + th], [x - sp, y], [x, y - th]]); shape(g, w, null, 0, [[x, y + sp], [x - th, y], [x, y - sp], [x + th, y]]);
    }
  },

  // Where a port's number and its arrow or marker sit. They never move during a game. Side ports put the
  // marker beside the number, or above it where the squares are deep enough.
  portSpots(p) {
    const [x, y] = portCentre(p), [, , dx, dy] = portStart(p);
    if (dx && this.cam.row >= 1.1) return { num: [x, y + 0.27], mark: [x, y - 0.17], arrow: [x, y - 0.17], size: 0.72 };
    if (dx) return { num: [x - dx * 0.25, y], mark: [x + dx * 0.21, y], arrow: [x + dx * 0.29, y], size: 0.54 };
    return { num: [x, y - dy * 0.30], mark: [x, y + dy * 0.15], arrow: [x, y + dy * 0.24], size: 0.72 };
  },
  toSquares(px, py) { const g = this.cam.unproject(px, py); return g && [g[0], g[1] / this.cam.row]; },
  toScreen(at) { return this.cam.project(...this.cam.ground(at)); },

  // What is under a point on the screen: a port (its number counts too) or a square.
  pick(px, py) {
    const g = this.toSquares(px, py); if (!g) return null;
    let c = Math.floor(g[0] + HALF), r = Math.floor(g[1] + HALF); if (onBoard(c, r)) return { cell: cellId(c, r) };
    if (c < -3 || c > SIZE + 2 || r < -3 || r > SIZE + 2) return null;
    const port = portAt(clamp(c, -1, SIZE), clamp(r, -1, SIZE)); return port ? { port } : null;
  },
};
