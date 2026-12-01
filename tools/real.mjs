// Imports real golf holes from OpenStreetMap for Golfle's Sundays.
//
//   node tools/real.mjs [--areas MIAMI,LONDON] [--per-course 2] [--max 160]
//   node tools/real.mjs --from saved.json   (write the files from a saved run)
//
// It saves after every area, and skips areas the index already has, so an
// interrupted run can simply be started again when the servers are quieter.
//
// For each area it finds golf courses with at least nine mapped holes, fetches
// their tees, fairways, greens, bunkers, water and trees, and converts the best
// few holes into Golfle's format: local metres, turned so the hole plays into
// the sunset, simplified and stored in decimetres. Results go to
// js/real/: a small index (course, hole, par, yards) and one file per hole, so a
// Sunday downloads only its own. Existing entries are kept in place and new
// ones appended, so a past Sunday always keeps its hole.
//
// Map data © OpenStreetMap contributors, available under the Open Database
// Licence (ODbL): https://www.openstreetmap.org/copyright

import { writeFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dayNumber, isSunday } from '../js/course.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const PER_COURSE = +args['per-course'] || 2, MAX = +args.max || 160;
const DIR = new URL('../js/real/', import.meta.url), INDEX = new URL('index.js', DIR);

// Areas to look in: [label, latitude, longitude]. Each searches about 70 km across.
const AREAS = [
  ['MIAMI', 25.76, -80.25], ['NEW YORK', 40.75, -73.9], ['CHICAGO', 41.88, -87.75], ['LOS ANGELES', 34.05, -118.3],
  ['SAN FRANCISCO', 37.7, -122.3], ['SEATTLE', 47.6, -122.3], ['AUSTIN', 30.3, -97.75], ['DENVER', 39.74, -105.0],
  ['TORONTO', 43.7, -79.4], ['LONDON', 51.5, -0.12], ['DUBLIN', 53.35, -6.26], ['EDINBURGH', 55.95, -3.2],
  ['PARIS', 48.86, 2.35], ['AMSTERDAM', 52.37, 4.9], ['BRUSSELS', 50.85, 4.35], ['BERLIN', 52.52, 13.4],
  ['STOCKHOLM', 59.33, 18.07], ['COPENHAGEN', 55.68, 12.57], ['MADRID', 40.42, -3.7], ['SYDNEY', -33.87, 151.1],
  ['MELBOURNE', -37.81, 144.96], ['AUCKLAND', -36.85, 174.76], ['CAPE TOWN', -33.95, 18.5], ['DUBAI', 25.1, 55.2],
  ['TOKYO', 35.68, 139.69], ['SINGAPORE', 1.35, 103.82],
];
// Championship venues and famous clubs we leave alone, whatever their tags say.
const AVOID = /trump|doral|augusta|pebble beach|olympic club|riviera|medinah|bethpage|torrey pines|winged foot|shinnecock|merion|oakmont|st\.? andrews|muirfield|wentworth|sunningdale|royal melbourne|kingston heath|valderrama|golf national|kasumigaseki|national golf links|tpc |sawgrass|pinehurst|carnoustie|portmarnock|royal dublin|the k club/i;

const ENDPOINTS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const mid = (b) => ({ lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function overpass(q) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'golfle-importer/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(q)}` });
      if (res.ok) return (await res.json()).elements;
      console.error(`  ${new URL(url).host}: HTTP ${res.status}`);
    } catch (e) { console.error(`  ${new URL(url).host}: ${e.message}`); }
    await wait(4000 * (attempt + 1));
  }
  throw new Error('Overpass did not answer');
}

// ---- geometry -------------------------------------------------------------------

