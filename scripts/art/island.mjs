/** A small sand island with coconut palms. Layers: "base" (sand and trunks) and one per palm crown. */
import { clamp, cone, ellipsoid, len, rgb, smin, smooth, sphere } from "./lib.mjs";

export const PALMS = [
  { x: -0.55, z: -0.25, lean: -0.75, height: 2.35, seed: 0 },
  { x: 0.55, z: -0.5, lean: 0.95, height: 1.75, seed: 0.45 },
];
const BASE_Y = 0.18;
const SEGMENTS = 8;

/** A point along a trunk, 0 at the sand and 1 at the crown. */
const trunk = (p, t) => [p.x + p.lean * t * t, BASE_Y + p.height * t, p.z];
export const crownOf = (p) => trunk(p, 1);

export function island({ layer = "base" } = {}) {
  let best = 0;
  let part = "";
  let shade = 0;
  const add = (d, name, tone = 0) => {
    if (d < best) {
      best = d;
      part = name;
      shade = tone;
    }
  };

  function sand(x, y, z) {
    const mound = ellipsoid(x, y + 0.2, z, 1.85, 0.52, 1.15);
    const spit = ellipsoid(x - 1.25, y + 0.3, z - 0.35, 1.0, 0.42, 0.7);
    add(smin(mound, spit, 0.3), "sand");
    add(ellipsoid(x - 0.1, y + 0.3, z - 0.1, 2.75, 0.17, 1.7), "shallow");
    add(sphere(x + 1.25, y - 0.08, z - 0.55, 0.24), "rock");
    add(sphere(x + 1.52, y - 0.02, z - 0.45, 0.14), "rock");
    add(ellipsoid(x - 1.55, y - 0.04, z - 0.75, 0.16, 0.07, 0.13), "shell");
    for (const [bx, bz, r] of [[0.15, -0.45, 0.2], [0.36, -0.35, 0.14], [-0.02, -0.3, 0.13]]) {
      add(sphere(x - bx, y - 0.33, z - bz, r), "leaf", 1);
    }
  }

  function trunks(x, y, z) {
    for (const p of PALMS) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = trunk(p, i / SEGMENTS), b = trunk(p, (i + 1) / SEGMENTS);
        const r = 0.135 - 0.006 * i;
        add(cone(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], r, r * 0.82), "trunk", i % 2);
      }
    }
  }

  function crown(p, x, y, z) {
    const [cx, cy, cz] = crownOf(p);
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const reach = len(dx, dy, dz) - 1.35;
    if (reach > 0.1) {
      add(reach, "leaf");
      return;
    }
    for (let f = 0; f < 7; f++) {
      const turn = (f / 7) * Math.PI * 2 + p.seed;
      const ux = Math.cos(turn), uz = Math.sin(turn);
      const along = dx * ux + dz * uz;
      const side = -dx * uz + dz * ux;
      // An arched blade, widest in the middle and drooping at the tip.
      const L = 1.18 - (f % 2) * 0.16;
      const t = clamp(along / L, 0, 1);
      const arch = 0.62 * Math.sin(t * Math.PI * 0.85) - 0.48 * t * t;
      const width = 0.03 + 0.21 * Math.sin(Math.PI * Math.min(0.97, t * 0.92 + 0.05));
      const notch = 1 - 0.3 * Math.abs(Math.sin(t * 34)) * smooth(0.35, 1, Math.abs(side) / width);
      const over = along - clamp(along, 0, L);
      const flat = len(over, Math.max(Math.abs(side) - width * notch, 0)) ;
      const d = len(flat, (dy - arch + Math.abs(side) * 0.3) * 0.9) - 0.022;
      add(d * 0.55, "leaf", Math.abs(side) < 0.018 ? 2 : f % 2);
    }
    for (const [ox, oz] of [[-0.13, 0.12], [0.13, 0.1], [0, 0.18]]) add(sphere(dx - ox, dy + 0.14, dz - oz, 0.14), "nut");
  }

  function map(x, y, z) {
    best = 1e9;
    if (layer === "base") {
      sand(x, y, z);
      trunks(x, y, z);
    } else {
      crown(PALMS[Number(layer)], x, y, z);
    }
    return best;
  }

  const flat = (hex, spec = 0.1, shine = 12) => ({ color: rgb(hex), spec, shine });

  function surface(x, y, z) {
    map(x, y, z);
    switch (part) {
      case "sand": {
        const grain = Math.sin(x * 21 + z * 7) * Math.sin(z * 25 - x * 9);
        return flat(y < 0.02 ? "#D9A85F" : grain > 0.55 ? "#EDC57E" : "#F8D892", 0.06, 8);
      }
      case "shallow": {
        const r = len((x - 0.1) / 2.75, (z - 0.1) / 1.7);
        return flat(r > 0.93 ? "#F2FEFF" : r > 0.8 ? "#9BE7E4" : "#6FD6D8", 0.5, 40);
      }
      case "trunk":
        return flat(shade ? "#8C5A33" : "#B07A47", 0.15, 14);
      case "leaf":
        return flat(shade === 2 ? "#B5DD55" : shade ? "#1F8A4C" : "#35A853", 0.25, 22);
      case "nut":
        return flat("#7A4B27", 0.4, 30);
      case "rock":
        return flat("#8D9BB8", 0.2, 20);
      case "shell":
        return flat("#FF8E72", 0.5, 40);
      default:
        return flat("#888888");
    }
  }

  return { map, surface };
}
