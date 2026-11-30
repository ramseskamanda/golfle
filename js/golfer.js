// The golfer: a small 3D body of capsules, posed from keyframes, projected
// with the same camera as the world and lit from behind by the sunset. Being
// 3D underneath is what lets the swing follow your finger continuously.

import { project } from './camera.js';
import { hex, pack, col, BODY, OUTLINE, SHAFT, GRIP } from './palette.js';
import { bayer, clamp } from './math.js';
import { W, H, SUN, shadePx } from './world.js';

const MATS = ['skin', 'hair', 'shirt', 'shorts', 'cap', 'shoe', 'glove', 'head'];
const [SKIN, HAIR, SHIRT, SHORTS, CAP, SHOE, GLOVE, HEAD] = MATS.map((_, i) => i);
const TONES = MATS.map((m) => BODY[m].map(col));
const C_OUT = col(OUTLINE), C_SHAFT = col(SHAFT), C_GRIP = col(GRIP);
const LINE = 100; // material id for 1-px lines (no outline round them)

// Keyframes in the golfer's own frame: F toward the target, U up, R toward
// the ball. s runs from −1 (finish) through 0 (address, impact) to 1 (top).
const HANDS = [
  [0.1, 1.62, -0.12], [0.34, 1.45, 0.04], [0.44, 1.1, 0.24], [0.3, 0.82, 0.3],
  [0.04, 0.78, 0.3],
  [-0.3, 0.86, 0.3], [-0.44, 1.18, 0.22], [-0.34, 1.46, 0.06], [-0.16, 1.6, -0.02],
];
const SHAFT_DIR = [
  [-0.55, -0.25, -0.8], [0.05, 0.55, -0.83], [0.3, 0.95, -0.05], [0.9, -0.3, 0.3],
  null, // address: pointed at the ball, worked out per club
  [-0.95, -0.05, 0.3], [-0.2, 0.97, 0.1], [0.35, 0.85, -0.4], [0.9, 0.05, -0.43],
];
const TURN = [-1.95, -1.6, -1.15, -0.5, 0, 0.55, 0.95, 1.25, 1.45];
const TILT = [0.15, 0.25, 0.42, 0.58, 0.64, 0.64, 0.64, 0.64, 0.64];
const SHIFT = [0.1, 0.09, 0.07, 0.04, 0, -0.02, -0.03, -0.03, -0.03];

// Catmull-Rom through keyframes spaced 0.25 apart in s.
function key(table, s) {
  const p = (clamp(s, -1, 1) + 1) * 4, i = Math.min(7, Math.floor(p)), t = p - i;
  const at = (k) => table[clamp(k, 0, 8)];
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  if (typeof b === 'number') return f(a, b, c, d);
  return [0, 1, 2].map((k) => f(a[k], b[k], c[k], d[k]));
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));
const norm = (a) => mul(a, 1 / (len(a) || 1));
const mixv = (a, b, t) => add(a, mul(sub(b, a), t));

const ADDRESS = HANDS[4], PUTT_HANDS = [0.02, 0.8, 0.24];

// The set-up for a club: the longer the club, the wider the stance and the
// further forward the ball (off the lead heel with the driver, central with
// a wedge). f and r place the ball in the golfer's frame; the club head sits
// just behind it, on the side away from the target.
export function stance(club) {
  const h = club.putt ? PUTT_HANDS : ADDRESS;
  const f = club.putt ? 0.04 : clamp((club.len - 0.9) * 0.55, 0, 0.13);
  const back = f - 0.045 - h[0], up = h[1] - 0.03;
  const r = h[2] + Math.sqrt(Math.max(0.01, club.len * club.len - up * up - back * back));
  const half = club.putt ? 0.15 : 0.15 + 0.4 * Math.max(0, club.len - 0.89);
  return { f, r, half };
}

