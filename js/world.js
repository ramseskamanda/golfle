// Everything in the world except the golfer: the sky and the city across the
// bay, the ground row by row, the palms, the flag, the ball and the aim guide.

import { hex, pack, mix, col, darken, SKY, HAZE, DUSK, WATER as WATER_C, GROUND, PALM, FLAG, POLE, BALL, SUN as SUN_C, CLOUD, CITY, UI } from './palette.js';
import { OB, ROUGH, FAIRWAY, FRINGE, GREEN, SAND, WATER, TEE, CUT } from './course.js';
import { hash, bayer, rng, clamp, TAU } from './math.js';
import { project } from './camera.js';

import { W, H } from './screen.js';
export { W, H };
const DEG = Math.PI / 180;

// Where the sun is: low, a little right of the line of the hole.
const sl = Math.hypot(0.18, 0.06, 1);
export const SUN = { x: 0.18 / sl, y: 0.06 / sl, z: 1 / sl };
const SUN_AZ = Math.atan2(SUN.x, SUN.z) / DEG;

// ---- drawing primitives on a Uint32Array of W×H ----------------------------

export function plot(buf, x, y, c) {
  x |= 0; y |= 0;
  if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = c;
}
export function shadePx(buf, x, y) {
  x |= 0; y |= 0;
  if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = darken(buf[y * W + x]);
}
// A line th pixels thick: one span across the minor axis per step, so the
// cost is length × th rather than length × th².
export function line(buf, x0, y0, x1, y1, c, th = 1) {
  const dx = x1 - x0, dy = y1 - y0, steep = Math.abs(dy) > Math.abs(dx);
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  if (n > 2000) return;
  const o = (th - 1) >> 1;
  for (let i = 0; i <= n; i++) {
    const x = Math.round(x0 + (dx * i) / n), y = Math.round(y0 + (dy * i) / n);
    if (steep) {
      if (y < 0 || y >= H) continue;
      const a = Math.max(0, x - o), b = Math.min(W - 1, x - o + th - 1);
      for (let k = y * W + a, e = y * W + b; k <= e; k++) buf[k] = c;
    } else {
      if (x < 0 || x >= W) continue;
      const a = Math.max(0, y - o), b = Math.min(H - 1, y - o + th - 1);
      for (let k = a * W + x, e = b * W + x; k <= e; k += W) buf[k] = c;
    }
  }
}
export function tri(buf, ax, ay, bx, by, cx, cy, c) {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-6) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      const w1 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
      const w2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
      if (area > 0 ? w0 >= 0 && w1 >= 0 && w2 >= 0 : w0 <= 0 && w1 <= 0 && w2 <= 0) buf[y * W + x] = c;
    }
  }
}

// ---- colour tables ----------------------------------------------------------

// A gradient as a lookup of 256 steps, each a pair of colours to dither between.
function gradient(stops, tint, k) {
  const c0 = new Uint32Array(256), c1 = new Uint32Array(256), t = new Float32Array(256);
  const S = stops.map(([p, h]) => [p, tint ? mix(hex(h), hex(tint), k) : hex(h)]);
  for (let i = 0; i < 256; i++) {
    const u = i / 255;
    let j = 0;
    while (j < S.length - 2 && u > S[j + 1][0]) j++;
    c0[i] = pack(S[j][1]);
    c1[i] = pack(S[j + 1][1]);
    t[i] = (u - S[j][0]) / (S[j + 1][0] - S[j][0]);
  }
  return { c0, c1, t };
}
const SKYG = gradient(SKY);
const WATERG = gradient(SKY, WATER_C, 0.42);

// Ground: for each material, five steps of haze, lit then in shadow.
const WARM = [255, 152, 92], HZ = hex(HAZE), SH = hex(DUSK);
const RAMP = GROUND.map((h) => {
  const base = mix(hex(h), WARM, 0.1), shade = mix(base, SH, 0.45), out = new Uint32Array(10);
  for (let i = 0; i < 5; i++) {
    const t = (i / 4) * 0.88;
    out[i] = pack(mix(base, HZ, t));
    out[5 + i] = pack(mix(shade, HZ, t));
  }
  return out;
});
const [M_OB, M_OB2, M_RO, M_RO2, M_FW, M_FW2, M_FR, M_GR, M_GR2, M_SA, M_SA2, M_TE, M_TE2, M_CU] = RAMP.map((_, i) => i);