const ring = (pts) => (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1] ? pts.slice(0, -1) : pts);
function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const ex = b[0] - a[0], ez = b[1] - a[1], l = ex * ex + ez * ez;
  let t = l ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / l : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ez * t);
}
const lineDist = (p, line) => Math.min(...line.slice(1).map((b, i) => segDist(p, line[i], b)));
const centroid = (poly) => poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
const area = (poly) => Math.abs(poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  let best = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i], pts[0], pts.at(-1)); if (d > best) { best = d; at = i; } }
  if (best <= tol) return [pts[0], pts.at(-1)];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}
// Clip a polygon to an axis-aligned box [x0, z0, x1, z1] (Sutherland–Hodgman).
function clip(pts, [x0, z0, x1, z1]) {
  const edges = [[(p) => p[0] >= x0, (a, b) => { const t = (x0 - a[0]) / (b[0] - a[0]); return [x0, a[1] + (b[1] - a[1]) * t]; }],
    [(p) => p[0] <= x1, (a, b) => { const t = (x1 - a[0]) / (b[0] - a[0]); return [x1, a[1] + (b[1] - a[1]) * t]; }],
    [(p) => p[1] >= z0, (a, b) => { const t = (z0 - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, z0]; }],
    [(p) => p[1] <= z1, (a, b) => { const t = (z1 - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, z1]; }]];
  let out = pts;
  for (const [ins, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[(i + src.length - 1) % src.length], b = src[i];
      if (ins(b)) { if (!ins(a)) out.push(cut(a, b)); out.push(b); } else if (ins(a)) out.push(cut(a, b));
    }
    if (!out.length) return out;
  }
  return out;
}

// A relation's outer rings: stitch member ways end to end.
function outerRings(el) {
  const parts = el.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry.map((g) => [g.lon, g.lat]));
  const rings = [];
  while (parts.length) {
    let r = parts.shift();
    for (let grew = true; grew && !(r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]);) {
      grew = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], end = r.at(-1);
        if (p[0][0] === end[0] && p[0][1] === end[1]) { r = r.concat(p.slice(1)); parts.splice(i, 1); grew = true; break; }
        if (p.at(-1)[0] === end[0] && p.at(-1)[1] === end[1]) { r = r.concat(p.slice(0, -1).reverse()); parts.splice(i, 1); grew = true; break; }
      }
    }
    if (r.length > 3) rings.push(r);
  }
  return rings;
}
const polygonsOf = (el) => (el.type === 'way' && el.geometry ? [el.geometry.map((g) => [g.lon, g.lat])] : el.type === 'relation' ? outerRings(el) : []);

