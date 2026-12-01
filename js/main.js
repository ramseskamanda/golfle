// The game: state, input, the camera and a frame loop that only runs while
// something moves (and ticks at 10 fps for the idle life otherwise).

import { holeOf, realHoleAt, dayNumber, launched, SURF_NAME, OB, ROUGH, FAIRWAY, FRINGE, GREEN, SAND, WATER, TEE, CUT } from './course.js';
import { CLUBS, PUTTER, LIE, SHAPES, pickClub, MAX_POWER, calibrate, launch, strike, step, rollOf, dropPoint, FLY, ROLL, REST, HOLED, SPLASH, E_LAND, E_TREE, E_LIP, DT } from './physics.js';
import { camera, same, addressCamera, F, CX, CY } from './camera.js';
import { createWorld, W, H } from './world.js';
import { setSize } from './screen.js';
import { pose, drawGolfer, drawShadow, stance } from './golfer.js';
import { createHud, yards } from './hud.js';
import { clamp, bayer } from './math.js';
import * as sfx from './audio.js';
import * as ui from './ui.js';
import { startAnalytics, track } from './analytics.js';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d', { alpha: false });
let img, buf, bg, types, prev; // sized to the window by fit()

calibrate();
// today's hole, or a past one with ?n=12
const today = dayNumber(), asked = parseInt(new URLSearchParams(location.search).get('n'), 10);
const debugReal = location.search.includes('debug') ? parseInt(new URLSearchParams(location.search).get('real'), 10) : NaN;
const dayN = asked >= 1 && (asked <= today || location.search.includes('debug')) ? asked : today;
const hole = (debugReal >= 0 && (await realHoleAt(dayN, debugReal))) || (await holeOf(dayN));
// only today's round is kept and shared (not in the preview before launch, nor in debug)
const official = hole.number === today && launched() && !location.search.includes('debug');
const world = createWorld(hole);
const hud = createHud(hole);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const g = {
  state: 'aim', ball: { x: 0, z: 0 }, lie: TEE, strokes: 0, heading: 0, club: 0, putt: false,
  s: 0, power: 0, shape: 0, shapeNow: 0, guide: 0, look: 0, breath: 0, timer: 0, from: 0, follow: 0, acc: 0,
  flight: null, shot: null, trail: [], msg: null, next: null, hint: true,
  lieName: '', clubName: '', toPin: 0, stand: null, shots: [], card: [], practice: !official, preview: !launched(), result: null, toast: null, touch: matchMedia('(pointer: coarse)').matches,
};
let chase = null, lastCam = null, dissolve = -1;

// ---- holes, lies and clubs ----------------------------------------------------

function address(x, z, lie) {
  g.ball = { x, z };
  g.lie = lie;
  g.toPin = Math.hypot(hole.pin.x - x, hole.pin.z - z);
  g.club = pickClub(g.toPin, lie);
  // aim down the line of the hole as far as this club reaches, or at the pin
  const c = CLUBS[g.club], t = c.putt ? hole.pin : hole.aimPoint(x, z, c.carry * LIE[lie] + 15);
  g.heading = Math.atan2(t.x - x, t.z - z);
  g.state = 'aim';
  g.s = 0; g.power = 0; g.shape = 0; g.flight = null; g.trail.length = 0; g.msg = null;
  refresh();
}

function refresh() {
  const c = CLUBS[g.club];
  g.clubName = c.name;
  g.putt = !!c.putt;
  g.lieName = SURF_NAME[g.lie];
  g.clubYards = c.putt ? 0 : yards(c.carry);
  // a held key (A, D, W, S) wins over the shape picked on screen
  const held = keys.a ? 1 : keys.d ? 2 : keys.w ? 3 : keys.s ? 4 : -1;
  g.shapeNow = c.putt ? 0 : held >= 0 ? held : g.shape;
  g.shapeName = SHAPES[g.shapeNow].name;
  if (g.putt) g.guide = g.state === 'back' ? rollOf(Math.max(0.02, g.power)) : g.toPin;
  else g.guide = c.carry * LIE[g.lie];
  g.launch = c.putt ? null : strike(g.club, g.heading, g.state === 'back' ? Math.max(g.power, 0.3) : 1, g.shapeNow, g.lie);
  // the golfer stands so the ball sits where this club's set-up puts it
  const { f, r } = stance(c), fx = Math.sin(g.heading), fz = Math.cos(g.heading);
  g.stand = { x: g.ball.x - fx * f - fz * r, z: g.ball.z - fz * f + fx * r, heading: g.heading };
}

