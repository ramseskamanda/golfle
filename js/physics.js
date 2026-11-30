// Ball flight and roll. A fixed 1/120 s step and deterministic maths only, so
// the same inputs (club, heading, power, curve) give the same shot anywhere.

import { dsin, dcos, PI } from './math.js';
import { OB, ROUGH, FAIRWAY, FRINGE, GREEN, SAND, WATER, TEE, CUT } from './course.js';

export const DT = 1 / 120;
const G = 9.81;
const DRAG = 0.004, LIFT = 0.0023, SPIN_KEEP = 0.9984, SIDE = 0.0005;

//                OB    ROUGH FAIRW FRINGE GREEN SAND  WATER TEE   CUT
const BOUNCE = [0.22, 0.16, 0.3, 0.24, 0.2, 0.03, 0, 0.3, 0.24];
const KEEP = [0.5, 0.42, 0.62, 0.55, 0.5, 0.12, 0, 0.62, 0.54];
const MU = [0.45, 0.42, 0.26, 0.13, 0.065, 1.4, 0, 0.26, 0.3];
export const LIE = [0.8, 0.84, 1, 0.96, 0.96, 0.62, 0, 1, 0.93];
export const CUP = 0.06;

// carry in metres at full power; launch in degrees; spin brakes the first bounce
export const CLUBS = [
  { name: 'DRIVER', carry: 210, launch: 11, lift: 1.25, len: 1.12, spin: 0.1, head: 0.055 },
  { name: '3 WOOD', carry: 192, launch: 12, lift: 1.4, len: 1.07, spin: 0.2, head: 0.048 },
  { name: '5 IRON', carry: 160, launch: 14, lift: 1.75, len: 0.98, spin: 0.45, head: 0.034 },
  { name: '7 IRON', carry: 141, launch: 17, lift: 1.95, len: 0.95, spin: 0.6, head: 0.034 },
  { name: '9 IRON', carry: 119, launch: 22, lift: 2.1, len: 0.92, spin: 0.72, head: 0.034 },
  { name: 'P WEDGE', carry: 100, launch: 26, lift: 2.2, len: 0.9, spin: 0.8, head: 0.034 },
  { name: 'S WEDGE', carry: 73, launch: 31, lift: 2.3, len: 0.89, spin: 0.86, head: 0.036 },
  { name: 'PUTTER', carry: 0, launch: 0, len: 0.86, spin: 0, head: 0.03, putt: true, max: 6.6 },
];
export const PUTTER = 7;

// The club a caddie would hand you for this distance and lie.
export function pickClub(d, lie) {
  if (lie === GREEN || (lie === FRINGE && d < 20)) return PUTTER;
  for (let i = 6; i >= (lie === TEE ? 0 : 1); i--) if (CLUBS[i].carry * LIE[lie] + (i < 2 ? 20 : 6) >= d) return i;
  return lie === TEE ? 0 : 1;
}

export const FLY = 1, ROLL = 2, REST = 3, HOLED = 4, SPLASH = 5;
export const E_LAND = 1, E_BOUNCE = 2, E_TREE = 3, E_CUP = 4, E_WATER = 5, E_REST = 6, E_LIP = 7;

function air(b, wx, wz) {
  const rx = b.vx - wx, ry = b.vy, rz = b.vz - wz;
  const sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const h = Math.sqrt(rx * rx + rz * rz) || 1e-9;
  let ax = -DRAG * sp * rx, ay = -G - DRAG * sp * ry, az = -DRAG * sp * rz;
  const l = b.lift * sp; // lift: perpendicular to the airflow, upwards
  ax -= (l * ry * rx) / h;
  ay += l * h;
  az -= (l * ry * rz) / h;
  const sd = b.lift0 ? ((b.side * sp * sp) / h) * (b.lift / b.lift0) : 0; // side spin: to the right if > 0
  ax += sd * rz;
  az -= sd * rx;
  b.lift *= SPIN_KEEP;
  b.vx += ax * DT; b.vy += ay * DT; b.vz += az * DT;
  b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT;
}

// Full-power launch speed for each club, so that a calm, flat carry matches its number.
export function calibrate() {
  for (const c of CLUBS) {
    if (c.putt) continue;
    let lo = 10, hi = 120;
    for (let i = 0; i < 40; i++) {
      const v = (lo + hi) / 2;
      if (carryOf(v, c) < c.carry) lo = v;
      else hi = v;
    }
    c.v0 = (lo + hi) / 2;
  }
}
function carryOf(v, c) {
  const la = (c.launch * PI) / 180;
  const b = { x: 0, y: 0.02, z: 0, vx: 0, vy: v * dsin(la), vz: v * dcos(la), lift: LIFT * c.lift, lift0: 0, side: 0 };
  for (let i = 0; i < 2400 && b.y > 0; i++) air(b, 0, 0);
  return b.z;
}

