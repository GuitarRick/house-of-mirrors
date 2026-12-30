// The game: rounds, touch, sounds and panels. Follows MainWindow.xaml.cs and Round.cs.
{
const $ = id => document.getElementById(id);
const KEY = 'house-of-mirrors';
const opts = { skin: 0, width: 1, brightness: 1, speed: 1, contact: 32, sound: true, size: 8, balls8: 5, balls10: 6, seen: false, best: {} };
const RANGE = { 8: [3, 6], 10: [4, 10] };   // how many balls each grid allows
let game = null;       // { phase: 'hide' | 'pass' | 'seek' | 'open' | 'train', size, duel, seeker, scores, hidden, guesses, notes, shots, balls }
let pending = null;    // fired, but its marker waits for the beam to land
let tool = null;       // 'test' | 'cross' | null
let show = null;       // ports left to replay after the answer

// ---- Sounds: the same recipes as Sounds.cs, mixed by Web Audio ----
const Sound = {
  start() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!this.ac) {
      const ac = this.ac = new AC(), rate = ac.sampleRate, tone = (hz, t) => Math.sin(TAU * hz * t);
      const make = (sec, wave) => {
        const n = Math.floor(sec * rate), buf = ac.createBuffer(1, n, rate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = clamp(wave(i / rate) * Math.min(1, (i + 1) / 120, (n - i) / 120), -1, 1);
        return buf;
      };
      let low = 0, mid = 0; const kl = 1 - 0.95 ** (44100 / rate), km = 1 - 0.7 ** (44100 / rate), notes = [523, 659, 784, 1047];
      this.bank = {
        laser: make(0.28, t => 0.21 * tone(1500 * Math.exp(-t * 7) + 180, t) * Math.exp(-t * 9)),
        chime: make(0.5, t => 0.13 * (tone(1318, t) + 0.6 * tone(2637, t) + 0.3 * tone(3951, t)) * Math.exp(-t * 9)),
        blast: make(1.3, t => {
          const n = Math.random() * 2 - 1; low += (n - low) * kl; mid += (n - mid) * km;
          const crackle = Math.random() < 0.004 ? n * Math.exp(-t * 3) : 0;
          return 0.85 * Math.tanh(1.6 * n * Math.exp(-t * 45) + 2.2 * mid * Math.exp(-t * 7) + 5 * low * Math.exp(-t * 3.2) + 1.1 * Math.sin(TAU * (30 * t + 20 * (1 - Math.exp(-t * 6)))) * Math.exp(-t * 3.5) + 1.4 * crackle);
        }),
        lock: make(0.6, t => 0.17 * tone(t % 0.12 < 0.06 ? 880 : 1174, t) * Math.exp(-t * 5)),
        ricochet: make(0.55, t => 0.18 * tone(700 + 900 * t + 120 * Math.sin(t * 60), t) * Math.exp(-t * 6)),
        place: make(0.16, t => 0.18 * tone(520, t) * Math.exp(-t * 30)),
        win: make(1.4, t => { const n = Math.min(Math.floor(t / 0.14), 3); return 0.17 * (tone(notes[n], t) + 0.4 * tone(notes[n] * 2, t)) * Math.exp(-(t - n * 0.14) * 3.2); }),
      };
    }
    if (this.ac.state !== 'running') this.ac.resume().catch(() => {});   // iOS suspends audio after calls and app switches
  },
  play(name) {
    if (!opts.sound || !this.ac) return;
    const s = this.ac.createBufferSource(); s.buffer = this.bank[name]; s.connect(this.ac.destination); s.start(); this.played = (this.played || 0) + 1;
  },
};