function cycleClub(d) {
  g.club = (g.club + d + CLUBS.length) % CLUBS.length;
  refresh();
}

function cycleShape(d) {
  g.shape = (g.shape + d + SHAPES.length) % SHAPES.length;
  refresh();
}

function restart() {
  g.strokes = 0;
  g.shots = []; g.card = [];
  if (g.result) g.practice = true;
  prev.set(buf);
  dissolve = 0;
  address(hole.tee.x, hole.tee.z, TEE);
}

// ---- the swing --------------------------------------------------------------

function startBack() {
  g.state = 'back';
  g.power = 0; g.keyT = 0;
  g.hint = false;
  refresh();
}

function release() {
  if (g.power < 0.03) { g.state = 'aim'; refresh(); return; }
  g.state = 'down';
  g.timer = 0;
  g.from = g.s;
  if (!g.putt) sfx.whoosh(g.power);
}

function impact() {
  // inputs are quantised, so a shot can be written down and replayed exactly
  const q = (v, k) => Math.round(v * k) / k;
  g.shot = { club: g.club, heading: q(g.heading, 1e4), power: q(g.power, 1e3), shape: g.shapeNow, x: g.ball.x, z: g.ball.z, lie: g.lie };
  g.flight = launch(g.ball.x, g.ball.z, g.club, g.shot.heading, g.shot.power, g.shot.shape, g.lie);
  g.strokes++;
  g.shots.push([g.shot.club, g.shot.heading, g.shot.power, g.shot.shape]);
  if (!g.practice && g.shots.length === 1) track('round-start');
  g.state = 'flight';
  g.timer = 0; g.follow = 0; g.acc = 0; g.trail.length = 0;
  const a = addressCam();
  chase = { x: a.x, y: a.y, z: a.z, heading: a.heading, pitch: a.pitch };
  sfx.strike(g.putt);
}

function scoreName(n, par) {
  if (n === 1) return 'HOLE IN ONE';
  const d = n - par;
  return ['ALBATROSS', 'EAGLE', 'BIRDIE', 'PAR', 'BOGEY', 'DOUBLE BOGEY', 'TRIPLE BOGEY'][d + 3] || `+${d}`;
}

// Where a finished shot leaves you, as a pure function of the ball and the
// shot: shared by live play and by the replay of a saved round.
const SQUARE = { [FAIRWAY]: 'fairway', [TEE]: 'fairway', [CUT]: 'fairway', [ROUGH]: 'rough', [SAND]: 'sand', [GREEN]: 'green', [FRINGE]: 'green' };
function resolve(b, shot) {
  if (b.phase === HOLED) return { holed: true, add: 0, mark: 'cup' };
  if (b.phase === SPLASH) {
    const d = dropPoint(b, hole, shot.x, shot.z);
    return { x: d.x, z: d.z, lie: hole.surf(d.x, d.z), add: 1, mark: 'water' };
  }
  const s = hole.surf(b.x, b.z);
  if (s === OB) return { x: shot.x, z: shot.z, lie: shot.lie, add: 1, mark: 'out' };
  return { x: b.x, z: b.z, lie: s, add: 0, mark: SQUARE[s] || 'rough' };
}

function finish(b) {
  g.state = 'result';
  g.timer = 0;
  const r = resolve(b, g.shot);
  g.strokes += r.add;
  g.card.push(r.mark);
  if (r.holed) {
    sfx.cup();
    if (!g.practice) {
      g.result = { strokes: g.strokes, card: g.card.slice() };
      track('holed', scoreName(g.strokes, hole.par));
      setTimeout(openStats, 1600);
    }
    g.holedName = scoreName(g.strokes, hole.par);
    g.msg = null;
    g.next = 'holed';
    g.todayName = g.result ? scoreName(g.result.strokes, hole.par) : null;
  } else if (r.mark === 'water') {
    sfx.splash();
    g.msg = ['SPLASH', 'ONE SHOT PENALTY · DROP'];
    g.next = r;
  } else if (r.mark === 'out') {
    g.msg = ['OUT OF BOUNDS', 'ONE SHOT PENALTY · REPLAY'];
    g.next = r;
  } else {
    const left = Math.hypot(hole.pin.x - b.x, hole.pin.z - b.z), carried = Math.hypot(b.x - g.shot.x, b.z - g.shot.z);
    g.msg = [null, r.lie === GREEN ? `ON THE GREEN · ${Math.max(1, Math.round(left * 3.281))} FT` : `${yards(carried)} Y · ${SURF_NAME[r.lie]} · ${yards(left)} Y TO GO`];
    g.next = r;
  }
  save();
}

