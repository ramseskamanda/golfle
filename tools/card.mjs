// The README card: today's hole from the tee, drawn by the game's own
// renderer, as a small animated SVG. The first frame is one PNG; whatever
// moves (the golfer's idle, the flag, the glints on the water) becomes a strip
// of frames per region, stepped through with CSS. No dependencies.
//
//   node tools/card.mjs [--n 12] [--out golfle.svg] [--og og.png]

import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { holeOf, dayNumber, dateOf, TEE } from '../js/course.js';
import { CLUBS, LIE, calibrate, pickClub } from '../js/physics.js';
import { addressCamera, CX, CY } from '../js/camera.js';
import { createWorld, W, H } from '../js/world.js';
import { pose, drawGolfer, drawShadow, stance } from '../js/golfer.js';
import { createHud } from '../js/hud.js';
import { text, textWidth } from '../js/font.js';
import { col, UI } from '../js/palette.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const n = parseInt(args.n, 10) || dayNumber();
const SITE = 'https://ramseskamanda.github.io/golfle/';

// ---- set the scene: the tee, the club a caddie would pick, aimed down the line
calibrate();
const hole = await holeOf(n);
const world = createWorld(hole);
const hud = createHud(hole);
const toPin = Math.hypot(hole.pin.x, hole.pin.z);
const clubIdx = pickClub(toPin, TEE), club = CLUBS[clubIdx];
const aim = hole.aimPoint(0, 0, club.carry * LIE[TEE] + 15);
const heading = Math.atan2(aim.x, aim.z);
const cam = addressCamera(0, 0, heading, false);
const { f, r } = stance(club), fx = Math.sin(heading), fz = Math.cos(heading);
const stand = { x: -fx * f - fz * r, z: -fz * f + fx * r };

const bg = new Uint32Array(W * H), types = new Uint8Array(W * H);
world.backdrop(cam, bg, types);
const [sunX, sunY] = world.sun();
const sdx0 = sunX - CX + 40, sdy0 = -(sunY - CY), sl = Math.hypot(sdx0, sdy0) || 1;

const T = col(UI.text), D = col(UI.dim), A = col(UI.accent), S = col(UI.shadow);
const put = (buf, s, x, y, c) => text(buf, W, H, s, x, y, c, S);
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const day = dateOf(n), date = `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
const windMph = Math.round(Math.hypot(hole.wind.x, hole.wind.z) * 2.237);

// One loop: 7 s at 8 fps. The golfer's idle cycle is 7 s, the flag waves 8
// times and the tower light blinks 5 times, so the loop has no seam.
const FPS = 8, N = 56, LOOP = N / FPS;
function frame(i) {
  const t = i / FPS, buf = new Uint32Array(bg);
  world.overlays(buf, types, cam, t, 0, false);
  const cyc = t % 7;
  const g = {
    x: stand.x, z: stand.z, heading, club,
    s: cyc > 5.2 && cyc < 6.2 ? Math.sin((cyc - 5.2) * Math.PI * 2) * 0.05 : 0,
    look: cyc > 2.4 && cyc < 3.8 ? Math.sin(((cyc - 2.4) / 1.4) * Math.PI) : 0,
    breath: Math.sin((t * 2 * Math.PI) / 3.5) * 0.007,
  };
  const body = pose(g);
  drawShadow(buf, cam, body);
  const depth = (x, z) => (x - cam.x) * cam.kx + (z - cam.z) * cam.kz;
  world.scenery(buf, cam, t, true, [
    [depth(stand.x, stand.z), () => drawGolfer(buf, cam, body, [sdx0 / sl, sdy0 / sl])],
    [Math.min(depth(0, 0), depth(stand.x, stand.z)) - 0.05, () => world.ball(buf, cam, { x: 0, y: 0, z: 0 }, [])],
  ], (i / N) * ((16 * Math.PI) / 7));
  // the card's own type: what today is, and where to go
  const title = `GOLFLE #${n}`;
  put(buf, title, 4, 4, T);
  put(buf, `PAR ${hole.par}`, 9 + textWidth(title), 4, D);
  put(buf, `${hole.yards} YDS · ${windMph} MPH`, 4, 12, D);
  put(buf, date, 4, 20, D);
  if (hole.real) {
    put(buf, `SUNDAY: HOLE ${hole.real.ref}, ${hole.real.area}`, 4, 28, A);
    put(buf, hole.real.course, 4, 36, A);
    put(buf, 'MAP DATA (C) OPENSTREETMAP CONTRIBUTORS', 4, H - 10, D);
  }
  hud.minimap(buf, { state: 'card', ball: { x: 0, z: 0 }, heading, guide: 0 }, 0);
  const cta = "PLAY TODAY'S HOLE >";
  put(buf, cta, W - 4 - textWidth(cta), H - 10, A);
  return buf;
}
const frames = Array.from({ length: N }, (_, i) => frame(i));

