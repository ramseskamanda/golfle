// The hole of the day: what the ground is at any point, where the palms
// stand, the pin, the wind and the slope of the green. Every hole is built
// from its number alone, so the browser and the daily README card agree.
// Distances are in metres; x is to the right of the tee and z points down the
// hole. This file is on the simulation path: deterministic maths only.

import { dsin, dcos, rng, TAU } from './math.js';

export const OB = 0, ROUGH = 1, FAIRWAY = 2, FRINGE = 3, GREEN = 4, SAND = 5, WATER = 6, TEE = 7, CUT = 8;
export const SURF_NAME = ['OUT OF BOUNDS', 'ROUGH', 'FAIRWAY', 'FRINGE', 'GREEN', 'BUNKER', 'WATER', 'TEE', 'FIRST CUT'];

// Golfle #1 is 30 November 2026, launch day; a new hole every day at midnight UTC.
export const EPOCH = Date.UTC(2026, 10, 30);
export const dayNumber = (now = Date.now()) => Math.max(1, Math.floor((now - EPOCH) / 864e5) + 1);
export const dateOf = (n) => new Date(EPOCH + (n - 1) * 864e5);

// An oval turned to face a heading given as a vector (sin h, cos h): rx lies
// across it, rz along it.
function oval(cx, cz, rx, rz, hx, hz) {
  return { cx, cz, rx, rz, c: hz, s: hx, r: (rx > rz ? rx : rz) + 1 };
}
// Turn a heading vector (sin h, cos h) by an angle a.
const turn = (hx, hz, a) => [hx * dcos(a) + hz * dsin(a), hz * dcos(a) - hx * dsin(a)];
function ovalD(o, x, z) {
  const dx = x - o.cx, dz = z - o.cz;
  const u = (dx * o.c - dz * o.s) / o.rx, v = (dx * o.s + dz * o.c) / o.rz;
  return u * u + v * v;
}

// Distance to a polyline [x0, z0, x1, z1, …]. Leaves the nearest segment and its t in seg/segT.
let seg = 0, segT = 0;
function polyDist(p, x, z) {
  let best = 1e18;
  for (let i = 0; i < p.length - 2; i += 2) {
    const ax = p[i], az = p[i + 1], ex = p[i + 2] - ax, ez = p[i + 3] - az;
    let t = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - ax - ex * t, dz = z - az - ez * t, d = dx * dx + dz * dz;
    if (d < best) { best = d; seg = i >> 1; segT = t; }
  }
  return Math.sqrt(best);
}
const dist = (ax, az, bx, bz) => Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));