// ---- today's round: kept in the browser, replayed on reload -------------------

const KEY = `golfle:${hole.number}`;
function save() {
  if (g.practice) return;
  try { localStorage.setItem(KEY, JSON.stringify({ shots: g.shots, result: g.result })); } catch {}
}

// Replays the saved shots without drawing anything: the physics is
// deterministic, so the ball ends up exactly where it did.
function restore() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!saved) return false;
  if (saved.result) { g.result = saved.result; g.practice = true; return false; }
  // (a finished round shows as today's score; play continues as practice)
  let x = hole.tee.x, z = hole.tee.z, lie = TEE;
  for (const [club, heading, power, shape] of saved.shots || []) {
    const b = launch(x, z, club, heading, power, shape, lie);
    for (let i = 0; i < 12000 && (b.phase === FLY || b.phase === ROLL); i++) step(b, hole);
    const r = resolve(b, { x, z, lie });
    g.strokes += 1 + r.add;
    g.card.push(r.mark);
    g.shots.push([club, heading, power, shape]);
    if (r.holed) { g.result = { strokes: g.strokes, card: g.card.slice() }; g.practice = true; g.shots = []; g.card = []; g.strokes = 0; return false; }
    x = r.x; z = r.z; lie = r.lie;
  }
  address(x, z, lie);
  return true;
}

// Sharing: the result as text, or the finished hole as a picture.
function shareText() { return ui.shareText(hole.number, g.result, hole.par); }
async function share() {
  const text = shareText();
  track('share-text');
  try {
    if (navigator.share && g.touch) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); g.toast = ['RESULT COPIED', performance.now()]; }
  } catch { /* the share sheet was dismissed */ }
  wake();
}
async function shareCard() {
  // render the holed screen without buttons, at 4× in whole pixels
  g.card4share = true; render(performance.now() / 1000, 0); g.card4share = false;
  const k = 4, c = document.createElement('canvas');
  c.width = W * k; c.height = H * k;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(cv, 0, 0, W * k, H * k);
  render(performance.now() / 1000, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], `golfle-${hole.number}.png`, { type: 'image/png' });
  track('share-card');
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: shareText() });
    else if (window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); g.toast = ['CARD COPIED', performance.now()]; }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); }
  } catch { /* dismissed */ }
  wake();
}
const openStats = () => ui.showStats({ share, shareCard });

// ---- cameras ----------------------------------------------------------------

function addressCam() {
  return addressCamera(g.ball.x, g.ball.z, g.heading, g.putt);
}

function follow(dt, b) {
  const putt = g.putt, from = Math.hypot(b.x - g.shot.x, b.z - g.shot.z);
  if (putt ? from < 2.5 : g.timer < 0.5) return;
  const toward = Math.atan2(b.x - chase.x, b.z - chase.z);
  let dh = toward - chase.heading;
  dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI;
  const k = 1 - Math.exp(-dt * (putt ? 3 : 2.1));
  chase.heading += dh * k * 0.6;
  const fx = Math.sin(chase.heading), fz = Math.cos(chase.heading), back = putt ? 4.3 : 13;
  chase.x += (b.x - fx * back - chase.x) * k;
  chase.z += (b.z - fz * back - chase.z) * k;
  // ride along at about the ball's height, and tilt up if it still climbs out of frame
  const ky = 1 - Math.exp(-dt * (putt ? 3 : 5));
  chase.y += ((putt ? 1.55 : Math.max(2.4, b.y * 0.85 + 2.2)) - chase.y) * ky;
  const el = Math.atan2(b.y - chase.y, Math.hypot(b.x - chase.x, b.z - chase.z));
  const want = putt ? 0.11 : clamp(0.1 - Math.max(0, el - 0.1), -0.4, 0.1);
  chase.pitch += (want - chase.pitch) * ky;
}

function currentCam() {
  if (chase && (g.state === 'flight' || g.state === 'result' || g.state === 'holed')) {
    return camera(chase.x, chase.y, chase.z, chase.heading, chase.pitch, F, CX, CY);
  }
  return addressCam();
}

// ---- update -----------------------------------------------------------------

const keys = { left: false, right: false, space: false, a: false, d: false, w: false, s: false };
const pointer = { id: null, x0: 0, y0: 0, mode: '', h0: 0, r: null };