// Palm colours with distance haze.
const fogged = (h) => [0, 1, 2, 3].map((i) => pack(mix(hex(h), HZ, i * 0.2)));
const P_TRUNK = fogged(PALM.trunk), P_FROND = fogged(PALM.frond), P_LEAF = fogged(PALM.leaf);
const P_RIM = col(PALM.rim), P_GLOW = col(PALM.glow);
// Broad trees: dark leaves in three tones, bark, a warm rim where the sun catches them.
const T_DARK = fogged('#192a20'), T_MID = fogged('#243d2c'), T_LIGHT = fogged('#355236'), T_BARK = fogged('#2c1f26');
const fogLevel = (d) => (d < 80 ? 0 : Math.min(3, (Math.log(d / 80) * 1.7) | 0));

const C = {
  sun: SUN_C.map(col), cloud: CLOUD.map(col), city: CITY.map(col), flag: FLAG.map(col), pole: col(POLE),
  ball: BALL.map(col), glint: col('#fff0bd'), dot: col('#a8d26a'), aim: col(UI.line), cup: col('#1a1410'),
  ring: col('#ffe7b8'),
};

// ---- the city across the bay ------------------------------------------------

const SK0 = -30, SKN = 700; // 0.1° buckets from −30°
const far = new Float32Array(SKN);
let tallest = 0, tallestB = 0;
{
  const R = rng(5);
  const b = (a) => Math.round((a - SK0) * 10);
  let a = -8;
  while (a < 24) {
    const w = 0.4 + R() * 1.2, centre = Math.abs(a - 9) < 7.5;
    const h = centre ? 0.7 + R() * R() * 2.2 : 0.3 + R() * 0.8, style = R();
    const b0 = b(a), b1 = b(a + w);
    for (let k = b0; k < b1; k++) {
      const t = (k - b0) / (b1 - b0);
      let hh = h;
      if (style < 0.22 && (t < 0.22 || t > 0.78)) hh = h * 0.86; // stepped crown
      if (style > 0.38 && style < 0.55) hh = h * (0.82 + 0.18 * t); // slanted roof
      if (hh > far[k]) far[k] = hh;
    }
    if (style >= 0.22 && style < 0.38) { const m = b(a + w / 2); far[m] = Math.max(far[m], h * 1.3); far[m + 1] = Math.max(far[m + 1], h * 1.3); }
    if (h > tallest) { tallest = h; tallestB = b(a + w / 2); }
    a += w + (R() < 0.25 ? R() * 0.9 : 0.06);
  }
  // low coast on both sides of downtown
  for (let k = 0; k < SKN; k++) {
    const az = SK0 + k / 10;
    const coast = 0.12 + 0.08 * Math.sin(az * 0.7) + (hash(k >> 3, 7) < 0.3 ? 0.12 : 0);
    if (az > -26 && az < 40 && coast > far[k]) far[k] = coast;
  }
}

// Clouds: [azimuth°, elevation°, length°, rows]
const CLOUDS = [[-38, 10, 24, 2], [-24, 5.2, 16, 3], [-9, 7.6, 12, 2], [-1, 3.2, 14, 1], [6, 9.4, 26, 2], [17, 4.8, 17, 3], [29, 7.2, 13, 2], [44, 10.5, 28, 2], [52, 4.4, 16, 3]];

// ---- the world --------------------------------------------------------------

