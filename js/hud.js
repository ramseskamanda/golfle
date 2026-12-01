// Type and the little map. Everything sits in the corners; the middle is for the hole.

import { text, textWidth } from './font.js';
import { col, UI, FLAG } from './palette.js';
import { SHANK_AT, MAX_POWER } from './physics.js';
import { OB, ROUGH, FAIRWAY, FRINGE, GREEN, SAND, WATER, TEE, CUT } from './course.js';
import { W, H, plot, line } from './world.js';

const T = col(UI.text), D = col(UI.dim), A = col(UI.accent), S = col(UI.shadow), F = col(FLAG[1]);
// a letter on each square, so the card reads without colour
const LETTER = { fairway: 'F', rough: 'R', sand: 'B', water: 'W', out: 'X', green: 'G', cup: '★' };
const DARKMARK = new Set(['rough', 'water', 'out']);
const MARK = { fairway: col('#5f9a3c'), rough: col('#7a5634'), sand: col('#e8c48c'), water: col('#4a63d8'), out: col('#d8404c'), green: col('#a2dc5e'), cup: col('#fff4e2') };
const OVER = col('#ff9a4a'), SHANK = col('#ff4b5c'), TRACK = col('#3a2147'), TRACK2 = col('#4c1f35');
const outlined = (buf, x0, y0, x1, y1, c) => { for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) line(buf, x0 + dx, y0 + dy, x1 + dx, y1 + dy, S); line(buf, x0, y0, x1, y1, c); };
const put = (buf, s, x, y, c = T, k = 1) => text(buf, W, H, s, x, y, c, S, k);
export const yards = (m) => Math.round(m * 1.0936);

const MAP_C = [];
MAP_C[OB] = col('#4b4730'); MAP_C[ROUGH] = col('#33502c'); MAP_C[FAIRWAY] = col('#5f8f3a'); MAP_C[FRINGE] = col('#79a944');
MAP_C[GREEN] = col('#93c955'); MAP_C[SAND] = col('#ecca94'); MAP_C[WATER] = col('#38306a'); MAP_C[TEE] = col('#6f9b43'); MAP_C[CUT] = col('#4f7a35');
const MAP_EDGE = col('#150a1e'), MAP_PALM = col('#1c2a20'), MAP_TREE = col('#14211a');

// 8×7 icons: help, stats, menu
const ICONS = {
  help: ['..XXXX..', '.XX..XX.', '.....XX.', '...XXX..', '...XX...', '........', '...XX...'],
  stats: ['......XX', '......XX', '...XX.XX', '...XX.XX', 'XX.XX.XX', 'XX.XX.XX', 'XX.XX.XX'],
  menu: ['XXXXXXXX', '........', '........', 'XXXXXXXX', '........', '........', 'XXXXXXXX'],
};
const ICON_ORDER = ['help', 'stats', 'menu'], BOX = 12;

