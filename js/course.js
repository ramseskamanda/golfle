// The hole of the day: what the ground is at any point, where the palms
// stand, the pin, the wind and the slope of the green. Every hole is built
// from its number alone, so the browser and the daily README card agree.
// Distances are in metres; x is to the right of the tee and z points down the
// hole. This file is on the simulation path: deterministic maths only.

import { dsin, dcos, rng, TAU } from './math.js';

export const OB = 0, ROUGH = 1, FAIRWAY = 2, FRINGE = 3, GREEN = 4, SAND = 5, WATER = 6, TEE = 7, CUT = 8;
export const SURF_NAME = ['OUT OF BOUNDS', 'ROUGH', 'FAIRWAY', 'FRINGE', 'GREEN', 'BUNKER', 'WATER', 'TEE', 'FIRST CUT'];

// Golfle #1 is 1 December 2026; a new hole every day at midnight UTC. Before
// that the game runs as a preview of #1 that saves nothing.
export const EPOCH = Date.UTC(2026, 11, 1);
export const launched = (now = Date.now()) => now >= EPOCH;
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

// ---- Sundays: a real hole from somewhere in the world -------------------------------
// The holes come from OpenStreetMap (see tools/real.mjs) and load only on Sundays.

export const isSunday = (n) => dateOf(n).getUTCDay() === 0;
let firstSunday = 1;
while (!isSunday(firstSunday)) firstSunday++;
// A small index (course, area, hole, par, yards) lists them; each hole's
// shapes are in their own file, so a Sunday downloads only its own.
let INDEX = null, SCHEDULE = [];
const GEO = new Map();
async function loadIndex() {
  if (!INDEX) {
    try { const m = await import('./real/index.js'); INDEX = m.default; SCHEDULE = m.schedule || []; } catch { INDEX = []; }
  }
  return INDEX;
}
function slot(n) {
  if (!INDEX || !INDEX.length || !isSunday(n) || n < firstSunday) return -1;
  const k = Math.floor((n - firstSunday) / 7);
  return k < SCHEDULE.length ? SCHEDULE[k] : k % INDEX.length;
}

// The hole for a day, fetching a Sunday's real hole first.
export async function holeOf(n) {
  if (isSunday(n)) {
    await loadIndex();
    const i = slot(n);
    if (i >= 0 && !GEO.has(i)) { try { GEO.set(i, (await import(`./real/${i}.js`)).default); } catch { /* offline: a generated hole */ } }
  }
  return makeHole(n);
}

// Par, length and, on Sundays, the course: without building the hole.
export async function infoOf(n) {
  if (isSunday(n)) {
    await loadIndex();
    const i = slot(n);
    if (i >= 0) return { par: INDEX[i].par, yards: INDEX[i].yards, real: INDEX[i] };
  }
  const h = makeHole(n);
  return { par: h.par, yards: h.yards };
}

// For testing: real hole i on day n, whatever the weekday.
export async function realHoleAt(n, i) {
  await loadIndex();
  if (!INDEX[i]) return null;
  if (!GEO.has(i)) GEO.set(i, (await import(`./real/${i}.js`)).default);
  return buildReal(n, { ...INDEX[i], ...GEO.get(i) });
}

export function makeHole(n) {
  const i = slot(n);
  if (i >= 0 && GEO.has(i)) { const h = buildReal(n, { ...INDEX[i], ...GEO.get(i) }); if (h) return h; }
  for (let k = 0; k < 200; k++) {
    const h = build(n, k);
    if (h) return h;
  }
  throw new Error(`no playable layout for hole ${n}`);
}

