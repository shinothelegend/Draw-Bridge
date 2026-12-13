/** Pip, the gatekeeper: a puffin in a yellow sou'wester. Original character. Feet at y = -0.92. */
import { box, clamp, cone, cylinder, ellipsoid, len, rgb, smin, smooth, sphere } from "./lib.mjs";

const NAVY = "#1B2647";
const WHITE = "#FBF7EF";
const SLATE = "#5A6C93";
const YELLOW = "#FFC02E";
const ORANGE = "#FF7A1F";
const CORAL = "#E8431F";
const PINK = "#FF9C8A";
const INK = "#080C1C";

const PIVOT = 0.22; // neck height the head turns about

/**
 * pose: { yaw, pitch (degrees), eyes: "open"|"shut"|"happy", brows: boolean, mouth: boolean,
 *         left: degrees, right: degrees (wing raise from hanging),
 *         turn: degrees the whole bird faces, walk: 0..1 through one stride of both feet,
 *         board: boolean, a surfboard under the feet, lying across the picture }
 */
// How far a foot reaches ahead of and behind the hip. crossing.ts moves the bird to match.
export const REACH = 0.26;

export function pip(pose = {}) {
  const { yaw = 0, pitch = 0, eyes = "open", brows = false, mouth = false, turn = 0, walk = null, board = false } = pose;
  const beat = walk === null ? 0 : Math.sin(walk * Math.PI * 2);
  // A walking bird swings its wings in turn.
  const { left = 14 + 24 * Math.max(0, beat), right = 14 + 24 * Math.max(0, -beat) } = pose;
  const ct = Math.cos((turn * Math.PI) / 180), st = Math.sin((turn * Math.PI) / 180);
  // Waddle: the body leans over whichever foot is planted and rises as the other passes it.
  const roll = -0.1 * beat;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const bob = 0.045 * Math.abs(beat);
  // Each foot spends half the stride planted, sliding back at a steady rate, and half swinging forward.
  const step = [0, 0.5].map((offset) => {
    if (walk === null) return { fwd: 0, lift: 0 };
    const phase = (walk + offset) % 1;
    if (phase < 0.5) return { fwd: REACH * (1 - 4 * phase), lift: 0 };
    const swing = (phase - 0.5) * 2;
    return { fwd: REACH * (2 * smooth(0, 1, swing) - 1), lift: 0.13 * Math.sin(Math.PI * swing) };
  });
  const cy = Math.cos((yaw * Math.PI) / 180), sy = Math.sin((yaw * Math.PI) / 180);
  const cp = Math.cos((pitch * Math.PI) / 180), sp = Math.sin((pitch * Math.PI) / 180);
  // The body follows the head a little.
  const byaw = (yaw * 0.3 * Math.PI) / 180;
  const cby = Math.cos(byaw), sby = Math.sin(byaw);
  const wingTrig = [left, right].map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]);

  let best = 0;
  let part = "";
  const add = (d, name) => {
    if (d < best) {
      best = d;
      part = name;
    }
  };

  // Head-local coordinates of the last point evaluated.
  let hx = 0, hy = 0, hz = 0, bx = 0, bz = 0;

  function map(wx0, wy0, wz0) {
    best = 1e9;
    // The board keeps to the direction of travel however the bird turns; its ends curl up.
    if (board) add(ellipsoid(wx0, wy0 + 1.01 - 0.09 * wx0 * wx0, wz0 - 0.08, 0.98, 0.07, 0.36), "board");
    // World to the bird: face the chosen way, then rock the body (the feet stay put).
    const fx = wx0 * ct - wz0 * st;
    const fz = wx0 * st + wz0 * ct;
    const fy = wy0;
    const x = fx * cr - (fy + 0.92) * sr;
    const y = fx * sr + (fy + 0.92) * cr - 0.92 - bob;
    const z = fz;
    bx = x * cby - z * sby;
    bz = x * sby + z * cby;
    const qx = x * cy - z * sy;
    const qz = x * sy + z * cy;
    const qy = y - PIVOT;
    hx = qx;
    hy = qy * cp + qz * sp;
    hz = -qy * sp + qz * cp;

    const body = ellipsoid(bx, y + 0.26, bz, 0.62, 0.64, 0.52);
    const skull = sphere(hx, hy - 0.2, hz - 0.01, 0.5);
    add(smin(body, skull, 0.16), body < skull ? "body" : "head");

    // Wings hang from the shoulders and raise about them.
    for (let side = 0; side < 2; side++) {
      const s = side ? 1 : -1;
      const [c, sn] = wingTrig[side];
      const wx = (bx - s * 0.52) * s;
      const wy = y + 0.02;
      const lx = wx * c + wy * sn * -1;
      const ly = wx * sn + wy * c;
      add(ellipsoid(lx - 0.04, ly + 0.27, bz - 0.02, 0.12, 0.38, 0.23), "wing");
    }

    for (const [i, s] of [-1, 1].entries()) {
      const { fwd, lift } = step[i];
      const py = fy - lift, pz = fz - fwd;
      add(cone(fx, fy, fz, s * 0.2, -0.78, 0.05, s * 0.24, -0.89 + lift, 0.12 + fwd, 0.07), "foot");
      let foot = ellipsoid(fx - s * 0.25, py + 0.9, pz - 0.18, 0.15, 0.055, 0.2);
      for (const t of [-1, 0, 1]) foot = smin(foot, sphere(fx - s * 0.25 - t * 0.1, py + 0.905, pz - 0.36 + Math.abs(t) * 0.04, 0.06), 0.05);
      add(foot, "foot");
    }
    add(cone(bx, y, bz, 0, -0.55, -0.4, 0, -0.66, -0.72, 0.16, 0.02), "wing");

    // Eyes
    for (const s of [-1, 1]) {
      const ex = hx - s * 0.175;
      if (eyes === "open") {
        add(sphere(ex, hy - 0.27, hz - 0.43, 0.092), "eye");
        add(sphere(ex - 0.028, hy - 0.305, hz - 0.515, 0.028), "glint");
        add(sphere(ex + 0.03, hy - 0.245, hz - 0.518, 0.013), "glint");
      } else {
        // Shut lids droop; happy eyes arch.
        const lift = eyes === "happy" ? 0.05 : -0.025;
        add(cone(ex, hy - 0.27, hz - 0.5, -0.07, 0, 0, 0, lift, 0.012, 0.02), "lid");
        add(cone(ex, hy - 0.27, hz - 0.5, 0, lift, 0.012, 0.07, 0, 0, 0.02), "lid");
      }
      if (brows) add(cone(hx, hy, hz, s * 0.08, 0.47, 0.46, s * 0.27, 0.4, 0.43, 0.024), "lid");
    }

    // Beak: a deep, narrow puffin beak.
    const k = 0.56;
    if (mouth) {
      add(cone(hx / k, hy, hz, 0, 0.13, 0.42, 0, 0.14, 0.83, 0.13, 0.025) * k, "beak");
      add(cone(hx / k, hy, hz, 0, 0.02, 0.42, 0, -0.14, 0.72, 0.1, 0.02) * k, "beak");
      add(sphere(hx, hy - 0.05, hz - 0.44, 0.075), "maw");
    } else {
      add(cone(hx / k, hy, hz, 0, 0.11, 0.41, 0, -0.07, 0.83, 0.2, 0.022) * k, "beak");
    }

    // Sou'wester: dome, brim dipping at the back, button.
    const dome = Math.max(sphere(hx, hy - 0.45, hz + 0.02, 0.37), 0.53 - hy);
    add(dome, "hat");
    const tilt = hy - 0.55 - hz * 0.14;
    add(cylinder(hx, tilt, hz + 0.04, 0.5, 0.026, 0.024) * 0.95, "hat");
    add(sphere(hx, hy - 0.83, hz + 0.02, 0.055), "hat");

    return best;
  }

  function surface(x, y, z) {
    map(x, y, z);
    switch (part) {
      case "body": {
        // White bib.
        const m = bz > 0 ? smooth(1.06, 0.94, len(bx / 0.44, (y + 0.3) / 0.52)) : 0;
        return { color: blend(NAVY, WHITE, m), spec: 0.12, shine: 18 };
      }
      case "head": {
        let m = 0;
        let blush = 0;
        if (hz > 0) {
          for (const s of [-1, 1]) {
            m = Math.max(m, smooth(1.05, 0.95, len((hx - s * 0.2) / 0.25, (hy - 0.17) / 0.27)));
            blush = Math.max(blush, smooth(1.25, 0.55, len((hx - s * 0.31) / 0.095, (hy - 0.11) / 0.065)));
          }
          // The dark wedge that splits the two cheeks.
          m *= smooth(0.02, 0.045, Math.abs(hx) - clamp((hy - 0.2) * 0.5, 0, 0.12));
        }
        const base = blend(NAVY, WHITE, m);
        const p = rgb(PINK);
        return { color: base.map((c, i) => c + (p[i] - c) * blush * m * 0.8), spec: 0.12, shine: 18 };
      }
      case "beak": {
        const stripe = hz - (hy - 0.05) * 0.55;
        const color = stripe < 0.49 ? rgb(SLATE) : stripe < 0.53 ? rgb(YELLOW) : rgb(CORAL);
        return { color, spec: 0.55, shine: 42 };
      }
      case "board":
        return { color: rgb(Math.abs(z - 0.08) < 0.08 ? CORAL : Math.abs(x) > 0.78 ? NAVY : YELLOW), spec: 0.6, shine: 36 };
      case "hat":
        return { color: hy > 0.565 && hy < 0.625 ? rgb(CORAL) : rgb(YELLOW), spec: 0.6, shine: 36 };
      case "wing":
        return { color: rgb(NAVY), spec: 0.14, shine: 20 };
      case "foot":
        return { color: rgb(ORANGE), spec: 0.35, shine: 26 };
      case "eye":
        return { color: rgb(INK), spec: 1.3, shine: 90 };
      case "glint":
        return { color: rgb("#FFFFFF"), spec: 0, shine: 1, emit: 1.4 };
      case "lid":
        return { color: rgb(INK), spec: 0.1, shine: 10 };
      default:
        return { color: rgb("#6E1D2A"), spec: 0.2, shine: 10 };
    }
  }

  return { map, surface, box };
}

function blend(a, b, t) {
  const x = rgb(a), y = rgb(b);
  return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
}

/** Soft contact shadow under the feet for rays that miss. */
export function contact(eye, dir) {
  if (dir[1] >= 0) return null;
  const t = (-0.96 - eye[1]) / dir[1];
  const x = eye[0] + dir[0] * t, z = eye[2] + dir[2] * t - 0.1;
  const a = 0.3 * Math.exp(-((x * x) / 0.22 + (z * z) / 0.12) * 1.3);
  return a > 0.004 ? [0.06, 0.12, 0.26, a] : null;
}