export function createHud(hole) {
  const B = hole.bounds, MS = Math.max(5, Math.ceil((B.z1 - B.z0) / 86)), MW = Math.round((B.x1 - B.x0) / MS), MH = Math.round((B.z1 - B.z0) / MS);
  const map = new Uint32Array(MW * MH);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      map[y * MW + x] = MAP_C[hole.surf(B.x0 + (x + 0.5) * MS, B.z0 + (MH - 1 - y + 0.5) * MS)];
    }
  }
  for (const p of hole.palms) {
    const x = Math.round((p.x - B.x0) / MS), y = MH - 1 - Math.round((p.z - B.z0) / MS);
    if (x >= 0 && x < MW && y >= 0 && y < MH) map[y * MW + x] = MAP_PALM;
  }
  for (const t of hole.trees) {
    const cx = (t.x - B.x0) / MS, cy = MH - 1 - (t.z - B.z0) / MS, r = Math.max(0.7, t.r / MS);
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x >= 0 && x < MW && y >= 0 && y < MH && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r + 0.3) map[y * MW + x] = MAP_TREE;
    }
  }
  let mx0 = W - MW - 4;
  const my0 = 4;
  const toMap = (x, z) => [mx0 + (x - B.x0) / MS, my0 + MH - 1 - (z - B.z0) / MS];

  function minimap(buf, g, t) {
    mx0 = W - MW - 4;
    for (let y = -1; y <= MH; y++) {
      for (let x = -1; x <= MW; x++) {
        const o = (my0 + y) * W + mx0 + x;
        buf[o] = x < 0 || y < 0 || x === MW || y === MH ? MAP_EDGE : map[y * MW + x];
      }
    }
    const [px, py] = toMap(hole.pin.x, hole.pin.z);
    plot(buf, px, py, F); plot(buf, px, py - 1, F);
    const [bx, by] = toMap(g.ball.x, g.ball.z);
    if (g.state === 'aim' || g.state === 'back') {
      const fx = Math.sin(g.heading), fz = Math.cos(g.heading);
      for (let d = 6; d < Math.max(10, g.guide); d += 6) {
        const [x, y] = toMap(g.ball.x + fx * d, g.ball.z + fz * d);
        plot(buf, x, y, D);
      }
    }
    if (g.state !== 'aim' || t % 1 < 0.6) plot(buf, bx, by, T);
    if (g.flight) { const [x, y] = toMap(g.flight.x, g.flight.z); plot(buf, x, y, T); }
  }

  // the icon row sits left of the map
  const iconX = (i) => mx0 - 5 - (ICON_ORDER.length - i) * (BOX + 2);
  function icons(buf) {
    ICON_ORDER.forEach((name, i) => {
      const x0 = iconX(i), y0 = 4, g = ICONS[name];
      for (let y = 0; y < BOX; y++) for (let x = 0; x < BOX; x++) plot(buf, x0 + x, y0 + y, x === 0 || y === 0 || x === BOX - 1 || y === BOX - 1 ? D : S);
      for (let y = 0; y < 7; y++) for (let x = 0; x < 8; x++) if (g[y][x] === 'X') plot(buf, x0 + 2 + x, y0 + 3 + y, name === 'stats' ? A : T);
    });
  }
  const icon = (x, y) => {
    if (y < 2 || y > 4 + BOX + 2) return null;
    for (let i = 0; i < ICON_ORDER.length; i++) if (x >= iconX(i) - 2 && x <= iconX(i) + BOX + 1) return ICON_ORDER[i];
    return null;
  };

  function windArrow(buf, x, y, heading) {
    const a = Math.atan2(hole.wind.x, hole.wind.z) - heading, dx = Math.sin(a), dy = -Math.cos(a);
    const hx = Math.round(x + dx * 3), hy = Math.round(y + dy * 3);
    outlined(buf, Math.round(x - dx * 3), Math.round(y - dy * 3), hx, hy, T);
    outlined(buf, hx, hy, Math.round(hx - dx * 2 - dy * 2), Math.round(hy - dy * 2 + dx * 2), A);
    outlined(buf, hx, hy, Math.round(hx - dx * 2 + dy * 2), Math.round(hy - dy * 2 - dx * 2), A);
    line(buf, Math.round(x - dx * 3), Math.round(y - dy * 3), hx, hy, T);
  }

  function draw(buf, g, t) {
    const title = `GOLFLE #${hole.number}`;
    put(buf, title, 4, 4);
    put(buf, `PAR ${hole.par}`, 9 + textWidth(title), 4, D);
    put(buf, `${hole.yards} YDS`, 4, 12, D);
    let y = 20;
    if (hole.real) {
      // Sundays: where in the world this hole is, and who mapped it
      const room = Math.floor((iconX(0) - 10) / 4), name = hole.real.course;
      put(buf, `HOLE ${hole.real.ref}, ${hole.real.area}`, 4, y, A);
      put(buf, name.length > room ? `${name.slice(0, room - 1)}.` : name, 4, y + 8, A);
      put(buf, 'MAP (C) OPENSTREETMAP', 4, y + 16, D);
      y += 24;
    }
    put(buf, `SHOT ${g.strokes + (g.state === 'aim' || g.state === 'back' || g.state === 'down' ? 1 : 0)}`, 4, y, D);
    if (g.practice) put(buf, g.preview ? 'PREVIEW' : 'PRACTICE', 4, y + 8, D);
    minimap(buf, g, t);
    if (!g.card4share) icons(buf);

    // bottom left: where you are and the club in hand
    if (g.state === 'aim' || g.state === 'back') {
      put(buf, g.lieName, 4, g.putt ? H - 18 : H - 26, D);
      if (!g.putt) put(buf, `< ${g.shapeName} >`, 4, H - 18, g.shapeNow ? A : D);
      put(buf, g.putt ? `< ${g.clubName} >` : `< ${g.clubName} ${g.clubYards} Y >`, 4, H - 10, T);
    }

    // bottom right: the pin and the wind
    const pin = g.toPin < 25 && g.putt ? `${Math.max(1, Math.round(g.toPin * 3.281))} FT` : `${yards(g.toPin)} Y`;
    const ps = `PIN ${pin}`;
    put(buf, ps, W - 4 - textWidth(ps), H - 10, T);
    const ws = `${Math.round(Math.hypot(hole.wind.x, hole.wind.z) * 2.237)} MPH`;
    put(buf, ws, W - 4 - textWidth(ws), H - 18, D);
    windArrow(buf, W - 12 - textWidth(ws), H - 16, g.heading);

    // the swing: how hard, and what happens past full
    if (g.state === 'back') {
      const bw = 60, ow = g.putt ? 0 : 8, tw = bw + ow, bx = ((W - tw) / 2) | 0, by = W < 280 ? H - 38 : H - 9;
      for (let x = -1; x <= tw; x++) { plot(buf, bx + x, by - 1, S); plot(buf, bx + x, by + 3, S); }
      for (let y = -1; y <= 3; y++) { plot(buf, bx - 1, by + y, S); plot(buf, bx + tw, by + y, S); plot(buf, bx + bw, by + y, S); }
      const fill = g.power <= 1 ? g.power * bw : bw + ((g.power - 1) / (MAX_POWER - 1)) * ow;
      const shankX = bw + ((SHANK_AT - 1) / (MAX_POWER - 1)) * ow;
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < tw; x++) {
          if (x === bw) continue;
          const on = x < fill;
          plot(buf, bx + x, by + y, on ? (x < bw ? A : x < shankX ? OVER : SHANK) : x < bw ? TRACK : TRACK2);
        }
      }
      let ss, sc = T;
      if (g.putt) ss = `ROLL ${Math.round(g.guide * 3.281)} FT`;
      else if (g.power > SHANK_AT) { ss = 'SHANK'; sc = SHANK; }
      else if (g.power > 1) { ss = 'OVERSWING'; sc = OVER; }
      else ss = `${Math.round(g.power * 100)}%`;
      put(buf, ss, ((W - textWidth(ss)) / 2) | 0, by - 9, sc);
    } else if (g.hint && g.state === 'aim') {
      const hs = 'DRAG ↔ TO AIM · PULL ↓ TO SWING';
      // narrow screens: above the thumb; Sundays: below the longer course details
      const hy = W < 280 ? H - 64 : hole.real ? 76 : 30;
      put(buf, hs, ((W - textWidth(hs)) / 2) | 0, hy, T);
      const h2 = g.touch ? 'TAP THE SHAPE: DRAW, FADE, HIGH, STINGER' : 'HOLD A, D, W OR S: DRAW, FADE, HIGH, STINGER';
      put(buf, h2, ((W - textWidth(h2)) / 2) | 0, hy + 8, D);
    }

    if (g.state === 'holed') card(buf, g, t);
    if (g.card4share) { const u = 'RAMSESKAMANDA.GITHUB.IO/GOLFLE'; put(buf, u, ((W - textWidth(u)) / 2) | 0, H - 10, D); }
    if (g.msg) {
      const [big, small] = g.msg;
      if (big) put(buf, big, ((W - textWidth(big, 2)) / 2) | 0, 40, A, 2);
      if (small) put(buf, small, ((W - textWidth(small)) / 2) | 0, big ? 54 : 44, T);
    }
  }

  // The end of the round: the score, one square per shot, share and play again.
  const boxes = {};
  function card(buf, g, t) {
    const name = g.holedName || '';
    put(buf, name, ((W - textWidth(name, 2)) / 2) | 0, 36, A, 2);
    const d = g.strokes - hole.par, rel = d === 0 ? 'EVEN' : d > 0 ? `${d} OVER` : `${-d} UNDER`;
    const sub = `${g.strokes} ${g.strokes === 1 ? 'SHOT' : 'SHOTS'} · ${rel}${g.practice ? ' · PRACTICE' : ''}`;
    put(buf, sub, ((W - textWidth(sub)) / 2) | 0, 52, T);
    const n = g.card.length, sx = ((W - n * 10 + 2) / 2) | 0;
    for (let i = 0; i < n; i++) {
      const m = g.card[i], c = MARK[m], x0 = sx + i * 10;
      for (let y = -1; y <= 8; y++) for (let x = -1; x <= 8; x++) plot(buf, x0 + x, 61 + y, x < 0 || y < 0 || x > 7 || y > 7 ? S : c);
      text(buf, W, H, LETTER[m], x0 + 2, 62, DARKMARK.has(m) ? T : S);
    }
    let y = 78;
    if (g.practice && g.todayName && g.result) {
      const ts = `TODAY · ${g.todayName} · ${g.result.strokes}`;
      put(buf, ts, ((W - textWidth(ts)) / 2) | 0, y, D);
      y += 10;
    }
    const labels = g.card4share ? [] : g.result ? [['share', 'RESULTS'], ['again', 'PLAY AGAIN']] : [['again', 'PLAY AGAIN']];
    const widths = labels.map(([, l]) => textWidth(l) + 10), total = widths.reduce((a, b) => a + b, 0) + (labels.length - 1) * 8;
    let x = ((W - total) / 2) | 0;
    labels.forEach(([key, label], i) => {
      const w = widths[i], h = 13;
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const edge = xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1;
        plot(buf, x + xx, y + yy, edge ? (key === 'share' ? A : T) : S);
      }
      put(buf, label, x + 5, y + 4, key === 'share' ? A : T);
      boxes[key] = [x, y, x + w, y + h];
      x += w + 8;
    });
    if (g.toast && performance.now() - g.toast[1] < 1600) put(buf, g.toast[0], ((W - textWidth(g.toast[0])) / 2) | 0, y + 18, A);
  }
  const button = (x, y) => {
    for (const k in boxes) { const [a, b, c, d] = boxes[k]; if (x >= a - 3 && x <= c + 3 && y >= b - 3 && y <= d + 3) return k; }
    return null;
  };

  // what a tap at (x, y) changes, if anything: the club or the shot shape
  const zone = (x, y, g) => (x > 90 || g.putt ? (x < 60 && y > H - 12 ? 'club' : null) : y > H - 12 ? 'club' : y > H - 20 ? 'shape' : null);
  return { draw, zone, button, minimap, icon };
}
