// The pieces around the game: how to play, stats and streaks, the countdown,
// sharing, settings and the archive. HTML dialogs in the game's colours, with
// pixel-font headings and plain text for anything you have to read.

import { text, textWidth } from './font.js';
import { col } from './palette.js';
import { infoOf, dayNumber, dateOf, launched } from './course.js';
import { analyticsOn } from './analytics.js';

const SCORES = [['HOLE IN ONE', (d, n) => n === 1], ['EAGLE', (d) => d <= -2], ['BIRDIE', (d) => d === -1], ['PAR', (d) => d === 0], ['BOGEY', (d) => d === 1], ['DOUBLE+', (d) => d >= 2]];
const bucket = (strokes, par) => SCORES.findIndex(([, f]) => f(strokes - par, strokes));
const rel = (d) => (d === 0 ? 'E' : d > 0 ? `+${d}` : `${d}`);
const fmtDate = (n) => dateOf(n).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---- settings and saved results -------------------------------------------------

const SETTINGS = 'golfle:settings';
export const settings = Object.assign({ sound: true, contrast: false, seen: false }, read(SETTINGS));
export function saveSettings() { write(SETTINGS, settings); }
function read(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }
function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }

export async function history() {
  const today = dayNumber(), out = [];
  for (let n = 1; n <= today; n++) {
    const r = read(`golfle:${n}`).result;
    if (r) out.push({ n, strokes: r.strokes, card: r.card, par: (await infoOf(n)).par });
  }
  return out;
}

export async function stats() {
  const h = await history(), today = dayNumber(), byDay = new Map(h.map((r) => [r.n, r]));
  let streak = 0;
  for (let n = byDay.has(today) ? today : today - 1; byDay.has(n); n--) streak++;
  let best = 0, run = 0;
  for (let n = 1; n <= today; n++) { run = byDay.has(n) ? run + 1 : 0; best = Math.max(best, run); }
  const dist = SCORES.map(() => 0);
  for (const r of h) dist[bucket(r.strokes, r.par)]++;
  const avg = h.length ? h.reduce((a, r) => a + r.strokes - r.par, 0) / h.length : 0;
  return { played: h.length, streak, best, avg, dist, today: byDay.get(today) };
}

// ---- share text --------------------------------------------------------------------

const EMOJI = { fairway: '🟩', rough: '🟫', sand: '🟨', water: '🟦', out: '🟥', green: '🟢', cup: '⛳' };
const CONTRAST = { fairway: '🟦', rough: '⬛', sand: '🟨', water: '🌊', out: '❌', green: '🟠', cup: '⛳' };
export function shareText(n, result, par) {
  const set = settings.contrast ? CONTRAST : EMOJI;
  return `Golfle #${n} · ${result.strokes} (${rel(result.strokes - par)})\n${result.card.map((m) => set[m]).join('')}\n${location.origin}${location.pathname}`;
}

// ---- dialogs -----------------------------------------------------------------------------

const dlg = document.createElement('dialog');
dlg.className = 'panel';
document.body.appendChild(dlg);
let tick = 0;
dlg.addEventListener('close', () => { clearInterval(tick); onClose?.(); });
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
let onClose = null;
export const isOpen = () => dlg.open;

// A heading in the game's pixel font, outlined, drawn at a whole-pixel scale.
function heading(s, k = 3) {
  const w = textWidth(s) + 2, h = 7, c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.style.width = `${w * k}px`; c.style.height = `${h * k}px`;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), buf = new Uint32Array(img.data.buffer);
  text(buf, w, h, s, 1, 1, col('#ffd27a'), col('#150a1e'));
  ctx.putImageData(img, 0, 0);
  c.className = 'pix';
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', s);
  return c;
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}