// Roll on a flat green at this power, for the putting guide.
export function rollOf(power) {
  const v = CLUBS[PUTTER].max * power;
  return (v * v) / (2 * MU[GREEN] * G);
}

// Shot shapes, picked on purpose before the swing. start: the line the ball
// starts on (radians, + is right); side: the curve (+ bends right); launch:
// degrees added; lift and speed: multipliers; brake: how much the spin stops
// it on landing (a draw runs out, a high fade sits down).
export const SHAPES = [
  { name: 'STOCK', start: 0, side: 0, launch: 0, lift: 1, speed: 1, brake: 1 },
  { name: 'DRAW', start: 0.03, side: -1.4, launch: -1, lift: 0.95, speed: 1.025, brake: 0.65 },
  { name: 'FADE', start: -0.03, side: 1.4, launch: 1.5, lift: 1.04, speed: 0.965, brake: 1.3 },
  { name: 'HIGH', start: 0, side: 0, launch: 6, lift: 1.06, speed: 0.915, brake: 1.45 },
  // a stinger: leaves low with plenty of spin, climbs late, runs out on landing
  { name: 'STINGER', start: 0, side: 0, launch: -11, lift: 2.2, speed: 0.88, brake: 0.45 },
];
export const MAX_POWER = 1.12, SHANK_AT = 1.08;

// Everything a swing decides before the ball moves: direction, speed, spin.
// Past 100% the swing gets longer but opens up; past SHANK_AT it's a shank.
export function strike(club, heading, power, shape, lie) {
  const c = CLUBS[club], sh = SHAPES[c.putt ? 0 : shape];
  let start = sh.start, side = sh.side, launchDeg = c.launch + sh.launch, speed = sh.speed * Math.sqrt(power * LIE[lie]);
  let brake = sh.brake, lift = sh.lift;
  if (!c.putt && power > 1) {
    const o = Math.min(1, (power - 1) / (SHANK_AT - 1));
    side += 0.7 * o; start += 0.03 * o;
    if (power > SHANK_AT) {
      const k = Math.min(1, (power - SHANK_AT) / (MAX_POWER - SHANK_AT));
      start = 0.55 + 0.2 * k; side = 0.3; launchDeg = c.launch * 0.4; speed *= 0.5; lift *= 0.5; brake = 0.6;
    }
  }
  const h = heading + start, la = (launchDeg * PI) / 180;
  return { dx: dsin(h) * dcos(la), dy: dsin(la), dz: dcos(h) * dcos(la), speed, side, lift, brake };
}

export function launch(x, z, club, heading, power, shape, lie) {
  const c = CLUBS[club];
  const b = { x, y: 0.02, z, vx: 0, vy: 0, vz: 0, lift: 0, lift0: 0, side: 0, phase: FLY, t: 0, bounces: 0, spin: c.spin, hit: -1, lipped: false, carry: 0 };
  if (c.putt) {
    const v = c.max * power;
    b.vx = dsin(heading) * v; b.vz = dcos(heading) * v; b.y = 0; b.phase = ROLL;
  } else {
    const k = strike(club, heading, power, shape, lie), v = c.v0 * k.speed;
    b.vx = k.dx * v; b.vy = k.dy * v; b.vz = k.dz * v;
    b.lift = b.lift0 = LIFT * c.lift * k.lift;
    b.side = k.side * SIDE;
    b.spin = Math.min(0.95, c.spin * k.brake);
  }
  b.sx = x; b.sz = z;
  return b;
}

export function step(b, hole) {
  b.t += DT;
  if (b.phase === FLY) {
    air(b, hole.wind.x, hole.wind.z);
    const e = trees(b, hole);
    return b.y > 0 ? e : land(b, hole);
  }
  if (b.phase === ROLL) return roll(b, hole);
  return 0;
}