function build(n, k) {
  const R = rng(seedOf(n, k));
  const between = (a, b) => a + R() * (b - a);
  const sign = () => (R() < 0.5 ? -1 : 1);
  const pr = R();
  const par = pr < 0.25 ? 3 : pr < 0.75 ? 4 : 5;
  const L = par === 3 ? between(125, 178) : par === 4 ? between(320, 400) : between(450, 510);

  // The line of play. Most par 4s and 5s are doglegs that turn where the
  // drives land, so a long straight drive runs through the corner. The first
  // leg is angled so the hole still finishes heading into the sunset.
  const turns = [], at = [];
  if (par === 4 && R() < 0.78) { turns.push(sign() * between(0.35, 0.85)); at.push(between(205, 245)); }
  if (par === 5) {
    turns.push(sign() * between(0.35, 0.8)); at.push(between(225, 255));
    if (R() < 0.6) { turns.push(sign() * between(0.25, 0.55)); at.push(between(395, 430)); }
  }
  let hd = -(turns.reduce((a, b) => a + b, 0)) * 0.5 + between(-0.05, 0.05);
  const h0 = hd, headings = [hd], corners = [];
  const path = [0, 0];
  let x = 0, z = 0, done = 0;
  for (let i = 0; i <= turns.length; i++) {
    const len = (i < turns.length ? at[i] : L) - done;
    x += dsin(hd) * len; z += dcos(hd) * len; done += len;
    path.push(x, z);
    if (i < turns.length) {
      const inX = dsin(hd), inZ = dcos(hd), side = turns[i] > 0 ? 1 : -1;
      corners.push({ s: at[i], x, z, inX, inZ, side, angle: turns[i] });
      hd += turns[i];
      headings.push(hd);
    }
  }
  for (const h of headings) if (h < -0.38 || h > 0.62) return null; // keep the sunset in view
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

  // Fairway: a ribbon along the line, a little wander, pinched at the corners.
  const fairway = [], widths = [];
  if (par > 3 || R() < 0.6) {
    const s0 = par === 3 ? L - between(30, 40) : between(45, 75), s1 = L - between(14, 22);
    const marks = [];
    for (let s = s0; s < s1 - 20; s += 40) marks.push(s);
    for (const c of corners) if (c.s > s0 + 15 && c.s < s1 - 15) marks.push(c.s);
    marks.push(s1);
    marks.sort((a, b) => a - b);
    for (let i = 0; i < marks.length; i++) {
      const sm = marks[i], p = pointAt(sm), corner = corners.some((c) => Math.abs(c.s - sm) < 1);
      const off = corner || i === marks.length - 1 ? 0 : between(-3, 3);
      fairway.push(p.x + p.fz * off, p.z - p.fx * off);
      widths.push(par === 3 ? between(7, 10) : corner ? between(11, 14) : i === marks.length - 1 ? between(10, 13) : between(12, 17));
    }
  }
  const hwAt = (s) => {
    if (!fairway.length) return 0;
    const p = pointAt(s);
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
  const gr = (green.rx > green.rz ? green.rx : green.rz) * 0.92;

  // Hazards. Bunkers guard the green; each corner gets trouble through it
  // (water, trees or sand where straight drives run out) and a guard on the
  // inside (trees to carry or bend round, sometimes water).
  const bunkers = [], ponds = [], groves = [];
  const spots = [-0.6, 0.6, -1.25, 1.25, 2.2, -2.2, 3.1];
  for (let i = 0, m = 1 + ((R() * 3) | 0); i < m; i++) {
    const phi = spots.splice((R() * spots.length) | 0, 1)[0] + between(-0.2, 0.2);
    const [ax, az] = turn(-ux, -uz, phi), rx = between(3, 5.5), rz = between(2.4, 3.8), d = gr + rz + between(1.5, 3);
    bunkers.push(oval(gx + ax * d, gz + az * d, rx, rz, ax, az)); // long side along the green's edge
  }
  for (const c of corners) {
    const inX = c.inZ * c.side, inZ = -c.inX * c.side; // towards the inside of the turn
    const hw = hwAt(c.s) || 12;
    const ox = c.x + c.inX * between(24, 42) - inX * between(4, 14), oz = c.z + c.inZ * between(24, 42) - inZ * between(4, 14);
    const through = R();
    if (through < 0.4) ponds.push(oval(ox, oz, between(14, 20), between(12, 18), c.inX, c.inZ));
    else if (through < 0.85) groves.push([ox, oz, 12, 4 + ((R() * 4) | 0)]);
    else for (const k of [-1, 1]) bunkers.push(oval(ox + inX * k * 7, oz + inZ * k * 7, between(4, 6), between(3, 4.5), c.inX, c.inZ));
    const back = between(15, 55), off = hw + between(5, 12);
    const ix = c.x - c.inX * back + inX * off, iz = c.z - c.inZ * back + inZ * off;
    if (R() < 0.7) groves.push([ix + inX * 6, iz + inZ * 6, 10, 3 + ((R() * 4) | 0)]);
    else ponds.push(oval(ix + inX * 8, iz + inZ * 8, between(9, 14), between(14, 22), c.inX, c.inZ));
    if (R() < 0.5) bunkers.push(oval(c.x - c.inX * 6 - inX * (hw + 1), c.z - c.inZ * 6 - inZ * (hw + 1), between(4, 6), between(2.5, 3.5), c.inX, c.inZ));
  }
  if (par > 3 && !corners.length) {
    // a straight hole pinches where the drives land: sand on both sides, trees beyond
    const s = between(215, 245), p = pointAt(s), hw = hwAt(s);
    for (const k of [-1, 1]) bunkers.push(oval(p.x + p.fz * k * (hw + between(-3, 1)), p.z - p.fx * k * (hw + between(-3, 1)), between(5, 7.5), between(2.5, 3.8), p.fx, p.fz));
    const q = pointAt(s + between(20, 40)), k = sign();
    groves.push([q.x + q.fz * k * (hw + 14), q.z - q.fx * k * (hw + 14), 10, 4]);
  }
  const wr = R();
  if (par === 3 && wr < 0.55) {
    const p = pointAt(L - between(28, 40)), off = between(-6, 6);
    ponds.push(oval(p.x + p.fz * off, p.z - p.fx * off, between(16, 24), between(8, 13), ux, uz));
  } else if (wr < 0.22) {
    const side = sign(), d = green.rx + between(9, 14), back = between(0, 14);
    ponds.push(oval(gx + uz * side * d - ux * back, gz - ux * side * d - uz * back, between(8, 12), between(16, 24), ux, uz));
  } else if (par > 3 && wr < 0.4) {
    // a creek across the second shot
    const last = corners.length ? corners[corners.length - 1].s + 40 : 260, s = between(last, L - 55), p = pointAt(s);
    if (s < L - 50) ponds.push(oval(p.x, p.z, between(30, 42), between(3.5, 5.5), p.fx, p.fz));
  }
  const sideWater = par > 3 && R() < 0.25 ? sign() : 0, sideDist = between(36, 44);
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
  const open = (s) => s !== WATER && s !== SAND && s !== GREEN && s !== FRINGE && s !== FAIRWAY && s !== TEE && s !== CUT;

  // Broad trees (sea grape, ficus): a crown of a few lumps on a short trunk.
  const trees = [];
  function tree(tx, tz, r, h) {
    if (!open(surf(tx, tz)) || polyDist(path, tx, tz) < r + 3) return;
    const lumps = [];
    for (let i = 0, m = 4 + ((R() * 3) | 0); i < m; i++) {
      const a = R() * TAU, d = r * between(0.2, 0.55);
      lumps.push([dcos(a) * d, between(-0.2, 0.35) * r, dsin(a) * d, r * between(0.45, 0.7)]);
    }
    trees.push({ x: tx, z: tz, r, h, lumps, ph: R() * TAU });
  }
  for (const [cx, cz, spread, m] of groves) {
    for (let i = 0; i < m; i++) {
      const a = R() * TAU, d = Math.sqrt(R()) * spread;
      tree(cx + dcos(a) * d, cz + dsin(a) * d, between(2.8, 4.8), between(6, 10));
    }
  }
  for (let i = 0, m = par === 3 ? 1 : 2 + ((R() * 2) | 0); i < m; i++) {
    const sAt = between(60, L - 40), p = pointAt(sAt), side = sign(), off = side * ((hwAt(sAt) || 12) + between(8, 22));
    for (let j = 0, c = 2 + ((R() * 3) | 0); j < c; j++) tree(p.x + p.fz * off + between(-6, 6), p.z - p.fx * off + between(-6, 6), between(2.6, 4.2), between(5.5, 8.5));
  }

  // Palms: close along both sides, round the green, by the shore and the tee.
  const palms = [];
  function palm(px, pz, h) {
    if (!open(surf(px, pz))) return;
    for (const t of trees) if (dist(px, pz, t.x, t.z) < t.r) return;
    const a = R() * TAU, lean = 0.05 + R() * 0.2;
    palms.push({ x: px, z: pz, h: h || between(8, 12.5), lx: dcos(a) * lean, lz: dsin(a) * lean, ph: R() * TAU, n: 7 + ((R() * 3) | 0) });
  }
  for (let s = 20; s < L - 15; s += between(12, 24)) {
    const p = pointAt(s), hw = Math.max(hwAt(s), 9);
    for (const side of [-1, 1]) {
      if (R() < 0.15) continue;
      const off = side === sideWater ? side * (sideDist - between(2, 6)) : side * (hw + between(4, 14));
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
    const p = pointAt(between(20, L)), off = sign() * between(55, 80);
    palm(p.x + p.fz * off, p.z - p.fx * off);
  }

  // Is it fair? Dry tee and green, the pin well on the green, a clear tee
  // shot, somewhere to lay up short of each corner, and an open way home
  // along the line of play. Trouble is allowed everywhere else.
  if (surf(0, 0) !== TEE || surf(gx, gz) !== GREEN || ovalD(green, pin.x, pin.z) > 0.6) return null;
  const blocked = (px, pz, pad) => palms.some((p) => dist(px, pz, p.x, p.z) < pad) || trees.some((t) => dist(px, pz, t.x, t.z) < t.r + pad);
  for (let s = 0; s <= 60; s += 5) { const p = pointAt(s), v = surf(p.x, p.z); if (v === WATER || v === SAND || blocked(p.x, p.z, 4)) return null; }
  for (const c of corners) {
    for (let s = c.s - 45; s <= c.s - 8; s += 5) { const p = pointAt(s), v = surf(p.x, p.z); if ((v !== FAIRWAY && v !== CUT) || blocked(p.x, p.z, 2)) return null; }
  }
  if (par > 3 && !corners.length) {
    for (let s = 200; s <= 245; s += 5) { const p = pointAt(s), v = surf(p.x, p.z); if (v !== FAIRWAY && v !== CUT) return null; }
  }
  for (let s = 60; s < L - 25; s += 5) { const p = pointAt(s); if (blocked(p.x, p.z, 1.5)) return null; }
  { const p = pointAt(L - 8), v = surf(p.x, p.z); if (v === WATER) return null; }
  if (trees.some((t) => dist(t.x, t.z, gx, gz) < gr + t.r + 6)) return null;

  const wr2 = R(), ws = 6.2 * wr2 * (0.35 + 0.65 * wr2), wa = R() * TAU;
  const toPin = L + (pin.x - gx) * ux + (pin.z - gz) * uz;

  // Where to aim from a spot: down the line by roughly this reach, but no
  // further than the next corner, or at the pin when it's in range.
  function aimPoint(x0, z0, reach) {
    if (dist(x0, z0, pin.x, pin.z) <= reach * 1.08) return pin;
    polyDist(path, x0, z0);
    const s0 = cum[seg] + segT * (cum[seg + 1] - cum[seg]);
    let s = s0 + reach;
    for (const c of corners) if (c.s > s0 + 20 && s > c.s) { s = c.s; break; }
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
    trees,
    corners,
    aimPoint,
    wind: { x: ws * dcos(wa), z: ws * dsin(wa) },
    slope,
    bounds: { x0: minX - 75, x1: maxX + 75, z0: -30, z1: gz + 60 },
  };
}

// A real hole: polygons in decimetres, the tee at the origin, the green ahead.
function buildReal(n, d) {
  const R = rng(seedOf(n, 977));
  const between = (a, b) => a + R() * (b - a);
  const flat = (a) => a.map((v) => v / 10);
  function poly(a) {
    const p = flat(a);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    return { p, x0, x1, z0, z1 };
  }
  function inPoly(P, x, z) {
    if (x < P.x0 || x > P.x1 || z < P.z0 || z > P.z1) return false;
    const p = P.p;
    let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const zi = p[i + 1], zj = p[j + 1];
      if (zi > z !== zj > z && x < ((p[j] - p[i]) * (z - zi)) / (zj - zi) + p[i]) c = !c;
    }
    return c;
  }
  function edge(P, x, z) {
    const p = P.p;
    let best = 1e18;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ax = p[j], az = p[j + 1], ex = p[i] - ax, ez = p[i + 1] - az;
      let t = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - ax - ex * t, dz = z - az - ez * t, dd = dx * dx + dz * dz;
      if (dd < best) best = dd;
    }
    return Math.sqrt(best);
  }
  const near = (P, x, z, m) => x > P.x0 - m && x < P.x1 + m && z > P.z0 - m && z < P.z1 + m;

  const G = poly(d.green), tees = d.tees.map(poly), fairways = d.fairways.map(poly), bunkers = d.bunkers.map(poly);
  // a lake mapped with islands arrives as its outer edge only: if one covers the
  // tee or the pin, its island was lost, so leave that lake out
  const ponds = d.water.map(poly).filter((w) => !inPoly(w, 0, 0) && !inPoly(w, d.pin[0] / 10, d.pin[1] / 10));
  const path = flat(d.line);
  let pin = { x: d.pin[0] / 10, z: d.pin[1] / 10 };
  let gx = 0, gz = 0;
  for (let i = 0; i < G.p.length; i += 2) { gx += G.p[i]; gz += G.p[i + 1]; }
  gx /= G.p.length / 2; gz /= G.p.length / 2;
  // crescent and double greens: the average point can fall off the green, so
  // trust the mapped pin, else the centre, else the nearest point inside
  if (!inPoly(G, pin.x, pin.z)) {
    if (inPoly(G, gx, gz)) pin = { x: gx, z: gz };
    else {
      let best = null;
      for (let i = 0; i < G.p.length; i += 2) {
        for (const k of [0.25, 0.5, 0.75]) {
          const x = G.p[i] + (gx - G.p[i]) * k, z = G.p[i + 1] + (gz - G.p[i + 1]) * k;
          if (inPoly(G, x, z) && (!best || dist(x, z, gx, gz) < dist(best.x, best.z, gx, gz))) best = { x, z };
        }
      }
      if (!best) return null;
      pin = best;
    }
  }

  let minX = -20, maxX = 20, maxZ = 0;
  for (const P of [G, ...tees, ...fairways, ...bunkers, ...ponds]) { minX = Math.min(minX, P.x0); maxX = Math.max(maxX, P.x1); maxZ = Math.max(maxZ, P.z1); }
  for (let i = 0; i < path.length; i += 2) { minX = Math.min(minX, path[i]); maxX = Math.max(maxX, path[i]); maxZ = Math.max(maxZ, path[i + 1]); }
  const far = { x0: minX - 150, x1: maxX + 150, z0: -160, z1: maxZ + 170 };

  function surf(x, z) {
    if (x < far.x0 || x > far.x1 || z < far.z0 || z > far.z1) return WATER;
    for (let i = 0; i < ponds.length; i++) if (inPoly(ponds[i], x, z)) return WATER;
    for (let i = 0; i < bunkers.length; i++) if (inPoly(bunkers[i], x, z)) return SAND;
    if (near(G, x, z, 2)) {
      if (inPoly(G, x, z)) return GREEN;
      if (edge(G, x, z) < 1.8) return FRINGE;
    }
    for (let i = 0; i < tees.length; i++) if (inPoly(tees[i], x, z)) return TEE;
    for (let i = 0; i < fairways.length; i++) {
      const F = fairways[i];
      if (!near(F, x, z, 1.6)) continue;
      if (inPoly(F, x, z)) return FAIRWAY;
      if (edge(F, x, z) < 1.6) return CUT;
    }
    if (polyDist(path, x, z) > 55) return OB;
    return ROUGH;
  }
  if (surf(pin.x, pin.z) !== GREEN || surf(0, 0) === WATER) return null;

  // the line of play, its length and its bends
  const cum = [0];
  for (let i = 2; i < path.length; i += 2) cum.push(cum[cum.length - 1] + dist(path[i - 2], path[i - 1], path[i], path[i + 1]));
  const L = cum[cum.length - 1];
  function pointAt(s) {
    for (let i = 1; i < cum.length; i++) {
      if (s <= cum[i] || i === cum.length - 1) {
        const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), j = (i - 1) * 2;
        const ex = path[j + 2] - path[j], ez = path[j + 3] - path[j + 1], el = Math.sqrt(ex * ex + ez * ez) || 1;
        return { x: path[j] + ex * t, z: path[j + 1] + ez * t, fx: ex / el, fz: ez / el };
      }
    }
  }
  const corners = [];
  for (let i = 1; i < cum.length - 1; i++) {
    const a = pointAt(cum[i] - 0.5), b = pointAt(cum[i] + 0.5), cross = a.fx * b.fz - a.fz * b.fx, dotp = a.fx * b.fx + a.fz * b.fz;
    if (dotp < 0.98) corners.push({ s: cum[i], x: path[i * 2], z: path[i * 2 + 1], inX: a.fx, inZ: a.fz, side: cross < 0 ? 1 : -1, angle: (cross < 0 ? 1 : -1) * (1 - dotp) });
  }
  function aimPoint(x0, z0, reach) {
    if (dist(x0, z0, pin.x, pin.z) <= reach * 1.08) return pin;
    polyDist(path, x0, z0);
    const s0 = cum[seg] + segT * (cum[seg + 1] - cum[seg]);
    let s = s0 + reach;
    for (const c of corners) if (c.s > s0 + 20 && s > c.s) { s = c.s; break; }
    return s >= L - 10 ? pin : pointAt(s);
  }

  // Trees from the map: palms in the tropics, broad trees elsewhere. None on the tee shot.
  const palms = [], trees = [];
  for (const [tx, tz] of d.trees) {
    const x = tx / 10, z = tz / 10, v = surf(x, z);
    if (v === WATER || v === SAND || v === GREEN || v === FAIRWAY || v === TEE || polyDist(path, x, z) < 5) continue;
    if (z < 50 && Math.abs(x) < 6) continue;
    if (d.tropic) {
      const a = R() * TAU, lean = 0.05 + R() * 0.2;
      palms.push({ x, z, h: between(8, 12.5), lx: dcos(a) * lean, lz: dsin(a) * lean, ph: R() * TAU, n: 7 + ((R() * 3) | 0) });
    } else {
      const r = between(2.8, 4.4), lumps = [];
      for (let i = 0, m = 4 + ((R() * 3) | 0); i < m; i++) {
        const a = R() * TAU, dd = r * between(0.2, 0.55);
        lumps.push([dcos(a) * dd, between(-0.2, 0.35) * r, dsin(a) * dd, r * between(0.45, 0.7)]);
      }
      trees.push({ x, z, r, h: between(6.5, 11), lumps, ph: R() * TAU });
    }
  }

  // Where the map has few trees, add scenery: in the rough, well off the line
  // of play, so the hole looks lived-in without playing differently.
  for (let s = 10; s < L + 30 && palms.length + trees.length < 34; s += between(12, 22)) {
    const p = pointAt(Math.min(s, L));
    for (const side of [-1, 1]) {
      const off = side * between(30, 52), x = p.x + p.fz * off, z = p.z - p.fx * off, v = surf(x, z);
      if ((v !== ROUGH && v !== OB) || polyDist(path, x, z) < 26 || R() < 0.3) continue;
      if (d.tropic) {
        const a = R() * TAU, lean = 0.05 + R() * 0.2;
        palms.push({ x, z, h: between(8, 12.5), lx: dcos(a) * lean, lz: dsin(a) * lean, ph: R() * TAU, n: 7 + ((R() * 3) | 0) });
      } else {
        const r = between(2.8, 4.4), lumps = [];
        for (let i = 0, m = 4 + ((R() * 3) | 0); i < m; i++) {
          const a = R() * TAU, dd = r * between(0.2, 0.55);
          lumps.push([dcos(a) * dd, between(-0.2, 0.35) * r, dsin(a) * dd, r * between(0.45, 0.7)]);
        }
        trees.push({ x, z, r, h: between(6.5, 11), lumps, ph: R() * TAU });
      }
    }
  }

  const sm = between(0.05, 0.14), sa = R() * TAU, wr = R(), ws = 6.2 * wr * (0.35 + 0.65 * wr), wa = R() * TAU;
  const toPin = L + dist(path[path.length - 2], path[path.length - 1], pin.x, pin.z) * (pin.z >= path[path.length - 1] ? 1 : -1);
  const grx = (G.x1 - G.x0) / 2, grz = (G.z1 - G.z0) / 2;
  return {
    number: n,
    par: d.par,
    yards: Math.round(toPin * 1.0936),
    real: { course: d.course, area: d.area, ref: d.ref },
    tee: { x: 0, z: 0 },
    pin,
    green: { cx: gx, cz: gz, rx: grx, rz: grz, c: 1, s: 0, r: Math.max(grx, grz) + 1 },
    surf,
    palms,
    trees,
    corners,
    aimPoint,
    wind: { x: ws * dcos(wa), z: ws * dsin(wa) },
    slope: { x: sm * dcos(sa), z: sm * dsin(sa) },
    bounds: { x0: minX - 40, x1: maxX + 40, z0: -30, z1: maxZ + 50 },
  };
}