// g: { x, z, heading, s, club, look, breath }. Returns capsules and lines in world space.
export function pose(g) {
  const club = g.club, s = g.s, st0 = stance(club);
  const fx = Math.sin(g.heading), fz = Math.cos(g.heading), rx = fz, rz = -fx;
  const Wd = (v) => [g.x + fx * v[0] + rx * v[2], v[1], g.z + fz * v[0] + rz * v[2]];
  const clubAt = [st0.f - 0.045, 0.03, st0.r];

  let hands, dir, turn, tilt, shift;
  if (club.putt) {
    const b = clamp(s, -1, 1);
    hands = [PUTT_HANDS[0] - 0.26 * b, PUTT_HANDS[1] + 0.05 * b * b, PUTT_HANDS[2]];
    dir = norm(sub(clubAt, PUTT_HANDS));
    turn = 0.22 * b; tilt = 0.74; shift = 0;
  } else {
    hands = key(HANDS, s);
    const aimed = norm(sub(clubAt, ADDRESS));
    dir = norm(key(SHAFT_DIR.map((d) => d || aimed), s));
    turn = key(TURN, s); tilt = key(TILT, s); shift = key(SHIFT, s);
  }
  const fin = s < 0 && !club.putt ? -s : 0, back = s > 0 && !club.putt ? s : 0;

  // hips back, legs nearly straight, spine tilted from the hips, arms hanging
  const P = [shift, 0.95, -0.1];
  const ct = Math.cos(tilt), st = Math.sin(tilt), sp = [0, ct, st];
  const S = [P[0], P[1] + 0.47 * ct + g.breath, P[2] + 0.47 * st];
  const axis = [Math.cos(turn), -st * Math.sin(turn), ct * Math.sin(turn)];
  // with the long clubs the spine leans away from the target: lead shoulder higher
  const lean = club.putt ? 0 : 0.012 + 0.12 * Math.max(0, club.len - 0.92);
  const SL = add(add(S, mul(axis, 0.18)), [0, lean, 0]), SR = add(add(S, mul(axis, -0.18)), [0, -lean, 0]);
  const ht = turn * (turn > 0 ? 0.42 : 0.62), hax = [Math.cos(ht), 0, Math.sin(ht)];
  const HL = add(P, mul(hax, 0.11)), HR = add(P, mul(hax, -0.11));

  // legs: the trail heel comes up and the knee folds in at the finish
  const w = st0.half;
  const FLh = [w, 0.05, -0.06], FLt = [w + 0.06, 0.05, 0.11];
  const FRh = [-w + fin * 0.05, 0.05 + fin * 0.14, -0.04], FRt = [-w + 0.01, 0.05, 0.11];
  const KL = [w - 0.03 + fin * 0.03, 0.5, 0.06 + back * 0.07];
  const KR = [-w + 0.04 + fin * 0.22, 0.5 - fin * 0.05, 0.06 + fin * 0.05];
  const AL = add(FLh, [0.01, 0.07, 0.04]), AR = add(FRh, [0.01, 0.07, 0.04]);

  // head: chin up, eyes on the ball; still through impact, then it turns to
  // follow the shot. fwd is where the face points, up the crown of the head.
  const look = Math.max(g.look, fin > 0.3 ? (fin - 0.3) / 0.7 : 0);
  const Hc = add(add(S, mul(sp, 0.12)), [0, 0.115, 0]);
  const fwd = norm(mixv([0, -0.68, 0.73], [0.86, 0.05, 0.5], look));
  const up = norm(sub([0, 1, 0], mul(fwd, fwd[1])));
  const side = norm(cross(up, fwd));

  // arms: elbows bend outward when the hands come in close
  const lead = add(hands, mul(dir, -0.035)), trail = add(hands, mul(dir, 0.05));
  function elbow(sh, hd) {
    const d = sub(hd, sh), L = len(d), mid = add(sh, mul(d, 0.5));
    if (L >= 0.6) return mid;
    let o = sub(mid, S);
    o = norm(sub(o, mul(d, dot(o, d) / (L * L))));
    return add(mid, mul(o, Math.sqrt(0.09 - (L * L) / 4)));
  }
  const EL = elbow(SL, lead), ER = elbow(SR, trail);
  const head = add(hands, mul(dir, club.len));

  const caps = [], lines = [];
  const C = (a, b, r, m) => caps.push([Wd(a), Wd(b), r, m]);
  const L = (a, b, c) => lines.push([Wd(a), Wd(b), c]);
  const at = (f, u, sd = 0) => add(Hc, add(add(mul(fwd, f), mul(up, u)), mul(side, sd)));

  // body
  C(HL, mixv(HL, KL, 0.8), 0.09, SHORTS); C(mixv(HL, KL, 0.8), KL, 0.064, SKIN); C(KL, AL, 0.058, SKIN); C(FLh, FLt, 0.052, SHOE);
  C(HR, mixv(HR, KR, 0.8), 0.09, SHORTS); C(mixv(HR, KR, 0.8), KR, 0.064, SKIN); C(KR, AR, 0.058, SKIN); C(FRh, FRt, 0.052, SHOE);
  C(HL, HR, 0.118, SHORTS);
  C(add(P, mul(sp, 0.1)), S, 0.155, SHIRT);
  C(SL, SR, 0.088, SHIRT);
  // neck, then the head: short dark hair under a cap worn straight, peak forward
  C(add(S, mul(sp, 0.04)), at(0, -0.06), 0.055, SKIN);
  C(at(-0.055, -0.035), at(-0.04, -0.035), 0.07, HAIR);
  C(at(0, -0.03), at(0.03, -0.03), 0.092, SKIN);
  C(at(-0.03, 0.035), at(0.025, 0.035), 0.1, CAP);
  for (const k of [-1, 1]) C(at(0.085, 0.012, k * 0.045), at(0.19, -0.01, k * 0.03), 0.021, CAP);
  // arms, short sleeves
  C(SL, mixv(SL, EL, 0.55), 0.062, SHIRT); C(mixv(SL, EL, 0.55), EL, 0.047, SKIN); C(EL, lead, 0.043, SKIN);
  C(SR, mixv(SR, ER, 0.55), 0.062, SHIRT); C(mixv(SR, ER, 0.55), ER, 0.047, SKIN); C(ER, trail, 0.043, SKIN);
  C(lead, lead, 0.048, GLOVE); C(trail, trail, 0.046, SKIN);
  // club
  L(add(hands, mul(dir, -0.06)), add(hands, mul(dir, 0.24)), C_GRIP);
  L(add(hands, mul(dir, 0.24)), head, C_SHAFT);
  C(head, add(head, mul(dir, 0.01)), club.head, HEAD);

  return { caps, lines, head: Wd(head) };
}