function seedOf(n, k) {
  let h = Math.imul(n ^ 0x2545f491, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return (h ^ (h >>> 16)) >>> 0;
}

export function makeHole(n) {
  for (let k = 0; k < 200; k++) {
    const h = build(n, k);
    if (h) return h;
  }
  throw new Error(`no playable layout for hole ${n}`);
}

function build(n, k) {
  const R = rng(seedOf(n, k));
  const between = (a, b) => a + R() * (b - a);
  const pr = R();
  const par = pr < 0.25 ? 3 : pr < 0.75 ? 4 : 5;
  const L = par === 3 ? between(125, 178) : par === 4 ? between(300, 392) : between(430, 495);

  // The line of play: tee, bends, green. Doglegs turn up to ~24°, and the
  // hole always heads roughly west, into the sunset.
  const h0 = between(-0.08, 0.08);
  let hd = h0, x = 0, z = 0, done = 0;
  const bends = par === 3 ? 0 : par === 4 ? (R() < 0.7 ? 1 : 0) : R() < 0.5 ? 2 : 1;
  const fracs = bends === 2 ? [between(0.38, 0.48), between(0.68, 0.78)] : bends === 1 ? [between(0.52, 0.66)] : [];
  const path = [0, 0];
  for (const f of [...fracs, 1]) {
    const len = L * f - done;
    x += dsin(hd) * len; z += dcos(hd) * len; done = L * f;
    path.push(x, z);
    if (f < 1) {
      hd += (R() < 0.5 ? -1 : 1) * between(0.18, 0.42);
      hd = hd > 0.45 ? 0.45 : hd < -0.45 ? -0.45 : hd;
    }
  }
  const gx = x, gz = z, ux = dsin(hd), uz = dcos(hd);
  const spine = [-dsin(h0) * 40, -dcos(h0) * 40, ...path, gx + ux * 90, gz + uz * 90];

  // distance along the path, and the point at a distance
  const cum = [0];
  for (let i = 2; i < path.length; i += 2) cum.push(cum[cum.length - 1] + dist(path[i - 2], path[i - 1], path[i], path[i + 1]));
  function pointAt(s) {
    for (let i = 1; i < cum.length; i++) {
      if (s <= cum[i] || i === cum.length - 1) {
        const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1]), j = (i - 1) * 2;
        const ex = path[j + 2] - path[j], ez = path[j + 3] - path[j + 1], el = Math.sqrt(ex * ex + ez * ez);
        return { x: path[j] + ex * t, z: path[j + 1] + ez * t, fx: ex / el, fz: ez / el };
      }
    }
  }

  // Fairway: a ribbon along the line with a little wander and varying width.
  const fairway = [], widths = [];
  if (par > 3 || R() < 0.6) {
    const s0 = par === 3 ? L - between(30, 40) : between(45, 75), s1 = L - between(14, 22);
    const steps = Math.max(2, Math.round((s1 - s0) / 45));
    for (let i = 0; i <= steps; i++) {
      const s = s0 + ((s1 - s0) * i) / steps, p = pointAt(s), off = i === steps ? 0 : between(-4, 4);
      fairway.push(p.x + p.fz * off, p.z - p.fx * off);
      widths.push(par === 3 ? between(7, 10) : i === steps ? between(10, 13) : between(12, 18));
    }
  }
  const hwAt = (s) => {
    const p = pointAt(s);
    if (!fairway.length) return 0;
    polyDist(fairway, p.x, p.z);
    return widths[seg] + (widths[seg + 1] - widths[seg]) * segT;
  };

  // Green, pin and slope.
  const green = oval(gx, gz, between(10, 13.5), between(12.5, 16.5), ...turn(ux, uz, between(-0.6, 0.6)));
  const pa = R() * TAU, pr2 = Math.sqrt(R()) * 0.55;
  const pu = dcos(pa) * pr2 * green.rx, pv = dsin(pa) * pr2 * green.rz;
  const pin = { x: gx + pu * green.c + pv * green.s, z: gz - pu * green.s + pv * green.c };
  const sm = between(0.05, 0.16), sa = R() * TAU;
  const slope = { x: sm * dcos(sa), z: sm * dsin(sa) };

  // Bunkers round the green, and where the drives land.
  const bunkers = [];
  const gr = (green.rx > green.rz ? green.rx : green.rz) * 0.92;
  const spots = [-0.6, 0.6, -1.25, 1.25, 2.2, -2.2, 3.1];
  const nGreen = 1 + ((R() * 3) | 0);
  for (let i = 0; i < nGreen; i++) {
    const phi = spots.splice((R() * spots.length) | 0, 1)[0] + between(-0.2, 0.2);
    const [ax, az] = turn(-ux, -uz, phi), rx = between(3, 5.5), rz = between(2.4, 3.8);
    const d = gr + rz + between(1.5, 3);
    bunkers.push(oval(gx + ax * d, gz + az * d, rx, rz, ax, az)); // long side along the green's edge
  }
  if (par > 3) {
    for (let i = 0, m = 1 + ((R() * 2) | 0); i < m; i++) {
      const s = between(195, 240), p = pointAt(s), side = R() < 0.5 ? -1 : 1, off = side * (hwAt(s) + between(-3, 2));
      bunkers.push(oval(p.x + p.fz * off, p.z - p.fx * off, between(4.5, 8), between(2.5, 4), ...turn(p.fx, p.fz, between(-0.4, 0.4))));
    }
    if (par === 5 && R() < 0.6) {
      const s = between(380, 410), p = pointAt(s), side = R() < 0.5 ? -1 : 1, off = side * (hwAt(s) + between(-2, 3));
      bunkers.push(oval(p.x + p.fz * off, p.z - p.fx * off, between(4, 7), between(2.5, 4), p.fx, p.fz));
    }
  }

  // Water: ponds in front of or beside the green, creeks across, the bay along one side.
  const ponds = [];
  const wr = R();
  if (par === 3 && wr < 0.55) {
    const p = pointAt(L - between(28, 40)), off = between(-6, 6);
    ponds.push(oval(p.x + p.fz * off, p.z - p.fx * off, between(16, 24), between(8, 13), ux, uz));
  } else if (par > 3 && wr < 0.28) {
    const side = R() < 0.5 ? -1 : 1, d = green.rx + between(9, 14), back = between(0, 14);
    ponds.push(oval(gx + uz * side * d - ux * back, gz - ux * side * d - uz * back, between(8, 12), between(16, 24), ux, uz));
  } else if (par > 3 && wr < 0.5) {
    const s = par === 4 ? L - between(55, 85) : L * between(0.58, 0.68), p = pointAt(s);
    ponds.push(oval(p.x, p.z, between(30, 42), between(3.5, 5.5), p.fx, p.fz));
  }
  const sideWater = par > 3 && R() < 0.3 ? (R() < 0.5 ? -1 : 1) : 0, sideDist = between(36, 44);
  const gap = between(26, 44);

  let minX = 0, maxX = 0;
  for (let i = 0; i < spine.length; i += 2) { minX = Math.min(minX, spine[i]); maxX = Math.max(maxX, spine[i]); }
  const far = { x0: minX - 140, x1: maxX + 140, z0: -160 };

  function surf(x, z) {
    if (x < far.x0 || x > far.x1 || z < far.z0) return WATER;
    // the bay beyond the green
    const dg = (x - gx) * ux + (z - gz) * uz;
    if (dg > gap - 11) {
      const lt = (x - gx) * uz - (z - gz) * ux;
      if (dg > gap + 7 * dsin(lt * 0.045) + 3 * dsin(lt * 0.13 + 1)) return WATER;
    }
    const ds = polyDist(spine, x, z);
    if (sideWater && ds > sideDist - 4) {
      const j = seg * 2, cross = (spine[j + 2] - spine[j]) * (z - spine[j + 1]) - (spine[j + 3] - spine[j + 1]) * (x - spine[j]);
      if ((cross < 0 ? 1 : -1) === sideWater && ds > sideDist + 3 * dsin(z * 0.06)) return WATER;
    }
    for (let i = 0; i < ponds.length; i++) {
      const o = ponds[i];
      if (dist(x, z, o.cx, o.cz) < o.r && ovalD(o, x, z) < 1) return WATER;
    }
    for (let i = 0; i < bunkers.length; i++) {
      const b = bunkers[i];
      if (dist(x, z, b.cx, b.cz) < b.r && ovalD(b, x, z) < 1) return SAND;
    }
    if (dist(x, z, gx, gz) < green.r * 1.25) {
      const g = ovalD(green, x, z);
      if (g < 1) return GREEN;
      if (g < 1.4) return FRINGE;
    }
    if (x > -4.5 && x < 4.5 && z > -5 && z < 5) return TEE;
    if (fairway.length) {
      const d = polyDist(fairway, x, z), hw = widths[seg] + (widths[seg + 1] - widths[seg]) * segT;
      if (d < hw) return FAIRWAY;
      if (d < hw + 1.8) return CUT;
    }
    if (ds > 50) return OB;
    return ROUGH;
  }

  // Palms: along both sides, round the green, by the shore and the tee.
  const palms = [];
  function palm(px, pz, h) {
    const s = surf(px, pz);
    if (s === WATER || s === SAND || s === GREEN || s === FRINGE || s === FAIRWAY || s === TEE || s === CUT) return;
    const a = R() * TAU, lean = 0.05 + R() * 0.2;
    palms.push({ x: px, z: pz, h: h || between(8, 12.5), lx: dcos(a) * lean, lz: dsin(a) * lean, ph: R() * TAU, n: 7 + ((R() * 3) | 0) });
  }
  for (let s = 25; s < L - 15; s += between(18, 34)) {
    const p = pointAt(s), hw = Math.max(hwAt(s), 10);
    for (const side of [-1, 1]) {
      if (R() < 0.18) continue;
      const off = side === sideWater ? side * (sideDist - between(2, 6)) : side * (hw + between(8, 20));
      palm(p.x + p.fz * off, p.z - p.fx * off);
      if (R() < 0.35) palm(p.x + p.fz * (off + side * between(3, 6)), p.z - p.fx * (off + side * between(3, 6)) + between(-3, 3));
    }
  }
  for (let i = 0, m = 4 + ((R() * 4) | 0); i < m; i++) {
    const [ax, az] = turn(ux, uz, between(-2.2, 2.2)), d = gr + between(10, 22);
    palm(gx + ax * d, gz + az * d);
  }
  for (let i = 0, m = 2 + ((R() * 3) | 0); i < m; i++) {
    const lt = between(-40, 40), d = gap - between(2, 6);
    palm(gx + ux * d + uz * lt, gz + uz * d - ux * lt);
  }
  for (const side of [-1, 1]) palm(side * between(8, 14), between(-10, 6));
  for (let i = 0; i < 4; i++) {
    const p = pointAt(between(20, L)), off = (R() < 0.5 ? -1 : 1) * between(55, 80);
    palm(p.x + p.fz * off, p.z - p.fx * off);
  }

  // Is it fair? The tee and green are dry, the pin is well on the green,
  // drives have somewhere to land and nothing blocks the tee shot.
  if (surf(0, 0) !== TEE || surf(gx, gz) !== GREEN || ovalD(green, pin.x, pin.z) > 0.6) return null;
  for (let s = 0; s <= 40; s += 5) { const p = pointAt(s), v = surf(p.x, p.z); if (v === WATER || v === SAND) return null; }
  if (par > 3) {
    for (let s = 200; s <= 250; s += 10) { const p = pointAt(s), v = surf(p.x, p.z); if (v !== FAIRWAY && v !== CUT) return null; }
  }
  if (par === 5) {
    for (let s = 380; s <= 420; s += 10) { const p = pointAt(s), v = surf(p.x, p.z); if (v === WATER || v === SAND || v === OB) return null; }
  }
  { const p = pointAt(L - 8), v = surf(p.x, p.z); if (v === WATER) return null; }
  for (const p of palms) if (polyDist(path, p.x, p.z) < 7 && p.z < 60) return null;

  const wr2 = R(), ws = 6.2 * wr2 * (0.35 + 0.65 * wr2), wa = R() * TAU;
  const toPin = L + (pin.x - gx) * ux + (pin.z - gz) * uz;

  // Where to aim from a spot: down the line by roughly this reach, or at the pin.
  function aimPoint(x0, z0, reach) {
    if (dist(x0, z0, pin.x, pin.z) <= reach * 1.08) return pin;
    polyDist(path, x0, z0);
    const s = cum[seg] + segT * (cum[seg + 1] - cum[seg]) + reach;
    return s >= L - 10 ? pin : pointAt(s);
  }

  return {
    number: n,
    par,
    yards: Math.round(toPin * 1.0936),
    tee: { x: 0, z: 0 },
    pin,
    green,
    surf,
    palms,
    aimPoint,
    wind: { x: ws * dcos(wa), z: ws * dsin(wa) },
    slope,
    bounds: { x0: minX - 75, x1: maxX + 75, z0: -30, z1: gz + 60 },
  };
}