// ---- Saving: iOS often reloads a page left in the background, so every move is kept ----
const pack = () => ({ opts, game: game && { ...game, hidden: [...game.hidden], guesses: [...game.guesses], notes: [...game.notes], byPort: undefined } });
function save() { try { localStorage.setItem(KEY, JSON.stringify(pack())); } catch { } }
function unpack(d) {
  if (!d) return; const o = d.opts || {};
  for (const [k, lo, hi] of [['skin', 0, 9], ['width', 0.5, 2], ['brightness', 0.4, 2], ['speed', 0.3, 3], ['contact', 0, 100], ['balls8', 3, 6], ['balls10', 4, 10]]) if (Number.isFinite(o[k])) opts[k] = clamp(o[k], lo, hi);
  for (const k of ['sound', 'seen']) if (typeof o[k] === 'boolean') opts[k] = o[k];
  opts.skin = Math.round(opts.skin); opts.size = o.size === 10 ? 10 : 8; opts.balls8 = Math.round(opts.balls8); opts.balls10 = Math.round(opts.balls10);
  // Best scores used to be kept by ball count alone; those were all 8 by 8.
  if (o.best && typeof o.best === 'object') for (const [k, v] of Object.entries(o.best)) opts.best[k.includes('x') ? k : '8x' + k] = v;
  const g = d.game;
  if (g && Array.isArray(g.shots) && Array.isArray(g.hidden)) {
    game = { ...g, size: g.size === 10 ? 10 : 8, hidden: new Set(g.hidden), guesses: new Set(g.guesses), notes: new Set(g.notes) }; index();
  }
}
function index() { game.byPort = new Map(); for (const s of game.shots) { game.byPort.set(s.entry, s); if (s.exit) game.byPort.set(s.exit, s); } }

// ---- Words and numbers ----
const say = t => { $('msg').textContent = t; };
const laser = () => SKINS[opts.skin].a;
const describe = t => t.kind === 'ricochet' ? `a Ricochet to ${t.exit}` : `a ${NAMES[t.kind]}`;
const explain = t => t.kind === 'blast' ? `Fired from ${t.entry}. It ran head-on into a ball.` : t.kind === 'lock' ? `Fired from ${t.entry}. It came straight back out.` : `In at ${t.entry}, out at ${t.exit}.`;
// Training says why, not only what.
function reason(t) {
  const met = t.nodes.filter(n => n.balls.length), balls = met.reduce((n, m) => n + m.balls.length, 0), end = met[met.length - 1];
  const turns = met.length - (t.kind === 'blast' ? 1 : 0), bent = turns ? `turned ${turns === 1 ? 'once' : turns === 2 ? 'twice' : turns + ' times'}, then ` : '';
  if (t.kind === 'blast') return `Blast: the laser ${bent}ran head-on into a ball.`;
  if (t.kind === 'lock') return end.balls.length > 1 && met.length ? 'Mirror Lock: caught between two balls, so it went back the way it came.' : 'Mirror Lock: a ball beside the entry square sent it straight back.';
  return balls ? `Ricochet: turned by ${balls === 1 ? 'one ball' : balls + ' balls'} and left at ${t.exit}.` : `Nothing in the way, so it went straight through to ${t.exit}.`;
}
const cost = s => s.kind === 'ricochet' ? 2 : 1;
const misplaced = () => game.phase === 'open' ? [...game.guesses].filter(g => !game.hidden.has(g)).length : 0;
const score = () => game.shots.reduce((n, s) => n + cost(s), 0) + misplaced() * 5;
const bestKey = () => `${game.size}x${game.balls}`;
const placing = () => game.phase === 'hide' ? game.hidden : game.guesses;
const matchOver = () => game.scores[0] != null && game.scores[1] != null;
const clearCallout = () => { Callout.clear(); $('callout').hidden = true; };
function showResult(t, pair) {
  Sound.play(t.kind); Callout.show({ kind: t.kind, entry: t.entry, exit: t.exit, pair }, laser(), performance.now() / 1000);
  $('callout').hidden = false; $('callout').setAttribute('aria-label', NAMES[t.kind]);
}

