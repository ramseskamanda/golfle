// Colours. Everything is written into a Uint32Array over ImageData, so a
// colour is packed little-endian as 0xAABBGGRR.

export const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
export const pack = (c) => (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
export const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
export const col = (h) => pack(hex(h));

// Cool, lower shadow of a packed colour (for shadows cast at draw time).
export function darken(c) {
  const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
  return (0xff000000 | (Math.min(255, b * 0.66 + 20) << 16) | ((g * 0.52) << 8) | (r * 0.5)) >>> 0;
}

// Sky from the top of the screen (0) down to the horizon (1).
export const SKY = [
  [0.0, '#1b1135'],
  [0.2, '#34184f'],
  [0.38, '#5c1d62'],
  [0.54, '#93276a'],
  [0.68, '#cc3c63'],
  [0.8, '#ee6150'],
  [0.9, '#f99248'],
  [1.0, '#ffc566'],
];
export const HAZE = '#ef9562';
export const DUSK = '#221944';
export const WATER = '#2b1d55';

// Ground materials, as [lit fog 0..4, shaded fog 0..4] ramps.
export const GROUND = [
  '#57562f', '#646036', // native scrub (out of bounds)
  '#3a5a2b', '#446530', // rough
  '#5b8636', '#68933e', // fairway stripes
  '#6c9a3f', // fringe
  '#77a744', '#82b24c', // green checks
  '#e8c48c', '#d5ab74', // sand
  '#68933f', '#74a046', // tee
  '#4e7533', // first cut
];

// The golfer: [shade, sky-lit, sun rim] for each material.
export const BODY = {
  skin: ['#6b3d28', '#9e643e', '#e0a06a'],
  hair: ['#170f0d', '#271a15', '#6a4632'],
  shirt: ['#8e86b4', '#d9d1e8', '#fff2dc'],
  shorts: ['#1b1e3d', '#2c3466', '#6d72ad'],
  cap: ['#191b37', '#29305f', '#7a80bb'],
  shoe: ['#968dae', '#e4def0', '#fff6e6'],
  glove: ['#a39bbd', '#efeaf5', '#fffaf0'],
  head: ['#3c3852', '#8d89a6', '#ffe1ae'],
};
export const OUTLINE = '#150a1e';
export const SHAFT = '#cfc8da';
export const GRIP = '#18131d';

export const PALM = { trunk: '#2a1a2c', rim: '#f4a45c', frond: '#16231e', leaf: '#1f3229', glow: '#cf8f4c' };
export const FLAG = ['#a52a48', '#ff4f60', '#ffa98a'];
export const POLE = '#f3e9e1';
export const BALL = ['#c9bed6', '#fffaf2'];
export const SUN = ['#ffc768', '#ffe49c', '#fff7d2'];
export const CLOUD = ['#a4376d', '#ff9f78', '#ffd09a'];
export const CITY = ['#3c2156', '#2a1640', '#ffd38a', '#ff9f5a', '#ff3b3b'];
export const UI = { text: '#fff6e8', dim: '#ffcfb0', accent: '#ffd27a', shadow: '#1b0f24', line: '#fff0d4' };