// ---- what moves: changed 8×8 tiles, grouped into rectangles ------------------
const TS = 8, TW = W / TS, TH = Math.ceil(H / TS);
const hot = new Uint8Array(TW * TH);
for (let i = 1; i < N; i++) {
  for (let p = 0; p < W * H; p++) if (frames[i][p] !== frames[0][p]) hot[((p / W / TS) | 0) * TW + (((p % W) / TS) | 0)] = 1;
}
const seen = new Uint8Array(TW * TH), regions = [];
for (let k = 0; k < TW * TH; k++) {
  if (!hot[k] || seen[k]) continue;
  let x0 = TW, y0 = TH, x1 = 0, y1 = 0;
  const stack = [k];
  seen[k] = 1;
  while (stack.length) {
    const q = stack.pop(), tx = q % TW, ty = (q / TW) | 0;
    x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const nx = tx + dx, ny = ty + dy, nk = ny * TW + nx;
      if (nx >= 0 && nx < TW && ny >= 0 && ny < TH && hot[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
    }
  }
  regions.push({ x: x0 * TS, y: y0 * TS, w: Math.min(W, (x1 + 1) * TS) - x0 * TS, h: Math.min(H, (y1 + 1) * TS) - y0 * TS });
}

// ---- PNG: indexed when there are 256 colours or fewer --------------------------
function chunk(type, data) {
  const len = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type, 'ascii'), data]), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
function png(w, h, px) {
  const pal = new Map();
  for (const c of px) { if (!pal.has(c)) pal.set(c, pal.size); if (pal.size > 256) break; }
  const indexed = pal.size <= 256, bpp = indexed ? 1 : 3, raw = Buffer.alloc(h * (w * bpp + 1));
  for (let y = 0, o = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++) {
      const c = px[y * w + x];
      if (indexed) raw[o++] = pal.get(c);
      else { raw[o++] = c & 255; raw[o++] = (c >>> 8) & 255; raw[o++] = (c >>> 16) & 255; }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = indexed ? 3 : 2;
  const parts = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  if (indexed) {
    const plte = Buffer.alloc(pal.size * 3);
    for (const [c, i] of pal) { plte[i * 3] = c & 255; plte[i * 3 + 1] = (c >>> 8) & 255; plte[i * 3 + 2] = (c >>> 16) & 255; }
    parts.push(chunk('PLTE', plte));
  }
  parts.push(chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
const uri = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

// ---- the SVG -------------------------------------------------------------------
const strips = regions.map((rg) => {
  const sheet = new Uint32Array(rg.w * N * rg.h);
  for (let i = 0; i < N; i++) {
    for (let y = 0; y < rg.h; y++) for (let x = 0; x < rg.w; x++) sheet[y * rg.w * N + i * rg.w + x] = frames[i][(rg.y + y) * W + rg.x + x];
  }
  return { ...rg, png: png(rg.w * N, rg.h, sheet) };
});
const base = png(W, H, frames[0]);
const longDate = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const where = hole.real ? `: a real hole, ${hole.real.course.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())} hole ${hole.real.ref} (map data © OpenStreetMap contributors)` : ' at sunset in Miami';
const alt = `Golfle #${n}, ${longDate}: today's hole is a ${hole.yards}-yard par ${hole.par}${where}. Play it at ${SITE}`;
const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 3}" height="${H * 3}" role="img" aria-label="${alt}">`,
  `<title>${alt}</title>`,
  `<style>image{image-rendering:pixelated;image-rendering:crisp-edges}`,
  ...strips.map((s, i) => `.r${i}{animation:r${i} ${LOOP}s steps(${N}) infinite}@keyframes r${i}{to{transform:translateX(-${s.w * N}px)}}`),
  `@media (prefers-reduced-motion:reduce){[class]{animation:none}}</style>`,
  `<image width="${W}" height="${H}" href="${uri(base)}"/>`,
  ...strips.map((s, i) => `<svg x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}"><image class="r${i}" width="${s.w * N}" height="${s.h}" href="${uri(s.png)}"/></svg>`),
  `</svg>`,
].join('');

const out = args.out || 'golfle.svg';
writeFileSync(out, svg);
console.log(`${out}: Golfle #${n} (par ${hole.par}, ${hole.yards} y), ${(svg.length / 1024).toFixed(1)} KB, base ${(base.length / 1024).toFixed(1)} KB, ${strips.length} moving regions (${strips.map((s) => `${s.w}×${s.h}: ${(s.png.length / 1024).toFixed(1)} KB`).join(', ')})`);

// A still for link previews (og:image), 4× in whole pixels.
if (args.og) {
  const k = 4, big = new Uint32Array(W * k * H * k);
  for (let y = 0; y < H * k; y++) for (let x = 0; x < W * k; x++) big[y * W * k + x] = frames[0][((y / k) | 0) * W + ((x / k) | 0)];
  const og = png(W * k, H * k, big);
  writeFileSync(args.og, og);
  console.log(`${args.og}: ${W * k}×${H * k}, ${(og.length / 1024).toFixed(1)} KB`);
}
