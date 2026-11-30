// The game's pixel grid and lens. The canvas fills the window: the game takes
// a whole number of device pixels per game pixel (so pixels stay crisp), then
// sizes its own grid to the window, so wider screens see more of the course
// and a phone held upright gets a tall view instead of black bars.
export let W = 320, H = 180, F = 250, CX = 160, CY = 88;

export function setSize(w, h) {
  W = w;
  H = h;
  const portrait = h > w;
  F = portrait ? Math.round(w * 1.45) : 250;
  CX = w / 2;
  CY = Math.round(portrait ? h * 0.42 : h * 0.49);
}