function hud() {
  const p = game.phase, placed = placing().size, rival = 1 - game.seeker;
  $('score').textContent = score() - (pending ? cost(pending) : 0);      // held back until the marker lands
  $('placed').textContent = `${placed}/${game.balls}`;
  $('best').textContent = (game.duel ? game.scores[rival] : opts.best[bestKey()]) ?? '–';
  for (const id of ['score', 'best']) $(id).parentElement.hidden = p === 'train';
  $('bestLabel').textContent = game.duel ? `Player ${rival + 1}` : 'Best';
  $('role').textContent = p === 'train' ? 'Training' : !game.duel ? `${game.balls} hidden balls` : p === 'hide' || p === 'pass' ? `Player ${rival + 1} is hiding` : `Player ${game.seeker + 1} is seeking`;
  const [text, on] = p === 'train' ? ['Clear the board', placed > 0] : p === 'hide' ? ['Done hiding', placed === game.balls] : p === 'seek' ? ['Check my answer', placed === game.balls]
    : game.duel && !matchOver() ? ['Swap seats', true] : ['Replay every shot', game.shots.length > 0];
  $('action').textContent = text; $('action').disabled = !on;
  for (const t of ['test', 'cross']) { $(t).setAttribute('aria-pressed', tool === t); $(t).disabled = p !== 'seek'; }
}

// ---- Starting games ----
function wipe() { Scene.cancelBeam(); clearCallout(); pending = show = tool = null; }
function newGame(props) {
  const size = props.size ?? opts.size; Scene.useGrid(size);
  return { size, duel: false, seeker: 0, scores: [null, null], hidden: new Set(), guesses: new Set(), notes: new Set(), shots: [], byPort: new Map(), balls: opts['balls' + size], ...props };
}
function solo() {
  wipe(); game = newGame({ phase: 'seek' }); game.hidden = randomLayout(game.balls); restore();
  say(`${game.balls} mirror balls are hidden. Tap a number on the rim to fire the laser.`);
}
// Training: put down any number of balls and see what the laser makes of them. Nothing is hidden or scored.
function train() { wipe(); game = newGame({ phase: 'train' }); game.balls = RANGE[game.size][1]; restore(); }
function forget() { pending = null; game.shots = []; index(); Scene.showRound(game); }   // the markers belong to the old layout
function duel() { game = newGame({ duel: true, seeker: 1 }); hide(); }
function hide() {
  wipe(); game = newGame({ phase: 'hide', duel: true, seeker: game.seeker, scores: game.scores, size: game.size, balls: game.balls }); restore();
  say(`Player ${2 - game.seeker}, hide ${game.balls} balls while player ${game.seeker + 1} looks away.`);
}
// Puts the board, panels and buttons in step with the game, also after a reload.
function restore() {
  const p = game.phase; Scene.useGrid(game.size); Scene.showRound(game, true);
  Scene.setBalls(p === 'hide' || p === 'open' ? game.hidden : p === 'seek' || p === 'train' ? game.guesses : new Set());
  if (p === 'open') { Scene.wrong = [...game.guesses].filter(g => !game.hidden.has(g)); Scene.refresh(); say('Tap any number to see the real path.'); }
  else if (p === 'train') say(`Place 1 to ${game.balls} balls, then tap any number to see what the laser does.`);
  else if (p === 'hide') say(`Hide ${game.balls} balls, then pass the phone.`); else say('Tap a number to fire. Tap a square to place a ball.');
  if (p === 'pass') curtain(); hud(); save();
}
function curtain() {
  $('curtainTitle').textContent = `Player ${game.seeker + 1}, take the phone`;
  $('curtainText').textContent = `${game.balls} mirror balls are hidden. Find them for the lowest score.`; $('curtain').hidden = false; $('start').focus();
}