// A course or area name the pixel font can draw.
function fontName(s) {
  if (!s) return '';
  const t = s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' AND ').toUpperCase().replace(/[^A-Z0-9 .'\-]/g, ' ').replace(/\s+/g, ' ').trim();
  // a bare 'WEST' or 'BLUE COURSE' from a multi-course club says nothing on screen
  if (/^(THE )?(EAST|WEST|NORTH|SOUTH|BLUE|RED|GOLD|GREEN|WHITE|BLACK|OLD|NEW|LAKES?|CHAMPIONSHIP|EXECUTIVE|PAR 3|SHORT)( COURSE| NINE| 9)?$/.test(t)) return '';
  return t.length >= 6 && t.length <= 34 ? t : '';
}

// ---- one course: its holes in Golfle's format ---------------------------------------

function convertCourse(course, elements, label) {
  const lat0 = course.center.lat, lon0 = course.center.lon, kx = 111320 * Math.cos((lat0 * Math.PI) / 180), kz = 110540;
  const P = ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * kz];
  const feats = { green: [], tee: [], fairway: [], bunker: [], water: [], wood: [], tree: [], pin: [], hole: [] };
  for (const el of elements) {
    const t = el.tags || {};
    if (t.golf === 'hole' && el.type === 'way' && el.geometry && t.par) { feats.hole.push({ id: el.id, line: el.geometry.map((g) => P([g.lon, g.lat])), par: +t.par, ref: t.ref || '' }); continue; }
    if (t.golf === 'pin' && el.type === 'node') { feats.pin.push(P([el.lon, el.lat])); continue; }
    if (t.natural === 'tree' && el.type === 'node') { feats.tree.push(P([el.lon, el.lat])); continue; }
    const kind = t.golf === 'green' ? 'green' : t.golf === 'tee' ? 'tee' : t.golf === 'fairway' ? 'fairway' : t.golf === 'bunker' ? 'bunker'
      : t.golf === 'water_hazard' || t.golf === 'lateral_water_hazard' || t.natural === 'water' || t.water ? 'water'
      : t.natural === 'wood' || t.landuse === 'forest' ? 'wood' : null;
    if (!kind) continue;
    for (const poly of polygonsOf(el)) feats[kind].push(ring(poly.map(P)));
  }

  const out = [];
  for (const h of feats.hole) {
    const line = h.line, len = line.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);
    if (line.length < 2 || h.par < 3 || h.par > 5 || len < 80 || len > 600) continue;
    const tee = line[0], end = line.at(-1);
    const green = feats.green.filter((g) => inside(end, g) || lineDist(end, [...g, g[0]]) < 12).sort((a, b) => area(b) - area(a))[0];
    if (!green || area(green) < 150 || area(green) > 2500) continue;
    const near = (poly, d) => poly.some((p) => lineDist(p, line) < d) || line.some((p) => inside(p, poly));
    const fairways = feats.fairway.filter((f) => near(f, 45));
    if (h.par > 3 && !fairways.length) continue;
    const tees = feats.tee.filter((t) => Math.hypot(...centroid(t).map((v, i) => v - tee[i])) < 30);
    const bunkers = feats.bunker.filter((b) => near(b, 50));
    const water = feats.water.filter((w) => near(w, 70));
    let trees = feats.tree.filter((p) => { const d = lineDist(p, line); return d > 6 && d < 50; });
    for (const w of feats.wood.filter((w) => near(w, 60))) {
      // sample a wood as scattered trees, about every 9 m, near the hole only
      const xs = w.map((p) => p[0]), zs = w.map((p) => p[1]);
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 9) for (let z = Math.min(...zs); z < Math.max(...zs); z += 9) {
        const p = [x + ((x * 7 + z * 3) % 4), z + ((x * 3 + z * 5) % 4)], d = lineDist(p, line);
        if (d > 8 && d < 50 && inside(p, w)) trees.push(p);
      }
    }
    trees = trees.slice(0, 70);
    const pin = feats.pin.find((p) => inside(p, green)) || centroid(green);

    // local frame: the tee at the origin, the green straight ahead (+z); then
    // everything is clipped to a box round the hole's own line
    const gc = centroid(green), ang = Math.atan2(gc[0] - tee[0], gc[1] - tee[1]), c = Math.cos(ang), s = Math.sin(ang);
    const T = ([x, z]) => { const dx = x - tee[0], dz = z - tee[1]; return [dx * c - dz * s, dx * s + dz * c]; };
    const L2 = line.map(T), box = [Math.min(...L2.map((p) => p[0])) - 45, -15, Math.max(...L2.map((p) => p[0])) + 45, Math.max(...L2.map((p) => p[1])) + 35];
    const shape = (pts, tol) => {
      const clipped = clip(pts.map(T), box);
      if (clipped.length < 3 || area(clipped) < 4) return null;
      const simple = simplify([...clipped, clipped[0]], tol).slice(0, -1);
      return simple.length < 3 ? null : simple.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]);
    };
    const many = (list, tol) => list.map((p) => shape(p, tol)).filter(Boolean);
    const inBox = ([x, z]) => x > box[0] && x < box[2] && z > box[1] && z < box[3];
    const greenD = shape(green, 0.4);
    if (!greenD) continue;
    const score = bunkers.length + water.length * 3 + Math.min(10, trees.length / 4) + (h.par === 4 ? 1 : 0) + (line.length > 2 ? 3 : 0);
    out.push({
      id: `${course.id}:w${h.id}`,
      course: course.name, area: label, ref: (String(h.ref).match(/(\d+)\s*$/) || [])[1] || h.ref, par: h.par, yards: Math.round(len * 1.0936), tropic: Math.abs(lat0) < 32,
      line: L2.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]),
      green: greenD, pin: T(pin).map((v) => Math.round(v * 10)),
      tees: many(tees, 0.5), fairways: many(fairways, 1.2),
      bunkers: many(bunkers.filter((b) => near(b, 35)), 0.7), water: many(water, 2.5),
      trees: trees.map(T).filter(inBox).slice(0, 45).map(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]),
      score,
    });
  }
  // the most interesting few, mixing pars where possible
  out.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const h of out) if (picked.length < PER_COURSE && (picked.filter((p) => p.par === h.par).length < 2 || out.length <= PER_COURSE)) picked.push(h);
  return picked;
}

