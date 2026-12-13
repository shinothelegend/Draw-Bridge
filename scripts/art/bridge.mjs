/** The drawbridge diorama. angle: how far the two leaves are raised, in degrees. */
import { box, clamp, cone, cylinder, len, rgb, smooth, sphere, spire } from "./lib.mjs";

const PIVOT_X = 1.62;
const DECK = 0.2;
const LEAF = 1.6;

/** front: only the railings and lamps nearest the viewer, to lay over whoever is crossing. */
export function bridge({ angle = 0, gate = false, front = false } = {}) {
  const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  let best = 0;
  let part = "";
  const add = (d, name) => {
    if (d < best) {
      best = d;
      part = name;
    }
  };
  // Leaf-local coordinates of the last point evaluated (both leaves share them by mirroring).
  let lx = 0, ly = 0;

  function map(x, y, z) {
    best = 1e9;
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (front) {
      const fdx = PIVOT_X - ax, fdy = y - DECK;
      lx = fdx * c + fdy * s;
      ly = -fdx * s + fdy * c;
      if (z > 0 && ax < PIVOT_X + 0.5) {
        for (const px of [0.16, 0.6, 1.04, 1.5]) add(cone(lx, ly, z, px, 0.05, 0.54, px, 0.33, 0.54, 0.028), "iron");
        add(cone(lx, ly, z, 0.16, 0.34, 0.54, 1.5, 0.34, 0.54, 0.032), "rail");
      }
      add(cone(ax, y, z, 1.95, 0.2, 0.68, 1.95, 0.72, 0.68, 0.024), "iron");
      add(sphere(ax - 1.95, y - 0.8, z - 0.68, 0.082), "lamp");
      // The near pivot wheel also stands in front of whoever walks past it.
      const hub = len(ax - PIVOT_X, y - DECK);
      add(Math.max(Math.abs(hub - 0.15) - 0.045, Math.abs(z - 0.66) - 0.045) - 0.008, "brass");
      return best;
    }

    // Water: a rounded slab, rippled on top.
    const ripple = 0.018 * Math.sin(x * 5.2 + z * 3.1) * Math.sin(z * 6.4 - x * 1.7);
    add(box(x, y + 0.93, z, 4.45, 0.3, 1.6, 0.26) + (y > -0.75 ? ripple : 0), "water");

    // Stone piers and their caps.
    add(box(ax - 2.55, y + 0.32, z, 0.93, 0.47, 0.82, 0.07), "stone");
    add(box(ax - 2.55, y - 0.14, z, 1.0, 0.07, 0.89, 0.04), "cap");

    // One tower per bank, set back from the roadway.
    add(cylinder(ax - 2.85, y - 0.82, z + 0.45, 0.36, 0.66, 0.05), "stone");
    add(cylinder(ax - 2.85, y - 1.5, z + 0.45, 0.43, 0.07, 0.04), "cap");
    add(spire(ax - 2.85, y - 1.55, z + 0.45, 0.47, 0.72) - 0.012, "roof");
    add(cone(ax, y, z, 2.85, 2.2, -0.45, 2.85, 2.52, -0.45, 0.016), "iron");
    add(box(ax - 2.69, y - 2.42, z + 0.45, 0.15, 0.085, 0.012, 0.008), x < 0 ? "flag" : "flag2");

    // Leaves: rotate about the pivot, mirrored for the right bank.
    const dx = PIVOT_X - ax;
    const dy = y - DECK;
    lx = dx * c + dy * s;
    ly = -dx * s + dy * c;
    if (ax < PIVOT_X + 0.5) {
      add(box(lx - LEAF / 2, ly, z, LEAF / 2 - 0.012, 0.075, 0.6, 0.03), "plank");
      for (const px of [0.16, 0.6, 1.04, 1.5]) add(cone(lx, ly, az, px, 0.05, 0.54, px, 0.33, 0.54, 0.028), "iron");
      add(cone(lx, ly, az, 0.16, 0.34, 0.54, 1.5, 0.34, 0.54, 0.032), "rail");
      add(cone(lx, ly, az, 0.1, -0.09, 0.5, 0.85, -0.24, 0.5, 0.035), "iron");
      add(cone(lx, ly, az, 0.85, -0.24, 0.5, 1.45, -0.09, 0.5, 0.035), "iron");
    }
    // Brass pivot wheels.
    const wheel = len(ax - PIVOT_X, y - DECK);
    add(Math.max(Math.abs(wheel - 0.15) - 0.045, Math.abs(az - 0.66) - 0.045) - 0.008, "brass");
    add(cone(ax, y, az, PIVOT_X, DECK, 0.56, PIVOT_X, DECK, 0.72, 0.05), "brass");

    // Lamps.
    add(cone(ax, y, z, 1.95, 0.2, 0.68, 1.95, 0.72, 0.68, 0.024), "iron");
    add(sphere(ax - 1.95, y - 0.8, z - 0.68, 0.082), "lamp");

    if (gate && x > 0) {
      for (const bz of [-0.42, -0.14, 0.14, 0.42]) add(cone(x, y, z, 1.78, 0.27, bz, 1.78, 1.12, bz, 0.032), "iron");
      for (const by of [0.55, 0.92]) add(cone(x, y, z, 1.78, by, -0.48, 1.78, by, 0.48, 0.034), "iron");
    }

    // Buoys.
    add(sphere(x + 0.55, y + 0.6, z - 1.05, 0.14), "buoy");
    add(cone(x, y, z, -0.55, -0.52, 1.05, -0.55, -0.32, 1.05, 0.02), "iron");
    add(sphere(x - 0.75, y + 0.63, z + 0.9, 0.11), "buoy2");

    return best;
  }

  const flat = (hex, spec = 0.15, shine = 16, emit = 0) => ({ color: rgb(hex), spec, shine, emit });

  function surface(x, y, z) {
    map(x, y, z);
    switch (part) {
      case "water": {
        const crest = smooth(0.82, 0.98, Math.sin(x * 2.3 + Math.sin(z * 2.6) * 1.4) * Math.cos(z * 4.2 + x * 0.6));
        const deep = rgb("#1E8FAE"), foam = rgb("#BDEBF2");
        return { color: deep.map((v, i) => v + (foam[i] - v) * crest * (y > -0.72 ? 0.8 : 0)), spec: 0.9, shine: 60 };
      }
      case "stone": {
        const row = Math.floor((y + 2) / 0.2);
        const u = (Math.abs(x) > 2.4 && z < 0.1 ? Math.atan2(z + 0.45, Math.abs(x) - 2.85) * 0.4 : x + z) + (row % 2) * 0.17;
        const joint = Math.abs((y + 2) / 0.2 - Math.round((y + 2) / 0.2)) < 0.07 || Math.abs(u / 0.36 - Math.round(u / 0.36)) < 0.035;
        const windowed = Math.abs(Math.abs(x) - 2.85) < 0.085 && z > -0.2 && Math.abs(y - 1.0) < 0.16 - Math.max(0, y - 1.05) * 0.8;
        const arch = y < -0.18 && len(Math.abs(x) - 2.55, (y + 0.62) * 0.9) < 0.3 && z > 0.6;
        if (windowed) return flat("#2A3560", 0.6, 50);
        if (arch) return flat("#3D4A72");
        return flat(joint ? "#C9B493" : "#F1E2C4", 0.08, 10);
      }
      case "cap":
        return flat("#FFF3DA", 0.12, 14);
      case "roof": {
        const tile = Math.abs((y * 9) % 1) < 0.16;
        return flat(tile ? "#C93519" : "#F0532F", 0.3, 24);
      }
      case "flag":
        return flat("#FFC02E", 0.2, 16, 0.15);
      case "flag2":
        return flat("#0FA3A3", 0.2, 16, 0.1);
      case "plank": {
        const grain = Math.abs((lx / 0.2) % 1) < 0.11;
        const edge = Math.abs(z) > 0.56;
        return flat(edge ? "#E8431F" : grain ? "#8A5530" : "#D08A4E", 0.12, 14);
      }
      case "rail":
        return flat("#E8431F", 0.6, 40);
      case "iron":
        return flat("#263259", 0.45, 34);
      case "brass":
        return flat("#FFC02E", 0.9, 50);
      case "lamp":
        return flat("#FFE9A8", 0.6, 40, 0.9);
      case "buoy":
        return flat(Math.abs(y + 0.6) < 0.035 ? "#FFF3DA" : "#F0532F", 0.6, 40);
      case "buoy2":
        return flat("#FFC02E", 0.6, 40);
      default:
        return flat("#888888");
    }
  }

  return { map, surface, clamp };
}