function update(dt, t) {
  g.breath = reduced ? 0 : Math.sin(t * 1.8) * 0.007;
  const cyc = t % 7;
  g.look = !reduced && g.state === 'aim' && cyc > 2.4 && cyc < 3.8 ? Math.sin(((cyc - 2.4) / 1.4) * Math.PI) : 0;

  switch (g.state) {
    case 'aim': {
      const turn = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (turn) { g.heading += turn * dt * (g.putt ? 0.14 : 0.4); refresh(); }
      // a little waggle now and then
      g.s = !reduced && !g.putt && cyc > 5.2 && cyc < 6.2 ? Math.sin((cyc - 5.2) * Math.PI * 2) * 0.05 : 0;
      break;
    }
    case 'back': {
      // holding space: up to full in 1.1 s, then slowly into the overswing
      if (keys.space) { g.keyT += dt; g.power = g.keyT < 1.1 ? g.keyT / 1.1 : Math.min(MAX_POWER, 1 + (g.keyT - 1.1) * 0.12); refresh(); }
      g.s += (Math.min(1, g.power) - g.s) * (1 - Math.exp(-dt * 16));
      break;
    }
    case 'down': {
      g.timer += dt;
      const k = Math.min(1, g.timer / (g.putt ? 0.3 : 0.2));
      g.s = g.from * (1 - k * k);
      if (k >= 1) impact();
      break;
    }
    case 'flight': {
      g.timer += dt;
      g.follow = Math.min(1, g.follow + dt / 0.55);
      const e = 1 - (1 - g.follow) * (1 - g.follow);
      g.s = g.putt ? -e * (0.3 + 0.6 * g.shot.power) : -e;
      const b = g.flight;
      g.acc += dt;
      let n = 0;
      while (g.acc >= DT && (b.phase === FLY || b.phase === ROLL)) {
        g.acc -= DT;
        const ev = step(b, hole);
        if (ev === E_LAND) sfx.land(hole.surf(b.x, b.z) === SAND ? 'sand' : 'grass');
        else if (ev === E_TREE) sfx.knock();
        else if (ev === E_LIP) sfx.lip();
        if (b.phase === FLY && ++n % 2 === 0) { g.trail.push({ x: b.x, y: b.y, z: b.z }); if (g.trail.length > 48) g.trail.shift(); }
      }
      follow(dt, b);
      if (b.phase !== FLY && b.phase !== ROLL) finish(b);
      break;
    }
    case 'result': {
      g.timer += dt;
      if (g.next === 'holed') { if (g.timer > 0.5) g.state = 'holed'; break; }
      if (g.timer > 1.8) {
        prev.set(buf);
        dissolve = 0;
        address(g.next.x, g.next.z, g.next.lie);
      }
      break;
    }
  }
  if (dissolve >= 0) { dissolve += dt / (reduced ? 0.01 : 0.45); if (dissolve >= 1) dissolve = -1; }
}

// ---- render -----------------------------------------------------------------

let render = function (t, dt) {
  if (!img || !g.stand) return; // nothing to draw until the window has a size and the hole is set up
  const cam = currentCam();
  if (!same(cam, lastCam)) { world.backdrop(cam, bg, types); lastCam = cam; }
  buf.set(bg);
  world.overlays(buf, types, cam, t, dt, reduced);
  if (g.state === 'aim' || g.state === 'back') {
    if (g.putt) world.aim(buf, cam, g.ball.x, g.ball.z, g.heading, g.guide);
    else world.launch(buf, cam, g.ball.x, g.ball.z, g.launch);
  }

  const c = CLUBS[g.state === 'aim' || g.state === 'back' || g.state === 'down' || !g.shot ? g.club : g.shot.club];
  const st = g.stand;
  const body = pose({ x: st.x, z: st.z, heading: st.heading, s: g.s, club: c, look: g.look, breath: g.breath });
  drawShadow(buf, cam, body);

  const depth = (x, z) => (x - cam.x) * cam.kx + (z - cam.z) * cam.kz;
  const ball = g.flight && g.state !== 'aim' ? g.flight : { x: g.ball.x, y: 0, z: g.ball.z, phase: REST };
  // at address the ball sits just ahead of the club head: always draw it on top
  const resting = g.state === 'aim' || g.state === 'back' || g.state === 'down';
  const [sx, sy] = world.sun();
  let dx = sx - CX + 40, dy = -(sy - CY);
  if (sx < -500) { dx = 0.3; dy = 1; }
  const l = Math.hypot(dx, dy) || 1;
  const extras = [[depth(st.x, st.z), () => drawGolfer(buf, cam, body, [dx / l, dy / l])]];
  if (ball.phase !== HOLED) extras.push([(resting ? Math.min(depth(ball.x, ball.z), depth(st.x, st.z)) : depth(ball.x, ball.z)) - 0.05, () => world.ball(buf, cam, ball, g.state === 'flight' ? g.trail : [])]);
  world.scenery(buf, cam, t, reduced, extras);

  g.toPin = Math.hypot(hole.pin.x - g.ball.x, hole.pin.z - g.ball.z);
  hud.draw(buf, g, t);

  if (dissolve >= 0) {
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (bayer(x, y) > dissolve) buf[i] = prev[i];
  }
  ctx.putImageData(img, 0, 0);
}