// ---- Playing ----
function land() {
  if (!pending) return; const s = pending; pending = null;
  showResult(s, s.pair); Scene.markerAppeared(s); hud();
}
function trace(t) {
  Sound.play('laser'); say(`Firing from ${t.entry}…`);
  Scene.playBeam(t, () => { showResult(t, game.byPort.get(t.entry)?.pair ?? -1); say(explain(t)); });
}
function tapPort(port) {
  land(); clearCallout(); show = null;
  if (game.phase === 'hide' || game.phase === 'open') return trace(fireLaser(port, game.hidden));
  if (game.phase === 'train') {
    const t = fireLaser(port, game.guesses), old = game.byPort.get(port); Sound.play('laser'); say(`Firing from ${port}…`);
    if (!old) { pending = { entry: port, exit: t.exit, kind: t.kind, pair: t.kind === 'ricochet' ? game.shots.filter(s => s.pair >= 0).length : -1 }; game.shots.push(pending); index(); save(); }
    return Scene.playBeam(t, () => { if (old) showResult(t, old.pair); else land(); say(reason(t)); });
  }
  if (game.phase !== 'seek') return;
  const guess = fireLaser(port, game.guesses), old = game.byPort.get(port);
  if (tool === 'test' || old) {
    const agrees = old && sameResult(guess, old); Sound.play('laser'); say('Testing your layout. No charge.');
    Scene.playBeam(guess, () => {
      if (old) showResult(old, old.pair);
      say(!old ? `Your layout gives ${describe(guess)}. Not fired, no charge.` : agrees ? 'Your layout agrees with this marker.' : `Your layout gives ${describe(guess)}, which does not match this marker.`);
    });
    if (tool === 'test') { tool = null; hud(); }
    return;
  }
  const real = fireLaser(port, game.hidden);
  const shot = { entry: port, exit: real.exit, kind: real.kind, pair: real.kind === 'ricochet' ? game.shots.filter(s => s.pair >= 0).length : -1 };
  pending = shot; game.shots.push(shot); index(); Sound.play('laser'); say(`Firing from ${port} through your layout…`);
  Scene.playBeam(guess, () => {
    land(); const agrees = sameResult(guess, shot);
    say(!game.guesses.size ? explain(shot) : agrees ? 'Just as your layout predicts.' : `Your layout predicts ${describe(guess)}.`);
  });
  hud(); save();
}
function tapCell(id) {
  if (game.phase === 'hide') {
    if (!game.hidden.delete(id)) { if (game.hidden.size >= game.balls) return say('All the balls are hidden. Tap one to pick it up, or drag it.'); game.hidden.add(id); }
    Scene.setBalls(game.hidden);
  } else if (game.phase === 'train') {
    if (!game.guesses.has(id) && game.guesses.size >= game.balls) return say(`${game.balls} balls is the most for this grid. Tap one to pick it up, or drag it.`);
    Scene.cancelBeam(); clearCallout(); forget(); if (!game.guesses.delete(id)) game.guesses.add(id);
    Scene.setBalls(game.guesses); say(game.guesses.size ? 'Tap any number to fire, or drag a ball to move it.' : `Place 1 to ${game.balls} balls, then tap any number.`);
  } else if (game.phase === 'seek') {
    land(); Scene.cancelBeam(); clearCallout();
    if (tool === 'cross') { if (game.guesses.has(id)) return say('There is a ball on that square.'); if (!game.notes.delete(id)) game.notes.add(id); Scene.refresh(); save(); return; }
    if (!game.guesses.delete(id)) {
      if (game.guesses.size >= game.balls) return say('Every ball is placed. Tap one to pick it up, or drag it.');
      if (game.notes.delete(id)) Scene.refresh(); game.guesses.add(id);
    }
    Scene.setBalls(game.guesses);
    say(game.guesses.size === game.balls ? 'Every ball is placed. Check your answer when you are sure.' : 'Tap a number to fire, or drag a ball to move it.');
  } else return;
  Sound.play('place'); hud(); save();
}
function moveBall(from, to) {
  const set = placing(); if (set.has(to) || !set.has(from)) return false;
  if (game.phase === 'train') forget(); else land(); Scene.cancelBeam(); clearCallout(); set.delete(from); set.add(to); if (game.notes.delete(to)) Scene.refresh(); Sound.play('place'); save(); return true;
}
function reveal() {
  land(); wipe(); game.phase = 'open'; Scene.setBalls(game.hidden); Scene.wrong = [...game.guesses].filter(g => !game.hidden.has(g)); Scene.refresh();
  const missed = misplaced(), total = score();
  let verdict = missed ? `${missed} misplaced, ${missed * 5} penalty points. Final score ${total}.` : `Perfect. You found every ball for ${total} points.`;
  Sound.play(missed ? 'blast' : 'win');
  if (game.duel) {
    game.scores[game.seeker] = total; const [a, b] = game.scores;
    if (matchOver()) verdict += a === b ? ` It is a draw at ${a}.` : ` Player ${a < b ? 1 : 2} wins, ${Math.min(a, b)} to ${Math.max(a, b)}.`;
  } else if (!(opts.best[bestKey()] <= total)) { opts.best[bestKey()] = total; verdict += ' That is your best yet.'; }
  say(verdict + ' Tap any number to see the real path.'); hud(); save();
}
function nextInShow() {
  if (!show || game.phase !== 'open' || !show.length) { show = null; return; }
  const mine = show, t = fireLaser(show.shift(), game.hidden); clearCallout(); Sound.play('laser'); say(`Firing from ${t.entry}…`);
  Scene.playBeam(t, () => { showResult(t, game.byPort.get(t.entry)?.pair ?? -1); say(explain(t)); setTimeout(() => { if (show === mine) nextInShow(); }, 2200); });
}