export function createWorld(hole) {
  // Long shadows of the palms, rasterised once into a grid (4 cells a metre).
  const SG = 4, B = hole.bounds, gw = ((B.x1 - B.x0) * SG) | 0, gh = ((B.z1 - B.z0) * SG) | 0;
  const grid = new Uint8Array(gw * gh);
  const sh = Math.hypot(SUN.x, SUN.z), sdx = -SUN.x / sh, sdz = -SUN.z / sh;
  function stamp(x, z, r, v) {
    const cx = (x - B.x0) * SG, cz = (z - B.z0) * SG, rr = r * SG;
    for (let j = Math.max(0, (cz - rr) | 0); j <= Math.min(gh - 1, (cz + rr) | 0); j++) {
      for (let i = Math.max(0, (cx - rr) | 0); i <= Math.min(gw - 1, (cx + rr) | 0); i++) {
        const dx = i - cx, dz = j - cz;
        if (dx * dx + dz * dz <= rr * rr && grid[j * gw + i] < v) grid[j * gw + i] = v;
      }
    }
  }
  for (const p of hole.palms) {
    const tan = Math.max(0.3, p.h / 40);
    for (let u = 0; u <= 1; u += 0.02) {
      const y = u * p.h, k = u * u * p.h;
      stamp(p.x + p.lx * k + (sdx * y) / tan, p.z + p.lz * k + (sdz * y) / tan, 0.2, 235 - 70 * u);
    }
    const tx = p.x + p.lx * p.h, tz = p.z + p.lz * p.h;
    for (let j = 0; j < p.n; j++) {
      const a = p.ph + (j * TAU) / p.n, ca = Math.cos(a), sa = Math.sin(a);
      for (let u = 0.15; u <= 1; u += 0.12) {
        const r = 3.2 * u, y = p.h + (0.5 * u - 1.7 * u * u) * 1.6;
        stamp(tx + ca * r + (sdx * y) / tan, tz + sa * r + (sdz * y) / tan, 0.38, 190);
      }
    }
  }

  for (const t of hole.trees) {
    const tan = Math.max(0.3, t.h / 40), ch = t.h - t.r * 0.6;
    for (let u = 0; u <= 1; u += 0.05) stamp(t.x + (sdx * ch * u) / tan, t.z + (sdz * ch * u) / tan, 0.25, 235 - 60 * u);
    for (const [dx, dy, dz, rr] of t.lumps) stamp(t.x + dx + (sdx * (ch + dy)) / tan, t.z + dz + (sdz * (ch + dy)) / tan, rr * 0.95, 215);
  }

  // Green slope dots: they drift downhill, so you can read the break.
  const dots = [];
  const g = hole.green;
  function spawn(d) {
    const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.95;
    const u = Math.cos(a) * r * g.rx, v = Math.sin(a) * r * g.rz;
    d.x = g.cx + u * g.c + v * g.s;
    d.z = g.cz - u * g.s + v * g.c;
    d.life = 1.5 + Math.random() * 2.5;
    return d;
  }
  for (let i = 0; i < 46; i++) dots.push(spawn({}));
  const sm = Math.hypot(hole.slope.x, hole.slope.z) || 1;

  const P = {}, Q = {};
  let sunX = -999, sunY = -999, beaconX = -1, beaconY = -1;

  function backdrop(cam, bg, types) {
    const { f, cx, cy, cp, sp } = cam;
    const hz = cam.horizon, hRow = clamp(Math.ceil(hz), 0, H);
    const headDeg = cam.heading / DEG;
    const sun = project(cam, cam.x + SUN.x * 1e5, cam.y + SUN.y * 1e5, cam.z + SUN.z * 1e5, P);
    sunX = sun ? P.x : -999;
    sunY = sun ? P.y : -999;

    // sky, brighter round the sun
    for (let y = 0; y < hRow; y++) {
      const u0 = (y + 0.5) / hz;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        let u = u0;
        const dx = x - sunX, dy = (y - sunY) * 1.3, d2 = dx * dx + dy * dy;
        if (d2 < 3600) { const k = 1 - Math.sqrt(d2) / 60; u += k * k * 0.32; }
        const ui = u >= 1 ? 255 : (u * 255) | 0;
        bg[i] = SKYG.t[ui] > bayer(x, y) ? SKYG.c1[ui] : SKYG.c0[ui];
        types[i] = 255;
      }
    }

    // the sun, with the old cut-out stripes on its lower half
    if (sun) {
      const R = 12;
      for (let y = Math.max(0, (sunY - R) | 0); y < Math.min(hRow, sunY + R + 1); y++) {
        const ry = y - sunY;
        if (ry > 2 && [4, 7, 9, 11].includes(Math.round(ry))) continue;
        for (let x = Math.max(0, (sunX - R) | 0); x <= Math.min(W - 1, sunX + R); x++) {
          const d = Math.hypot(x - sunX, ry);
          if (d > R) continue;
          bg[y * W + x] = d < R * 0.55 ? C.sun[2] : d < R * 0.84 ? C.sun[1] : C.sun[0];
        }
      }
    }

    // clouds, thin streaks lit from below
    for (const [az, el, len, rows] of CLOUDS) {
      const y0 = Math.round(hz - f * Math.tan(el * DEG));
      const xa = cx + f * Math.tan((az - len / 2 - headDeg) * DEG), xb = cx + f * Math.tan((az + len / 2 - headDeg) * DEG);
      if (xb < 0 || xa >= W || Math.abs(az - headDeg) > 70) continue;
      const near = Math.abs(az - SUN_AZ) < 16, span = xb - xa;
      for (let r = 0; r < rows; r++) {
        const y = y0 + r;
        if (y < 0 || y >= hRow) continue;
        // upper rows are shorter, so each streak tapers like a lens
        const inset = (rows - 1 - r) * 0.16 + (r === rows - 1 ? 0 : 0.05);
        const c = r === rows - 1 ? (near ? C.cloud[2] : C.cloud[1]) : C.cloud[0];
        for (let x = Math.max(0, xa | 0); x <= Math.min(W - 1, xb); x++) {
          const e = Math.min(x - xa, xb - x) / span - inset;
          if (e < 0 || (e < 0.12 && bayer(x, y) > e / 0.12)) continue;
          if (r < rows - 1 && hash(x >> 2, y + (az | 0)) < 0.12) continue;
          bg[y * W + x] = c;
        }
      }
    }

    // the city across the bay, standing on the horizon
    beaconX = -1;
    for (let x = 0; x < W; x++) {
      const az = headDeg + Math.atan((x + 0.5 - cx) / f) / DEG;
      const k = Math.round((az - SK0) * 10);
      if (k < 0 || k >= SKN) continue;
      const hp = far[k] * DEG * f;
      const top = Math.max(0, Math.round(hz - hp));
      for (let y = top; y < hRow; y++) {
        const ry = hRow - y;
        const lit = (k % 3 === 1) && (ry & 1) && ry > 2 && hash(k, ry) < 0.2;
        bg[y * W + x] = lit ? (hash(k, ry + 9) < 0.6 ? C.city[2] : C.city[3]) : C.city[0];
      }
      if (k === tallestB) { beaconX = x; beaconY = top - 1; }
    }

    // the ground, one row at a time
    const B0x = B.x0, B0z = B.z0;
    for (let y = hRow; y < H; y++) {
      const yy = y + 0.5 - cy, den = f * sp + yy * cp;
      if (den <= 1e-5) continue;
      const t = cam.y / den, D = t * (f * cp - yy * sp);
      const fog = D <= 70 ? 0 : Math.min(4, (Math.log(D / 70) / 2.4) * 4);
      const bx = cam.x + cam.fx * D, bz = cam.z + cam.fz * D, fine = D < 50;
      const wu = 1 - ((y - hz) * 1.15) / Math.max(10, hz);
      const wui = wu <= 0 ? 0 : wu >= 1 ? 255 : (wu * 255) | 0;
      for (let x = 0, i = y * W; x < W; x++, i++) {
        const L = (x + 0.5 - cx) * t, wx = bx + cam.rx * L, wz = bz + cam.rz * L;
        const s = hole.surf(wx, wz), bt = bayer(x, y);
        types[i] = s;
        if (s === WATER) {
          // the sky, mirrored, with ripples
          let ui = wui;
          if (fine || D < 140) ui = clamp(ui + (((hash((wx * 0.6) | 0, (wz * 2.2) | 0) * 22) | 0) - 11), 0, 255);
          bg[i] = WATERG.t[ui] > bt ? WATERG.c1[ui] : WATERG.c0[ui];
          continue;
        }
        let m;
        switch (s) {
          case FAIRWAY: m = Math.floor(wz / 7.5) & 1 ? M_FW2 : M_FW; break;
          case GREEN: m = (Math.floor((wx + wz) * 0.28) ^ Math.floor((wx - wz) * 0.28)) & 1 ? M_GR2 : M_GR; break;
          case ROUGH: m = fine && hash((wx * 3) | 0, (wz * 3) | 0) > 0.72 ? M_RO2 : M_RO; break;
          case SAND: m = fine && hash((wx * 5) | 0, (wz * 5) | 0) > 0.8 ? M_SA2 : M_SA; break;
          case OB: m = fine && hash((wx * 2) | 0, (wz * 2) | 0) > 0.6 ? M_OB2 : M_OB; break;
          case TEE: m = Math.floor(wz / 2) & 1 ? M_TE2 : M_TE; break;
          case FRINGE: m = M_FR; break;
          default: m = M_CU;
        }
        let lvl = (fog + bt) | 0;
        if (lvl > 4) lvl = 4;
        const gx = ((wx - B0x) * SG) | 0, gz = ((wz - B0z) * SG) | 0;
        let shade = 0;
        if (gx >= 0 && gx < gw && gz >= 0 && gz < gh) {
          const v = grid[gz * gw + gx];
          if (v && v > 110 + bt * 110) shade = 5;
        }
        bg[i] = RAMP[m][lvl + shade];
      }
    }
  }

  // Things that move without the camera moving: glints on the water, the
  // drifting slope dots, the light on top of the tallest tower.
  function overlays(buf, types, cam, t, dt, still) {
    const hz = cam.horizon;
    if (sunX > -50 && sunX < W + 50) {
      const frame = (t * 9) | 0;
      for (let y = Math.max(0, Math.ceil(hz)); y < H; y++) {
        const w = Math.min(46, 1.5 + (y - hz) * 0.5);
        for (let x = Math.max(0, (sunX - w) | 0); x <= Math.min(W - 1, sunX + w); x++) {
          if (types[y * W + x] !== WATER) continue;
          const edge = Math.abs(x - sunX) / w;
          if (hash(x * 7 + (still ? 0 : frame), y * 13 + (x >> 2)) > 0.8 + edge * 0.18) buf[y * W + x] = C.glint;
        }
      }
    }
    if (beaconX >= 0 && beaconY >= 0 && (still || t % 1.4 < 0.5)) plot(buf, beaconX, beaconY, C.city[4]);

    const gd = Math.hypot(g.cx - cam.x, g.cz - cam.z);
    if (gd < 70) {
      for (const d of dots) {
        if (!still) {
          d.x += (hole.slope.x / sm) * 0.55 * dt;
          d.z += (hole.slope.z / sm) * 0.55 * dt;
          d.life -= dt;
          if (d.life <= 0) spawn(d);
        }
        if (!project(cam, d.x, 0.01, d.z, Q)) continue;
        const x = Q.x | 0, y = Q.y | 0;
        if (x < 0 || x >= W || y < 0 || y >= H || types[y * W + x] !== GREEN) continue;
        if (d.life > 0.4 || bayer(x, y) < d.life / 0.4) buf[y * W + x] = C.dot;
      }
    }
  }

  function palm(buf, cam, p, t, still) {
    if (!project(cam, p.x, 0, p.z, P) || P.z < 2.5) return;
    const lv = fogLevel(P.z), trunk = P_TRUNK[lv], frond = P_FROND[lv], leaf = P_LEAF[lv];
    const thick0 = Math.min(24, Math.max(1, Math.round(0.34 * P.s))), rimRight = sunX > P.x;
    let ox = P.x, oy = P.y;
    for (let i = 1; i <= 6; i++) {
      const u = i / 6, k = u * u * p.h;
      if (!project(cam, p.x + p.lx * k, u * p.h, p.z + p.lz * k, Q)) return;
      const th = Math.max(1, Math.round(thick0 * (1 - u * 0.3)));
      line(buf, ox, oy, Q.x, Q.y, trunk, th);
      if (th >= 2 && lv < 2) {
        const o = rimRight ? th >> 1 : -((th - 1) >> 1);
        line(buf, ox + o, oy, Q.x + o, Q.y, P_RIM, 1);
      }
      ox = Q.x; oy = Q.y;
    }
    const tx = p.x + p.lx * p.h, tz = p.z + p.lz * p.h, ty = p.h;
    const sw = still ? 0 : Math.sin(t * 1.2 + p.ph);
    for (let j = 0; j < p.n; j++) {
      const a = p.ph + (j * TAU) / p.n, ca = Math.cos(a), sa = Math.sin(a);
      const len = 3.1 + 0.7 * Math.sin(j * 2.3 + p.ph);
      let fx = ox, fy = oy;
      for (let q = 1; q <= 5; q++) {
        const u = q / 5, r = len * u, drop = (0.5 * u - 1.7 * u * u) * len * 0.5;
        const w = sw * 0.28 * u * u * Math.cos(j + p.ph);
        if (!project(cam, tx + ca * r + w, ty + drop, tz + sa * r + w * 0.5, Q)) break;
        const th = Math.min(16, Math.max(1, Math.round(0.28 * Q.s * (1 - u * 0.55))));
        line(buf, fx, fy, Q.x, Q.y, frond, th);
        if (Q.s > 6 && q > 1) {
          const ll = Math.max(1, Math.round(0.5 * Q.s * (1 - u * 0.4)));
          line(buf, Q.x, Q.y, Q.x + (Q.x - fx) * 0.25, Q.y + ll, leaf, 1);
        }
        if (lv < 2 && q > 1 && q < 5 && sa > 0.2 && bayer(Q.x | 0, Q.y | 0) < 0.5) plot(buf, Q.x, Q.y - th, P_GLOW);
        fx = Q.x; fy = Q.y;
      }
    }
  }

  // A broad tree: a short trunk under a crown of overlapping lumps, shaded as
  // round masses lit from behind. Its seed keeps the leaf pattern still.
  function tree(buf, cam, tr, t, still) {
    if (!project(cam, tr.x, 0, tr.z, P) || P.z < 3) return;
    const lv = fogLevel(P.z), bx = P.x, by = P.y, ch = tr.h - tr.r * 0.6;
    if (project(cam, tr.x, ch, tr.z, Q)) line(buf, bx, by, Q.x, Q.y, T_BARK[lv], Math.max(1, Math.round(0.32 * P.s)));
    const sway = still ? 0 : Math.sin(t * 0.8 + tr.ph) * 0.06, seed = (tr.ph * 1000) | 0;
    for (const [dx, dy, dz, rr] of tr.lumps) {
      if (!project(cam, tr.x + dx + sway * (dy + tr.r), ch + dy, tr.z + dz, Q)) continue;
      const r = Math.min(90, rr * Q.s), cx = Q.x, cy = Q.y;
      if (r < 0.8) { plot(buf, cx, cy, T_DARK[lv]); continue; }
      let sx = sunX - cx, sy = -(sunY - cy);
      const sl = Math.hypot(sx, sy) || 1;
      sx /= sl; sy /= sl;
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const nx = (x + 0.5 - cx) / r, ny = (cy - y - 0.5) / r, d2 = nx * nx + ny * ny;
          if (d2 > 1) continue;
          const leaf = hash(((x - cx) >> 1) + seed, (y - cy) >> 1);
          let c = ny > 0.25 + leaf * 0.3 ? T_LIGHT[lv] : leaf < 0.35 ? T_DARK[lv] : T_MID[lv];
          if (lv < 2 && d2 > 0.62 && nx * sx + ny * sy > 0.55 && leaf > 0.3) c = P_RIM;
          buf[y * W + x] = c;
        }
      }
    }
  }

  // Everything that stands on the course, drawn far to near. extras are
  // [depth, draw] pairs for the golfer and the ball.
  function scenery(buf, cam, t, still, extras, flagT = t) {
    const depth = (x, z) => (x - cam.x) * cam.kx + (z - cam.z) * cam.kz;
    const items = [];
    for (const p of hole.palms) { const d = depth(p.x, p.z); if (d > 0.4 && d < 900) items.push([d, 0, p]); }
    for (const tr of hole.trees) { const d = depth(tr.x, tr.z); if (d > 0.4 && d < 900) items.push([d, 1, tr]); }
    items.push([depth(hole.pin.x, hole.pin.z), 2, null]);
    for (const [d, draw] of extras) items.push([d, 3, draw]);
    items.sort((a, b) => b[0] - a[0]);
    for (const [, k, o] of items) {
      if (k === 0) palm(buf, cam, o, t, still);
      else if (k === 1) tree(buf, cam, o, t, still);
      else if (k === 2) flag(buf, cam, flagT, still);
      else o();
    }
  }

  // The flag is drawn at least ~8 px tall so you can always find the pin.
  function flag(buf, cam, t, still) {
    const p = hole.pin;
    if (!project(cam, p.x, 0, p.z, P)) return;
    const s = P.s, k = Math.max(1, 8 / (2.3 * s)), ax = P.x, ay = P.y;
    if (s > 16) {
      const w = Math.max(1, Math.round(0.07 * s)), h = Math.max(1, Math.round(w * 0.4));
      for (let yy = -h; yy <= h; yy++) for (let xx = -w; xx <= w; xx++) if ((xx * xx) / (w * w) + (yy * yy) / (h * h) <= 1) plot(buf, ax + xx, ay + yy, C.cup);
    }
    const hpx = 2.3 * s * k, tx = ax, ty = ay - hpx;
    line(buf, ax, ay, tx, ty, C.pole, s > 40 ? 2 : 1);
    // the cloth flies with the wind, in screen space
    project(cam, p.x + hole.wind.x, 2.3, p.z + hole.wind.z, Q);
    let dx = Q.x - tx, dl = Math.abs(dx) || 1;
    dx = dx / dl;
    const fw = Math.max(3, 0.6 * s * k), fh = Math.max(2, 0.38 * s * k);
    const n = 5, pts = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), wave = still ? 0 : Math.sin(t * 7 - u * 4) * 0.12 * fh * u;
      pts.push([tx + dx * fw * u, ty + wave + u * 0.5, tx + dx * fw * u, ty + fh + wave - u * 0.5]);
    }
    for (let i = 0; i < n - 1; i++) {
      const [a, b, c, d] = pts[i], [e, f2, g2, h2] = pts[i + 1];
      const shadeIdx = !still && Math.sin(t * 7 - (i / (n - 1)) * 4) > 0.3 ? 0 : 1;
      tri(buf, a, b, e, f2, c, d, C.flag[shadeIdx]);
      tri(buf, c, d, e, f2, g2, h2, C.flag[shadeIdx]);
    }
  }

  function ball(buf, cam, b, trail) {
    for (let i = 0; i < trail.length; i += 3) {
      const tp = trail[i];
      if (!project(cam, tp.x, tp.y, tp.z, Q)) continue;
      if (bayer(Q.x | 0, Q.y | 0) < 0.25 + (i / trail.length) * 0.5) plot(buf, Q.x, Q.y, C.ball[0]);
    }
    if (project(cam, b.x, 0, b.z, P)) {
      const w = Math.max(1, Math.round(0.05 * P.s));
      for (let x = -w; x <= w; x++) shadePx(buf, P.x + x, P.y);
    }
    if (!project(cam, b.x, b.y + 0.025, b.z, P)) return;
    const r = 0.021 * P.s * 1.6;
    if (r < 1.2) {
      plot(buf, P.x, P.y, C.ball[1]);
      plot(buf, P.x + 1, P.y, C.ball[0]);
      if (b.y > 0.3) { plot(buf, P.x, P.y + 1, C.ball[0]); plot(buf, P.x + 1, P.y + 1, C.ball[0]); }
      return;
    }
    for (let y = -Math.ceil(r); y <= r; y++) {
      for (let x = -Math.ceil(r); x <= r; x++) {
        if (x * x + y * y > r * r) continue;
        plot(buf, P.x + x, P.y + y, x + y > r * 0.4 ? C.ball[0] : C.ball[1]);
      }
    }
  }

  // Putting: the line to the cup, evenly spaced from the ball, thinning at the end.
  function aim(buf, cam, bx, bz, heading, dist) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let n = 0;
    for (let d = 0.3; d <= dist; d += 0.3, n++) {
      const k = d / dist;
      if ((k > 0.55 && n % 2) || (k > 0.8 && n % 4)) continue;
      if (project(cam, bx + fx * d, 0.01, bz + fz * d, P)) plot(buf, Math.round(P.x - 0.5), Math.round(P.y - 0.5), C.aim);
    }
  }

  // Full shots: four dots along the line the ball leaves on, each with its
  // shadow on the ground, so you read the start line and the launch angle.
  function launch(buf, cam, bx, bz, k) {
    if (!k) return;
    for (let i = 1; i <= 4; i++) {
      const d = i * 1.15, x = bx + k.dx * d, y = 0.05 + k.dy * d, z = bz + k.dz * d;
      if (project(cam, x, 0, z, P)) shadePx(buf, Math.round(P.x - 0.5), Math.round(P.y - 0.5));
      if (!project(cam, x, y, z, P)) continue;
      const px = Math.round(P.x - 0.5), py = Math.round(P.y - 0.5);
      plot(buf, px, py, C.aim);
      if (i < 3) { plot(buf, px + 1, py, C.aim); plot(buf, px, py + 1, C.aim); plot(buf, px + 1, py + 1, C.aim); }
    }
  }

  return { backdrop, overlays, scenery, ball, aim, launch, sun: () => [sunX, sunY] };
}