// ---- the loop: full speed while busy, 10 fps idle life, nothing when hidden --

let raf = 0, idle = 0, last = 0;
const busy = () => (g.state !== 'aim' && g.state !== 'holed') || dissolve >= 0 || keys.left || keys.right || pointer.id !== null;

function frame(now) {
  raf = 0;
  const t = now / 1000, dt = last ? Math.min(0.12, t - last) : 1 / 60;
  last = t;
  update(dt, t);
  render(t, dt);
  if (busy()) raf = requestAnimationFrame(frame);
  else if (!reduced) idle = setTimeout(() => { idle = 0; wake(); }, 100);
}
function wake() {
  if (idle) { clearTimeout(idle); idle = 0; }
  if (!raf) raf = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = 0; wake(); } });

// ---- input --------------------------------------------------------------------

function canvasPoint(e) {
  const r = cv.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H, r };
}

cv.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  g.touch = e.pointerType === 'touch';
  const p = canvasPoint(e);
  const ic = hud.icon(p.x, p.y);
  if (ic) { ({ help: ui.showHelp, stats: openStats, menu: () => ui.showMenu({ onSound: () => sfx.setMuted(!ui.settings.sound) }) })[ic](); return; }
  if (g.state === 'holed') {
    const b = hud.button(p.x, p.y);
    if (b === 'share') openStats(); else if (b === 'again') { restart(); wake(); }
    return;
  }
  if (g.state === 'result') { g.timer = 99; wake(); return; }
  if (g.state !== 'aim' || dissolve >= 0) return;
  const zone = hud.zone(p.x, p.y, g);
  if (zone) { (zone === 'club' ? cycleClub : cycleShape)(p.x < 24 ? -1 : 1); wake(); return; }
  Object.assign(pointer, { id: e.pointerId, x0: e.clientX, y0: e.clientY, mode: '', h0: g.heading, r: p.r });
  cv.setPointerCapture(e.pointerId);
  wake();
});

cv.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer.id) return;
  const dx = e.clientX - pointer.x0, dy = e.clientY - pointer.y0, r = pointer.r;
  if (!pointer.mode) {
    if (Math.hypot(dx, dy) < 6) return;
    pointer.mode = dy > Math.abs(dx) * 0.9 ? 'swing' : 'aim';
    if (pointer.mode === 'swing') { startBack(); cv.classList.add('swing'); }
  }
  if (pointer.mode === 'aim') {
    g.heading = pointer.h0 + (dx / r.width) * (g.putt ? 0.35 : 0.9);
    refresh();
  } else if (g.state === 'back') {
    // a full pull is 42% of the screen's height; pulling further overswings
    g.power = clamp(dy / (r.height * 0.42), 0, g.putt ? 1 : MAX_POWER);
    refresh();
  }
  wake();
});

function pointerEnd(e, cancel) {
  if (e.pointerId !== pointer.id) return;
  pointer.id = null;
  cv.classList.remove('swing');
  if (pointer.mode === 'swing' && g.state === 'back') {
    if (cancel) { g.state = 'aim'; refresh(); } else release();
  }
  wake();
}
cv.addEventListener('pointerup', (e) => pointerEnd(e, false));
cv.addEventListener('pointercancel', (e) => pointerEnd(e, true));

