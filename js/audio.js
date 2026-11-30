// Sounds, synthesised on the spot: no files to download.

let ac = null, noise = null, muted = false;

export function unlock() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export const toggleMute = () => (muted = !muted);
export const setMuted = (m) => (muted = m);
export const isMuted = () => muted;

const ok = () => ac && !muted && ac.state === 'running';

function gain(t, peak, a, d) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(ac.destination);
  return g;
}
function tone(type, f0, f1, t, peak, a, d) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
  o.connect(gain(t, peak, a, d));
  o.start(t);
  o.stop(t + a + d + 0.02);
}
function hiss(type, f0, f1, q, t, peak, a, d) {
  const s = ac.createBufferSource();
  s.buffer = noise;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + a + d);
  s.connect(f);
  f.connect(gain(t, peak, a, d));
  s.start(t, Math.random() * 0.5);
  s.stop(t + a + d + 0.02);
}

export function whoosh(power) {
  if (!ok()) return;
  hiss('bandpass', 380, 2400, 1.4, ac.currentTime, 0.05 + 0.22 * power, 0.12, 0.12);
}
export function strike(putt) {
  if (!ok()) return;
  const t = ac.currentTime;
  if (putt) { tone('sine', 1150, 900, t, 0.12, 0.002, 0.05); return; }
  tone('triangle', 190, 85, t, 0.4, 0.002, 0.09);
  hiss('highpass', 3200, 2400, 0.7, t, 0.22, 0.001, 0.03);
}
export function land(surf) {
  if (!ok()) return;
  const t = ac.currentTime;
  if (surf === 'sand') hiss('lowpass', 900, 300, 0.5, t, 0.15, 0.005, 0.18);
  else tone('sine', 95, 60, t, 0.16, 0.003, 0.06);
}
export function knock() {
  if (!ok()) return;
  const t = ac.currentTime;
  tone('triangle', 330, 260, t, 0.22, 0.002, 0.05);
  hiss('bandpass', 1400, 700, 2, t + 0.03, 0.12, 0.005, 0.16);
}
export function splash() {
  if (!ok()) return;
  hiss('lowpass', 1800, 220, 0.6, ac.currentTime, 0.3, 0.01, 0.55);
}
export function cup() {
  if (!ok()) return;
  const t = ac.currentTime;
  [0, 0.05, 0.09].forEach((d, i) => tone('triangle', 700 - i * 60, 640 - i * 60, t + d, 0.12, 0.002, 0.03));
  tone('sine', 1320, 1318, t + 0.16, 0.12, 0.004, 0.32);
  tone('sine', 1976, 1974, t + 0.24, 0.08, 0.004, 0.42);
}
export function lip() {
  if (!ok()) return;
  tone('triangle', 620, 520, ac.currentTime, 0.12, 0.002, 0.05);
}