function open(title, ...body) {
  dlg.replaceChildren(
    el('button', { class: 'x', 'aria-label': 'Close', onclick: () => dlg.close() }, '×'),
    heading(title),
    ...body.filter(Boolean),
  );
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

function footer() {
  return el('p', { class: 'small' },
    'Made by ', el('a', { href: 'https://github.com/ramseskamanda' }, '@ramseskamanda'), ' · ',
    el('a', { href: 'https://github.com/ramseskamanda/golfle' }, 'source'), ' · ',
    el('a', { href: 'https://github.com/ramseskamanda/golfle/issues' }, 'feedback'),
    el('br'),
    'Sunday holes: map data © ', el('a', { href: 'https://www.openstreetmap.org/copyright' }, 'OpenStreetMap contributors'), ', not affiliated with the courses.',
    el('br'),
    analyticsOn() ? 'No cookies, no accounts. Visits are counted anonymously with GoatCounter.' : 'No cookies, no accounts, no tracking.',
  );
}

export function showHelp() {
  open('HOW TO PLAY',
    el('p', {}, 'One hole a day, the same for everyone. Hole out in as few shots as you can.'),
    el('ul', {},
      el('li', {}, el('b', {}, 'Aim: '), 'drag sideways (or ← →).'),
      el('li', {}, el('b', {}, 'Swing: '), 'pull down and let go (or hold Space). Past 100% you overswing: a few more yards and a slice. Max it out and you’ll shank it.'),
      el('li', {}, el('b', {}, 'Shape it: '), 'tap the shape line, or hold A to draw, D to fade, W to hit it high, S for a stinger that starts low and climbs.'),
      el('li', {}, el('b', {}, 'Clubs: '), 'tap the club line (or ↑ ↓). Each shows how far it usually carries; the lie, the wind and the shape do the rest.'),
    ),
    el('p', {}, el('b', {}, 'Read the map. '), 'Doglegs, trees and water you can’t see from the tee are on it. Cut a corner, bend one round it, or lay up.'),
    el('p', {}, 'Your first round each day counts; after that it’s practice. A new hole comes every day at midnight UTC.'),
    el('p', {}, el('b', {}, 'Sundays are real. '), 'Each Sunday’s hole is a real one from a course somewhere in the world, drawn from OpenStreetMap. It might be yours.'),
    footer(),
  );
}

function countdown() {
  const span = el('b', { class: 'clock' });
  const set = () => {
    const ms = 864e5 - (Date.now() % 864e5), s = Math.floor(ms / 1000);
    span.textContent = [s / 3600, (s / 60) % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  };
  set();
  clearInterval(tick);
  tick = setInterval(set, 1000);
  return el('p', { class: 'next' }, launched() ? 'Next hole in ' : 'Golfle #1 opens in ', span);
}

export async function showStats({ share, shareCard }) {
  const s = await stats(), max = Math.max(1, ...s.dist), t = s.today;
  const todayIdx = t ? bucket(t.strokes, t.par) : -1;
  open('STATISTICS',
    el('div', { class: 'nums' },
      ...[[s.played, 'Played'], [s.streak, 'Current streak'], [s.best, 'Best streak'], [s.played ? rel(Math.round(s.avg * 10) / 10) : '–', 'Average']].map(([v, l]) =>
        el('div', {}, el('span', { class: 'n' }, v), el('span', { class: 'l' }, l))),
    ),
    el('h3', {}, 'Scores'),
    el('div', { class: 'bars' },
      ...SCORES.map(([name], i) => el('div', { class: `bar${i === todayIdx ? ' today' : ''}` },
        el('span', { class: 'k' }, name),
        el('span', { class: 'v', style: `width:${Math.max(6, (s.dist[i] / max) * 100)}%` }, s.dist[i]))),
    ),
    t ? el('div', { class: 'share' },
      el('p', {}, `Today: ${t.strokes} (${rel(t.strokes - t.par)})`),
      el('div', { class: 'btns' },
        el('button', { onclick: share }, 'Share result'),
        el('button', { class: 'ghost', onclick: shareCard }, 'Share card'),
      ),
    ) : null,
    countdown(),
  );
}

export async function showMenu({ onSound }) {
  const today = dayNumber(), rows = [];
  if (launched()) {
    for (let n = today; n >= 1; n--) {
      const h = await infoOf(n), r = read(`golfle:${n}`).result;
      const where = h.real ? ` · ${h.real.course.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}, hole ${h.real.ref}` : '';
      rows.push(el('li', {}, el('a', { href: n === today ? location.pathname : `?n=${n}` }, `#${n} · ${fmtDate(n)}`),
        el('span', {}, `${where} · par ${h.par}, ${h.yards} y`), el('span', { class: 'score' }, r ? `${r.strokes} (${rel(r.strokes - h.par)})` : n === today ? 'today' : '')));
    }
  }
  const toggle = (key, label, after) => el('label', { class: 'opt' },
    el('input', { type: 'checkbox', checked: settings[key], onchange: (e) => { settings[key] = e.target.checked; saveSettings(); after?.(); } }), label);
  open('MENU',
    el('h3', {}, 'Settings'),
    toggle('sound', 'Sound', onSound),
    toggle('contrast', 'High-contrast share squares'),
    el('p', { class: 'small' }, 'Motion follows your system’s reduced-motion setting.'),
    el('h3', {}, 'Archive'),
    rows.length ? el('ul', { class: 'archive' }, rows) : el('p', {}, 'The first hole opens on 1 December.'),
    el('p', { class: 'small' }, 'Past holes are for practice: only each day’s own round counts.'),
    el('h3', {}, 'About'),
    el('p', {}, 'Golfle is hand-made: a 320-pixel-wide course drawn row by row, a golfer posed in 3D, deterministic ball physics and a new hole generated from each day’s number. No libraries, no images, no sound files.'),
    footer(),
  );
}

export function firstVisit() {
  if (settings.seen) return;
  settings.seen = true;
  saveSettings();
  showHelp();
}