addEventListener('keydown', (e) => {
  if (ui.isOpen()) return;
  sfx.unlock();
  switch (e.code) {
    case 'ArrowLeft': keys.left = true; break;
    case 'ArrowRight': keys.right = true; break;
    case 'ArrowUp': if (g.state === 'aim') cycleClub(-1); break;
    case 'ArrowDown': if (g.state === 'aim') cycleClub(1); break;
    case 'Space':
    case 'Enter':
      if (e.repeat) break;
      if (g.state === 'holed') restart();
      else if (g.state === 'result') g.timer = 99;
      else if (g.state === 'aim' && dissolve < 0) { keys.space = true; startBack(); }
      break;
    case 'Escape': if (g.state === 'back') { keys.space = false; g.state = 'aim'; refresh(); } break;
    case 'KeyA': case 'KeyD': case 'KeyW': case 'KeyS': keys[e.code[3].toLowerCase()] = true; refresh(); break;
    case 'KeyC': if (g.result) openStats(); break;
    case 'KeyM': ui.settings.sound = !ui.settings.sound; ui.saveSettings(); sfx.setMuted(!ui.settings.sound); break;
    case 'KeyR': restart(); break;
    default: return;
  }
  e.preventDefault();
  wake();
});
addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft') keys.left = false;
  else if (e.code === 'ArrowRight') keys.right = false;
  else if ((e.code === 'Space' || e.code === 'Enter') && keys.space) { keys.space = false; if (g.state === 'back') release(); }
  else if (['KeyA', 'KeyD', 'KeyW', 'KeyS'].includes(e.code)) { keys[e.code[3].toLowerCase()] = false; if (g.state === 'aim' || g.state === 'back') refresh(); }
  wake();
});

// ---- size: fill the window, whole device pixels per game pixel -----------------

const stage = document.getElementById('stage');
function fit() {
  const dpr = devicePixelRatio || 1;
  let vw = stage.clientWidth * dpr, vh = stage.clientHeight * dpr;
  // before the page has a layout (a background tab, a pane opening) sizes can be 0
  if (!vw || !vh) { vw = innerWidth * dpr; vh = innerHeight * dpr; }
  if (!vw || !vh) { requestAnimationFrame(fit); return; }
  const portrait = vh > vw * 1.05, [bw, bh] = portrait ? [180, 320] : [320, 180];
  const k = Math.max(1, Math.floor(Math.min(vw / bw, vh / bh)));
  const w = Math.max(bw, Math.min(portrait ? 270 : 480, Math.floor(vw / k))), h = Math.max(bh, Math.min(portrait ? 480 : 270, Math.floor(vh / k)));
  if (w !== W || h !== H || !img) {
    setSize(w, h);
    cv.width = w; cv.height = h;
    img = ctx.createImageData(w, h);
    buf = new Uint32Array(img.data.buffer);
    bg = new Uint32Array(w * h); types = new Uint8Array(w * h); prev = new Uint32Array(w * h);
    lastCam = null; dissolve = -1;
  }
  cv.style.width = `${(w * k) / dpr}px`;
  cv.style.height = `${(h * k) / dpr}px`;
  if (g.stand) wake();
}
new ResizeObserver(fit).observe(stage);
fit();

sfx.setMuted(!ui.settings.sound);
startAnalytics();
if (!restore()) address(hole.tee.x, hole.tee.z, TEE);
wake();
if (!location.search.includes('debug')) ui.firstVisit();

// ?debug: a handle for local testing (jump to a lie, time the frames)
if (location.search.includes('debug')) {
  const times = [];
  const draw = render;
  render = (t, dt) => { const a = performance.now(); draw(t, dt); times.push(performance.now() - a); if (times.length > 600) times.shift(); };
  let clock = 1000;
  window.__hole = {
    g, hole, times,
    address: (x, z) => { address(x, z, hole.surf(x, z)); lastCam = null; wake(); },
    // step the game synchronously (the preview pane may be throttled in the background)
    run: (sec, fps = 60) => { for (let i = 0; i < sec * fps; i++) { clock += 1 / fps; update(1 / fps, clock); } draw(clock, 1 / fps); return g.state; },
    swing: (power, shape = 0) => { g.shape = shape; startBack(); g.power = power; g.s = Math.min(1, power); refresh(); release(); },
    pose: (s, state = 'back') => { g.state = state; g.s = s; g.power = Math.max(0, s); refresh(); draw(clock, 0); },
    refresh: () => { refresh(); draw(clock, 0); },
    shareText, shareCard, openStats,
    bench: (n = 50) => { const a = performance.now(); for (let i = 0; i < n; i++) { lastCam = null; draw(clock, 0); } return (performance.now() - a) / n; },
  };
}