// ---- Touch: press, slide to the right spot, let go. A magnifier shows what is under the finger. ----
const LIFT = 46; let press = null;
const fx = $('fx');
fx.addEventListener('pointerdown', e => {
  if (press || !game) return; Sound.start(); fx.setPointerCapture?.(e.pointerId);
  const hit = Scene.pick(e.clientX, e.clientY), can = game.phase === 'seek' && tool !== 'cross' || game.phase === 'hide' || game.phase === 'train';
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, hit, ball: can && hit?.cell != null ? Scene.balls.find(b => b.cell === hit.cell) : null, drag: false };
  Scene.hover = hit;
  press.timer = setTimeout(() => { if (press && !press.drag && press.hit) Scene.loupe = { x: press.nx ?? press.x, y: press.ny ?? press.y }; }, 180);
});
fx.addEventListener('pointermove', e => {
  if (!press || e.pointerId !== press.id) return; press.nx = e.clientX; press.ny = e.clientY;
  const far = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10;
  if (press.ball && (press.drag || far)) {
    press.drag = true; Scene.loupe = null; const lift = e.pointerType === 'mouse' ? 0 : LIFT, g = Scene.toSquares(e.clientX, e.clientY - lift);
    // The ball rides above the finger so it stays in sight.
    if (g) { press.ball.held = true; press.ball.at = [clamp(g[0], 0.4 - HALF, HALF - 0.4), clamp(g[1], 0.4 - HALF, HALF - 0.4)]; }
    press.hit = Scene.pick(e.clientX, e.clientY - lift); Scene.hover = press.hit?.cell != null ? press.hit : null; return;
  }
  if (!far && !Scene.loupe) return;
  press.hit = Scene.hover = Scene.pick(e.clientX, e.clientY); if (e.pointerType !== 'mouse') Scene.loupe = press.hit ? { x: e.clientX, y: e.clientY } : null;
});
function release(e, act) {
  if (!press || e.pointerId !== press.id) return; const p = press; press = null; clearTimeout(p.timer); Scene.hover = Scene.loupe = null;
  if (p.drag) {
    const from = p.ball.cell, to = p.hit?.cell; p.ball.held = false;
    if (act && to != null && to !== from && moveBall(from, to)) p.ball.cell = to;
    if (p.ball.cell !== null) p.ball.at = cellCentre(p.ball.cell);
  } else if (act && p.hit) { if (p.hit.port) tapPort(p.hit.port); else tapCell(p.hit.cell); }
}
fx.addEventListener('pointerup', e => { Sound.start(); release(e, true); });
fx.addEventListener('pointercancel', e => release(e, false));
for (const n of ['gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(n, e => e.preventDefault());

// ---- Buttons and panels ----
const sheets = ['laserSheet', 'menuSheet', 'rules'];
const open = id => { sheets.forEach(s => { $(s).hidden = s !== id; }); $('shade').hidden = !id || id === 'rules'; if (id === 'menuSheet') fillMenu(); if (id) $(id).querySelector('button.close, button.primary')?.focus({ preventScroll: true }); };
$('shade').onclick = () => open(null);
document.querySelectorAll('.close').forEach(b => { b.onclick = () => open(null); });
$('play').onclick = () => { open(null); opts.seen = true; save(); };
$('laser').onclick = () => open('laserSheet');
$('menu').onclick = () => open('menuSheet');
$('how').onclick = () => open('rules');
$('test').onclick = () => { tool = tool === 'test' ? null : 'test'; hud(); say(tool ? 'Tap a number to test your layout. It is free.' : 'Tap a number to fire.'); };
$('cross').onclick = () => { tool = tool === 'cross' ? null : 'cross'; hud(); say(tool ? 'Tap squares to cross them off. Tap Cross off again to stop.' : 'Tap a square to place a ball.'); };
$('action').onclick = () => {
  if (game.phase === 'train') { Scene.cancelBeam(); clearCallout(); game.guesses.clear(); forget(); restore(); }
  else if (game.phase === 'hide') { wipe(); game.phase = 'pass'; Scene.setBalls(new Set()); curtain(); hud(); save(); }
  else if (game.phase === 'seek') reveal();
  else if (game.duel && !matchOver()) { game.seeker = 1 - game.seeker; hide(); }
  else { show = game.shots.map(s => s.entry); nextInShow(); }
};
$('start').onclick = () => { $('curtain').hidden = true; game.phase = 'seek'; restore(); say('Tap a number on the rim to fire the laser.'); };
$('solo').onclick = () => { open(null); solo(); };
$('train').onclick = () => { open(null); train(); };
$('duel').onclick = () => { open(null); duel(); };
$('sound').onclick = () => { opts.sound = !opts.sound; showSound(); Sound.start(); Sound.play('chime'); save(); };
const showSound = () => { $('sound').textContent = opts.sound ? 'Sound is on' : 'Sound is off'; };
document.querySelectorAll('[data-size]').forEach(b => { b.onclick = () => { opts.size = +b.dataset.size; fillMenu(); save(); }; });
document.addEventListener('pointerup', () => Sound.start());

function fillMenu() {
  document.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.size === opts.size));
  const [few, many] = RANGE[opts.size], key = 'balls' + opts.size;
  $('counts').replaceChildren(...Array.from({ length: many - few + 1 }, (_, i) => {
    const b = document.createElement('button'), n = few + i; b.textContent = n; b.setAttribute('aria-label', `${n} balls`); b.setAttribute('aria-pressed', n === opts[key]);
    b.onclick = () => { opts[key] = n; [...$('counts').children].forEach(o => o.setAttribute('aria-pressed', o === b)); save(); }; return b;
  }));
  const shots = game.shots.filter(s => s !== pending).reverse(); $('noShots').hidden = shots.length > 0;
  $('log').replaceChildren(...shots.map(s => {
    const li = document.createElement('li'), c = Object.assign(document.createElement('canvas'), { width: 96, height: 96 }), g = c.getContext('2d'), name = document.createElement('b'), info = document.createElement('span'), pts = document.createElement('i');
    g.translate(48, 48); g.scale(84, 84); drawMarker(g, s, 3, 1.15, laser());
    name.textContent = NAMES[s.kind]; name.style.color = rgb(toneOf(s)); info.textContent = s.kind === 'ricochet' ? `${s.entry} to ${s.exit}, ${PAIR_NAMES[s.pair % PAIR_NAMES.length]}` : `From ${s.entry}`; pts.textContent = game.phase === 'train' ? '' : `+${cost(s)}`;
    li.append(c, name, info, pts); return li;
  }));
}
function applyLaser() { Object.assign(Scene.opts, { skin: opts.skin, width: opts.width, brightness: opts.brightness, speed: opts.speed, contact: opts.contact / 100 }); }
function buildLaser() {
  $('skins').replaceChildren(...SKINS.map((s, i) => {
    const b = document.createElement('button'), c = Object.assign(document.createElement('canvas'), { width: 280, height: 64 }); drawSwatch(c, s); b.append(c, s.name); b.setAttribute('aria-pressed', i === opts.skin);
    b.onclick = () => { opts.skin = i; applyLaser(); [...$('skins').children].forEach((o, n) => o.setAttribute('aria-pressed', n === i)); save(); }; return b;
  }));
  for (const k of ['width', 'brightness', 'speed', 'contact']) {
    const el = $(k); el.value = opts[k];
    el.oninput = () => { opts[k] = +el.value; applyLaser(); if (k === 'contact') { $('contactValue').textContent = opts.contact; if (game.phase !== 'pass') Scene.previewContact(opts.contact / 100); } }; el.onchange = save;
  }
  $('contactValue').textContent = opts.contact;
}
function buildRules() {
  const samples = { blast: 1.15, lock: 1.15, ricochet: 0 };
  document.querySelectorAll('[data-kind]').forEach(c => { const g = c.getContext('2d'); g.translate(60, 60); g.scale(108, 108); drawMarker(g, { kind: c.dataset.kind, pair: 0 }, 3, samples[c.dataset.kind], 0xFF2030); });
}