// Scratch buffers for the golfer's own pixels.
const BW = 200, BH = 180;
const zb = new Float32Array(BW * BH), mb = new Int16Array(BW * BH), tb = new Uint8Array(BW * BH);
const A = {}, B = {};

export function drawGolfer(buf, cam, body, sunScreen) {
  const proj = [];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [a, b, r, m] of body.caps) {
    if (!project(cam, a[0], a[1], a[2], A) || !project(cam, b[0], b[1], b[2], B)) continue;
    const ra = r * A.s, rb = r * B.s;
    proj.push([A.x, A.y, A.z, ra, B.x, B.y, B.z, rb, r, m]);
    x0 = Math.min(x0, A.x - ra, B.x - rb); x1 = Math.max(x1, A.x + ra, B.x + rb);
    y0 = Math.min(y0, A.y - ra, B.y - rb); y1 = Math.max(y1, A.y + ra, B.y + rb);
  }
  for (const [a, b] of body.lines) {
    for (const p of [a, b]) if (project(cam, p[0], p[1], p[2], A)) { x0 = Math.min(x0, A.x); x1 = Math.max(x1, A.x); y0 = Math.min(y0, A.y); y1 = Math.max(y1, A.y); }
  }
  const ox = Math.max(0, Math.floor(x0) - 2), oy = Math.max(0, Math.floor(y0) - 2);
  const bw = Math.min(BW, Math.min(W, Math.ceil(x1) + 3) - ox), bh = Math.min(BH, Math.min(H, Math.ceil(y1) + 3) - oy);
  if (bw <= 0 || bh <= 0) return;
  zb.fill(1e9, 0, BW * bh);
  mb.fill(-1, 0, BW * bh);

  const [sdx, sdy] = sunScreen;
  for (const [ax, ay, az, ra, bx, by, bz, rb, rw, m] of proj) {
    const ex = bx - ax, ey = by - ay, ll = ex * ex + ey * ey || 1e-9;
    const xa = Math.max(ox, Math.floor(Math.min(ax - ra, bx - rb))), xb = Math.min(ox + bw - 1, Math.ceil(Math.max(ax + ra, bx + rb)));
    const ya = Math.max(oy, Math.floor(Math.min(ay - ra, by - rb))), yb = Math.min(oy + bh - 1, Math.ceil(Math.max(ay + ra, by + rb)));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const px = x + 0.5, py = y + 0.5;
        let t = ((px - ax) * ex + (py - ay) * ey) / ll;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = ax + ex * t, cy = ay + ey * t, r = ra + (rb - ra) * t;
        const dx = px - cx, dy = py - cy, d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        const nz = -Math.sqrt(1 - d2 / (r * r)), z = az + (bz - az) * t + nz * rw;
        const i = (y - oy) * BW + (x - ox);
        if (z >= zb[i]) continue;
        zb[i] = z;
        mb[i] = m;
        // backlit: silhouette edges facing the sun glow, tops catch the sky
        const nx = dx / r, ny = -dy / r, edge = 1 + nz, toward = nx * sdx + ny * sdy, bt = bayer(x, y) * 0.06 - 0.03;
        tb[i] = edge > 0.64 && toward > 0.25 ? 2 : ny + bt > 0.3 || (edge > 0.7 && toward > -0.1) ? 1 : 0;
      }
    }
  }
  // the club: grip and shaft as 1-px lines, depth tested against the body
  for (const [a, b, c] of body.lines) {
    if (!project(cam, a[0], a[1], a[2], A) || !project(cam, b[0], b[1], b[2], B)) continue;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(B.x - A.x), Math.abs(B.y - A.y))));
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = Math.floor(A.x + (B.x - A.x) * t), y = Math.floor(A.y + (B.y - A.y) * t);
      if (x < ox || x >= ox + bw || y < oy || y >= oy + bh) continue;
      const i = (y - oy) * BW + (x - ox), z = A.z + (B.z - A.z) * t;
      if (z >= zb[i]) continue;
      zb[i] = z; mb[i] = LINE; tb[i] = c === C_SHAFT ? 1 : 0;
    }
  }
  // composite, with a dark outline round the body
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = y * BW + x, m = mb[i], o = (oy + y) * W + ox + x;
      if (m === LINE) buf[o] = tb[i] ? C_SHAFT : C_GRIP;
      else if (m >= 0) buf[o] = TONES[m][tb[i]];
      else {
        const n = (x > 0 && mb[i - 1] >= 0 && mb[i - 1] !== LINE) || (x < bw - 1 && mb[i + 1] >= 0 && mb[i + 1] !== LINE) ||
          (y > 0 && mb[i - BW] >= 0 && mb[i - BW] !== LINE) || (y < bh - 1 && mb[i + BW] >= 0 && mb[i + BW] !== LINE);
        if (n) buf[o] = C_OUT;
      }
    }
  }
}

