// The rules and the drawn beam path. A port of Board.cs and BeamPath.cs; keep them in step.
// A ball is a number: row * SIZE + column.
const BALL_R = 0.41;
// The grid: 8 or 10 squares a side. MAX_SEGMENTS is how finely the drawn beam may be curved.
let SIZE, PORTS, HALF, MAX_SEGMENTS;
function setGrid(n) { SIZE = n; PORTS = n * 4; HALF = n / 2; MAX_SEGMENTS = n === 8 ? 24 : 40; }
setGrid(8);
const cellId = (c, r) => r * SIZE + c;
const cellAt = id => ({ c: id % SIZE, r: Math.floor(id / SIZE) });
const onBoard = (c, r) => c >= 0 && c < SIZE && r >= 0 && r < SIZE;

// Ports run counter-clockwise from the top left: [column, row, direction x, direction y].
function portStart(p) {
  if (p <= SIZE) return [-1, p - 1, 1, 0];
  if (p <= SIZE * 2) return [p - SIZE - 1, SIZE, 0, -1];
  if (p <= SIZE * 3) return [SIZE, SIZE * 3 - p, -1, 0];
  return [SIZE * 4 - p, -1, 0, 1];
}

function portAt(c, r) {
  const okC = c >= 0 && c < SIZE, okR = r >= 0 && r < SIZE;
  if (c === -1 && okR) return r + 1;
  if (r === SIZE && okC) return c + SIZE + 1;
  if (c === SIZE && okR) return SIZE * 3 - r;
  if (r === -1 && okC) return SIZE * 4 - c;
  return null;
}

// Returns { entry, exit, kind: 'blast' | 'lock' | 'ricochet', nodes: [{ c, r, balls: [{ c, r }] }] }.
function fireLaser(port, balls) {
  const has = (c, r) => onBoard(c, r) && balls.has(cellId(c, r));
  let [x, y, dx, dy] = portStart(port), inside = false;
  const nodes = [{ c: x, r: y, balls: [] }];
  for (;;) {
    const ax = x + dx, ay = y + dy;
    // A ball dead ahead always wins, even over a ball diagonal to the entry square.
    if (has(ax, ay)) {
      const reach = 1 - BALL_R;
      nodes.push({ c: x + dx * reach, r: y + dy * reach, balls: [{ c: ax, r: ay }] });
      return { entry: port, exit: null, kind: 'blast', nodes };
    }
    const px = -dy, py = dx;
    const a = has(ax + px, ay + py), b = has(ax - px, ay - py);
    if (a || b) {
      const touched = [];
      if (a) touched.push({ c: ax + px, r: ay + py });
      if (b) touched.push({ c: ax - px, r: ay - py });
      if (!inside) {
        nodes.push({ c: x + dx * 0.5, r: y + dy * 0.5, balls: touched });
        return { entry: port, exit: port, kind: 'lock', nodes };
      }
      const last = nodes[nodes.length - 1];
      if (last.c === x && last.r === y) last.balls.push(...touched);
      else nodes.push({ c: x, r: y, balls: touched });
      if (a && b) return { entry: port, exit: port, kind: 'lock', nodes };
      [dx, dy] = a ? [-px, -py] : [px, py];
      continue;
    }
    x = ax; y = ay; inside = true;
    if (!onBoard(x, y)) {
      nodes.push({ c: x, r: y, balls: [] });
      const exit = portAt(x, y);
      return { entry: port, exit, kind: exit === port ? 'lock' : 'ricochet', nodes };
    }
  }
}

const sameResult = (a, b) => a.kind === b.kind &&
  (a.entry === b.entry && a.exit === b.exit || a.kind === 'ricochet' && a.entry === b.exit && a.exit === b.entry);

// The beam as drawn: it curves out of its lane towards the ball, bounces, and curves back.
// Points are { c, r, ball?, hc, hr }; retrace is the point from which a Mirror Lock goes home.
function beamPath(trace, contact) {
  const nodes = trace.nodes, pts = [{ c: nodes[0].c, r: nodes[0].r }];
  const bounces = nodes.filter(n => n.balls.length).length - (trace.kind === 'blast' ? 1 : 0);
  const straight = nodes.length - 1 + nodes.reduce((s, n) => s + Math.max(n.balls.length - 1, 0), 0);
  const pieces = Math.min(7, Math.max(1, Math.trunc((MAX_SEGMENTS - straight) / Math.max(bounces * 2, 1))));
  const end = () => pts[pts.length - 1];
  const add = p => {
    if (Math.abs(end().c - p.c) + Math.abs(end().r - p.r) > 1e-9) pts.push(p);
    else if (p.ball) pts[pts.length - 1] = p;
  };
  const curve = (a, m, b) => {
    for (let k = 1; k < pieces; k++) {
      const t = k / pieces, u = 1 - t;
      add({ c: u * u * a.c + 2 * u * t * m.c + t * t * b.c, r: u * u * a.r + 2 * u * t * m.r + t * t * b.r });
    }
    add(b);
  };
  const towards = (n, o, d) => ({ c: n.c + Math.sign(o.c - n.c) * d, r: n.r + Math.sign(o.r - n.r) * d });
  const bounce = (ball, turn, from) => {
    const dc = from.c - ball.c, dr = from.r - ball.r, k = BALL_R / Math.hypot(dc, dr);
    const hc = ball.c + dc * k, hr = ball.r + dr * k;
    return { c: turn.c + (hc - turn.c) * contact, r: turn.r + (hr - turn.r) * contact, ball, hc, hr };
  };
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i], prev = nodes[i - 1], last = i === nodes.length - 1;
    if (!n.balls.length) { add({ c: n.c, r: n.r }); continue; }
    if (last && trace.kind === 'blast') { add({ c: n.c, r: n.r, ball: n.balls[0], hc: n.c, hr: n.r }); continue; }
    if (last && i === 1 && (n.c % 1 !== 0 || n.r % 1 !== 0)) {
      const p = pts[0];
      curve(p, { c: p.c + (n.c - p.c) * 0.7, r: p.r + (n.r - p.r) * 0.7 }, bounce(n.balls[0], n, nodes[0]));
      n.balls.slice(1).forEach(b => add(bounce(b, n, nodes[0])));
      return { pts, retrace: pts.length - 1 };
    }
    const from = towards(n, prev, 0.5);
    add(from);
    const home = pts.length - 1;
    curve(from, towards(n, prev, 0.14), bounce(n.balls[0], n, n));
    n.balls.slice(1).forEach(b => add(bounce(b, n, n)));
    if (last) { curve(end(), towards(n, prev, 0.14), from); return { pts, retrace: home }; }
    curve(end(), towards(n, nodes[i + 1], 0.14), towards(n, nodes[i + 1], 0.5));
  }
  return { pts, retrace: null };
}

function randomLayout(count) {
  const set = new Set();
  while (set.size < count) set.add(Math.floor(Math.random() * SIZE * SIZE));
  return set;
}