// ---- Going ----
function layOut() { const r = $('stage').getBoundingClientRect(), c = $('callout'); Scene.resize({ x: r.left + 1, y: r.top + 2, w: r.width - 2, h: r.height - 4 }); const d = Math.min(devicePixelRatio || 1, 3); c.width = 470 * d; c.height = 84 * d; }
function loop(ms) { if (!document.hidden) { Scene.frame(ms / 1000); if (Callout.shot) Callout.draw($('callout'), performance.now() / 1000); } requestAnimationFrame(loop); }
let begun = false;
async function begin(kept) {
  if (begun) return; begun = true;
  let d = kept && kept.opts ? kept : null; if (!d) try { d = JSON.parse(localStorage.getItem(KEY)); } catch { }
  try { unpack(d); } catch { game = null; }
  await Promise.race([Promise.all([`600 20px ${UI_FONT}`, `700 20px ${UI_FONT}`, `20px ${BLOCK_FONT}`].map(f => document.fonts.load(f, 'BLAST 0123'))).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
  if (!Scene.init($('gl'), fx)) { $('loading').textContent = 'This browser cannot draw the board. Update iOS and open the game in Safari.'; return; }
  Scene.onStrike = () => Sound.play('chime'); buildLaser(); buildRules(); showSound(); applyLaser(); layOut();
  if (game) restore(); else solo();
  if (!opts.seen) open('rules');
  new ResizeObserver(layOut).observe($('stage')); addEventListener('resize', layOut); addEventListener('orientationchange', () => setTimeout(layOut, 250));
  $('loading').hidden = true; requestAnimationFrame(loop);
}
window.HOM = { get game() { return game; }, opts, Sound, Scene, tapPort, tapCell, reveal, solo, train, moveBall, layOut };   // for checks from the console
window.claude?.hot?.snapshot?.(pack);
if (window.claude?.hot?.ready) window.claude.hot.ready(begin); else begin(window.claude?.hot?.data);
}