// ---- run ------------------------------------------------------------------------------

const prior = existsSync(INDEX) ? await import(INDEX.href) : { default: [], schedule: [] };
const existing = prior.default, priorSchedule = prior.schedule || [];
const have = new Set(existing.map((h) => h.id));
const byArea = new Map();
const only = args.areas ? new Set(args.areas.split(',').map((a) => a.trim().toUpperCase())) : null;
// Write the index and one file per hole. New holes are dealt out one area at
// a time, so consecutive Sundays travel. Called after every area.
function save() {
  const fresh = [];
  for (let round = 0; fresh.length + existing.length < MAX; round++) {
    let any = false;
    for (const holes of byArea.values()) if (holes[round]) { fresh.push(holes[round]); any = true; }
    if (!any) break;
  }
  const added = fresh.slice(0, Math.max(0, MAX - existing.length));
  mkdirSync(DIR, { recursive: true });
  const NOTE = `// Map data © OpenStreetMap contributors, available under the Open Database Licence:\n// https://www.openstreetmap.org/copyright. Golfle is not affiliated with these courses.\n`;
  added.forEach(({ score, id, course, area, ref, par, yards, ...geo }, i) => {
    writeFileSync(new URL(`${existing.length + i}.js`, DIR), `${NOTE}// ${course}, ${area}: hole ${ref}. Decimetres; the tee at the origin, the green ahead.\nexport default ${JSON.stringify(geo)};\n`);
  });
  const plain = (ref) => (String(ref).match(/(\d+)\s*$/) || [])[1] || String(ref); // 'Cliffside - 15' → '15'
  const index = [...existing, ...added.map(({ id, course, area, ref, par, yards }) => ({ id, course, area, ref: plain(ref), par, yards }))];
  // The schedule: which hole each Sunday plays. Sundays up to today are frozen;
  // the rest are dealt out from unused holes one area at a time, so new areas
  // join the rotation straight away instead of after everything already queued.
  let first = 1;
  while (!isSunday(first)) first++;
  const past = Math.max(0, Math.floor((dayNumber() - first) / 7) + 1);
  const frozen = priorSchedule.slice(0, past), used = new Set(frozen), queues = new Map();
  index.forEach((h, i) => { if (!used.has(i)) { if (!queues.has(h.area)) queues.set(h.area, []); queues.get(h.area).push(i); } });
  const schedule = [...frozen];
  for (let any = true; any;) { any = false; for (const q of queues.values()) if (q.length) { schedule.push(q.shift()); any = true; } }
  const body = `// Real holes for Golfle's Sundays, imported from OpenStreetMap by tools/real.mjs.\n${NOTE}// Holes are only ever appended, so files keep their numbers. The geometry is in ./<index>.js.\nexport default [\n${index.map((h) => JSON.stringify(h)).join(',\n')}\n];\n\n// Which hole each Sunday plays, from the first Sunday on. Past Sundays never change.\nexport const schedule = ${JSON.stringify(schedule)};\n`;
  writeFileSync(INDEX, body);
  const sizes = added.map((_, i) => JSON.stringify(added[i]).length);
  console.log(`\n${index.length} holes (${added.length} new) from ${new Set(index.map((h) => h.course)).size} courses in ${new Set(index.map((h) => h.area)).size} areas; index ${(body.length / 1024).toFixed(1)} KB, holes ~${(sizes.reduce((a, b) => a + b, 0) / Math.max(1, sizes.length) / 1024).toFixed(1)} KB each`);
}