function trees(b, hole) {
  const P = hole.palms;
  for (let i = 0; i < P.length; i++) {
    if (i === b.hit) continue;
    const p = P[i];
    if (b.y > p.h + 2.2) continue;
    const dy = b.y - (p.h - 0.4);
    if (dy > -1.8) {
      // the crown, a flattened ball of fronds
      const dx = b.x - (p.x + p.lx * p.h), dz = b.z - (p.z + p.lz * p.h);
      if (dx * dx + dz * dz + dy * dy * 2.2 < 6.8) {
        b.vx *= 0.22; b.vz *= 0.22;
        b.vy = b.vy > 0 ? -b.vy * 0.2 : b.vy * 0.4;
        b.lift = 0; b.side = 0; b.hit = i;
        return E_TREE;
      }
    } else {
      // the trunk, which curves: offset grows with the square of height
      const k = b.y / p.h, kk = k * k * p.h;
      const ex = b.x - (p.x + p.lx * kk), ez = b.z - (p.z + p.lz * kk), d2 = ex * ex + ez * ez;
      if (d2 < 0.09) {
        const d = Math.sqrt(d2) || 1e-6, nx = ex / d, nz = ez / d, vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          b.vx = (b.vx - 2 * vn * nx) * 0.45;
          b.vz = (b.vz - 2 * vn * nz) * 0.45;
          b.lift = 0; b.side = 0; b.hit = i;
          return E_TREE;
        }
      }
    }
  }
  // broad trees: a squat crown that swallows the ball's pace, on a short trunk
  const T = hole.trees || [];
  for (let i = 0; i < T.length; i++) {
    if (P.length + i === b.hit) continue;
    const t = T[i], ch = t.h - t.r * 0.6;
    if (b.y > t.h + 1) continue;
    const dx = b.x - t.x, dz = b.z - t.z, hr = t.r * 0.85, vr = t.r * 0.62, dy = b.y - ch;
    if ((dx * dx + dz * dz) / (hr * hr) + (dy * dy) / (vr * vr) < 1) {
      b.vx *= 0.2; b.vz *= 0.2;
      b.vy = b.vy > 0 ? -b.vy * 0.2 : b.vy * 0.4;
      b.lift = 0; b.side = 0; b.hit = P.length + i;
      return E_TREE;
    }
    if (b.y < ch - vr && dx * dx + dz * dz < 0.12) {
      const d = Math.sqrt(dx * dx + dz * dz) || 1e-6, nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz;
      if (vn < 0) {
        b.vx = (b.vx - 2 * vn * nx) * 0.45;
        b.vz = (b.vz - 2 * vn * nz) * 0.45;
        b.lift = 0; b.side = 0; b.hit = P.length + i;
        return E_TREE;
      }
    }
  }
  return 0;
}

function land(b, hole) {
  const s = hole.surf(b.x, b.z);
  b.y = 0;
  if (s === WATER) { b.phase = SPLASH; return E_WATER; }
  const first = b.bounces === 0;
  b.bounces++;
  if (first) b.carry = Math.sqrt((b.x - b.sx) * (b.x - b.sx) + (b.z - b.sz) * (b.z - b.sz));
  const dx = b.x - hole.pin.x, dz = b.z - hole.pin.z;
  if (dx * dx + dz * dz < CUP * CUP * 2) { b.phase = HOLED; b.x = hole.pin.x; b.z = hole.pin.z; return E_CUP; }
  let keep = KEEP[s];
  if (first) keep *= 1 - b.spin * (s === GREEN || s === FRINGE ? 1 : 0.55);
  b.vx *= keep; b.vz *= keep;
  b.vy = -b.vy * BOUNCE[s];
  b.lift = 0; b.side = 0;
  if (b.vy < 0.9) { b.vy = 0; b.phase = ROLL; }
  return first ? E_LAND : E_BOUNCE;
}

function roll(b, hole) {
  const s = hole.surf(b.x, b.z);
  if (s === WATER) { b.phase = SPLASH; return E_WATER; }
  if (s === GREEN || s === FRINGE) { b.vx += hole.slope.x * DT; b.vz += hole.slope.z * DT; }
  const h = Math.sqrt(b.vx * b.vx + b.vz * b.vz), dec = MU[s] * G * DT;
  if (h <= dec) { b.vx = 0; b.vz = 0; }
  else { const k = (h - dec) / h; b.vx *= k; b.vz *= k; }
  b.x += b.vx * DT; b.z += b.vz * DT;
  const dx = b.x - hole.pin.x, dz = b.z - hole.pin.z;
  if (dx * dx + dz * dz < CUP * CUP) {
    if (h < 1.6) { b.phase = HOLED; b.x = hole.pin.x; b.z = hole.pin.z; return E_CUP; }
    if (!b.lipped) { b.lipped = true; b.vx *= 0.72; b.vz *= 0.72; return E_LIP; }
  } else b.lipped = false;
  if (h <= dec || b.t > 45) { b.phase = REST; return E_REST; }
  return 0;
}

// Where to drop after the water: back along the line the ball came in on.
export function dropPoint(b, hole, fromX, fromZ) {
  let dx = fromX - b.x, dz = fromZ - b.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= d; dz /= d;
  for (let i = 1; i < 200; i++) {
    const x = b.x + dx * i, z = b.z + dz * i, s = hole.surf(x, z);
    if (s !== WATER && s !== OB) return { x: x + dx * 2, z: z + dz * 2 };
  }
  return { x: fromX, z: fromZ };
}

export { OB, ROUGH, FAIRWAY, FRINGE, GREEN, SAND, WATER, TEE, CUT };
