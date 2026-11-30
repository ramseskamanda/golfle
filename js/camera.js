import { F, CX, CY } from './screen.js';
export { F, CX, CY };

// A pinhole camera with heading (yaw) and a downward pitch, no roll. Because
// there's no roll, every screen row below the horizon meets the flat ground at
// a single distance, which is what lets the ground render row by row.

export function camera(x, y, z, heading, pitch, f, cx, cy) {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return {
    x, y, z, heading, pitch, f, cx, cy, fx, fz, cp, sp,
    rx: fz, rz: -fx, // right
    kx: fx * cp, ky: -sp, kz: fz * cp, // view direction
    ux: fx * sp, uy: cp, uz: fz * sp, // screen up
    horizon: cy - f * Math.tan(pitch),
  };
}

// World point → screen. Leaves x, y, depth z and pixels-per-metre s in out.
export function project(c, x, y, z, out) {
  const dx = x - c.x, dy = y - c.y, dz = z - c.z;
  const zc = dx * c.kx + dy * c.ky + dz * c.kz;
  if (zc < 0.3) return false;
  out.x = c.cx + (c.f * (dx * c.rx + dz * c.rz)) / zc;
  out.y = c.cy - (c.f * (dx * c.ux + dy * c.uy + dz * c.uz)) / zc;
  out.z = zc;
  out.s = c.f / zc;
  return true;
}

export const same = (a, b) =>
  a && b && a.x === b.x && a.y === b.y && a.z === b.z && a.heading === b.heading && a.pitch === b.pitch && a.f === b.f;

// The view at address: behind the ball and a little to its right, so the
// golfer stands left of the line. Putting brings the camera in and down.
export function addressCamera(bx, bz, heading, putt) {
  const back = putt ? 5 : 6.6, hgt = putt ? 1.7 : 2.0, pitch = putt ? 0.12 : 0.055, side = putt ? 0.55 : 0.35;
  const fx = Math.sin(heading), fz = Math.cos(heading);
  return camera(bx - fx * back + fz * side, hgt, bz - fz * back - fx * side, heading, pitch, F, CX, CY);
}