// The long sunset shadow, cast toward the camera.
let mask = new Uint8Array(0);
export function drawShadow(buf, cam, body) {
  if (mask.length !== W * H) mask = new Uint8Array(W * H);
  const sh = Math.hypot(SUN.x, SUN.z), sdx = -SUN.x / sh, sdz = -SUN.z / sh, tan = 0.36;
  const onGround = (p) => [p[0] + (sdx * p[1]) / tan, 0, p[2] + (sdz * p[1]) / tan];
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (const [a, b, r] of body.caps) {
    if (!project(cam, ...onGround(a), A) || !project(cam, ...onGround(b), B)) continue;
    const ra = Math.max(0.6, r * A.s * 0.9), rb = Math.max(0.6, r * B.s * 0.9);
    const ex = B.x - A.x, ey = B.y - A.y, ll = ex * ex + ey * ey || 1e-9;
    const xa = Math.max(0, Math.floor(Math.min(A.x - ra, B.x - rb))), xb = Math.min(W - 1, Math.ceil(Math.max(A.x + ra, B.x + rb)));
    const ya = Math.max(0, Math.floor(Math.min(A.y - ra, B.y - rb))), yb = Math.min(H - 1, Math.ceil(Math.max(A.y + ra, B.y + rb)));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        let t = ((x + 0.5 - A.x) * ex + (y + 0.5 - A.y) * ey) / ll;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x + 0.5 - A.x - ex * t, dy = y + 0.5 - A.y - ey * t, r = ra + (rb - ra) * t;
        if (dx * dx + dy * dy < r * r) mask[y * W + x] = 1;
      }
    }
    x0 = Math.min(x0, xa); x1 = Math.max(x1, xb); y0 = Math.min(y0, ya); y1 = Math.max(y1, yb);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (mask[i]) { mask[i] = 0; shadePx(buf, x, y); }
    }
  }
}