const done = new Set(existing.map((h) => h.area));
const fromFile = args.from ? JSON.parse(readFileSync(args.from, 'utf8')) : null;
if (fromFile) for (const [label, holes] of fromFile) if (!done.has(label)) byArea.set(label, holes);
for (const [label, lat, lon] of fromFile ? [] : AREAS.filter(([l]) => (!only || only.has(l)) && !done.has(l))) {
  const bb = `${lat - 0.32},${lon - 0.42},${lat + 0.32},${lon + 0.42}`;
  console.log(`${label}: looking for courses`);
  let els;
  try {
    els = await overpass(`[out:json][timeout:120];(way["golf"="hole"]["par"](${bb});way["leisure"="golf_course"](${bb});relation["leisure"="golf_course"](${bb}););out tags bb;`);
  } catch (e) { console.error(`  skipped: ${e.message}`); continue; }
  const courses = els.filter((e) => e.tags?.leisure === 'golf_course' && e.bounds)
    .map((e) => ({ id: `${e.type[0]}${e.id}`, name: fontName(e.tags['name:en'] || e.tags.name), tags: e.tags, bounds: e.bounds, center: mid(e.bounds), holes: 0 }))
    .filter((c) => c.name && !AVOID.test(c.tags.name || '') && !['private', 'members', 'no'].includes(c.tags.access));
  for (const h of els.filter((e) => e.tags?.golf === 'hole' && e.bounds)) {
    const m = mid(h.bounds);
    const c = courses.filter((c) => m.lat >= c.bounds.minlat && m.lat <= c.bounds.maxlat && m.lon >= c.bounds.minlon && m.lon <= c.bounds.maxlon)
      .sort((a, b) => (a.bounds.maxlat - a.bounds.minlat) * (a.bounds.maxlon - a.bounds.minlon) - (b.bounds.maxlat - b.bounds.minlat) * (b.bounds.maxlon - b.bounds.minlon))[0];
    if (c) c.holes++;
  }
  const good = courses.filter((c) => c.holes >= 9).sort((a, b) => b.holes - a.holes).slice(0, 6);
  console.log(`  ${good.length} well-mapped: ${good.map((c) => `${c.name} (${c.holes})`).join(', ') || '–'}`);
  const holes = [];
  for (const c of good) {
    await wait(1500);
    const b = c.bounds, pad = 0.002, cb = `${b.minlat - pad},${b.minlon - pad},${b.maxlat + pad},${b.maxlon + pad}`;
    try {
      const detail = await overpass(`[out:json][timeout:180];(way["golf"](${cb});relation["golf"](${cb});node["golf"="pin"](${cb});way["natural"~"^(water|wood)$"](${cb});relation["natural"~"^(water|wood)$"](${cb});way["landuse"="forest"](${cb});node["natural"="tree"](${cb}););out geom;`);
      const got = convertCourse(c, detail, label).filter((h) => !have.has(h.id));
      console.log(`  ${c.name}: ${got.length} holes (${got.map((h) => `#${h.ref || '?'} par ${h.par}`).join(', ')})`);
      holes.push(...got);
    } catch (e) { console.error(`  ${c.name}: ${e.message}`); }
  }
  if (holes.length) { byArea.set(label, holes); save(); }
  await wait(1500);
}
save();

