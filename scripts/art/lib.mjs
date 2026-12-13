/**
 * A small signed-distance ray marcher: primitives, lighting and supersampled output.
 * It exists to render this project's own mascot and bridge (see render.mjs).
 */

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const len = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
export const smin = (a, b, k) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
};

export const sphere = (x, y, z, r) => len(x, y, z) - r;

export function ellipsoid(x, y, z, rx, ry, rz) {
  const k0 = len(x / rx, y / ry, z / rz);
  const k1 = len(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

export function box(x, y, z, bx, by, bz, r = 0) {
  const qx = Math.abs(x) - bx + r;
  const qy = Math.abs(y) - by + r;
  const qz = Math.abs(z) - bz + r;
  return (
    len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
  );
}

/** A segment from a to b whose radius runs from r1 to r2. */
export function cone(x, y, z, ax, ay, az, bx, by, bz, r1, r2 = r1) {
  const px = x - ax, py = y - ay, pz = z - az;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return len(px - dx * h, py - dy * h, pz - dz * h) - mix(r1, r2, h);
}

/** Upright cylinder centred on the origin. */
export function cylinder(x, y, z, r, half, round = 0) {
  const dx = len(x, z) - r + round;
  const dy = Math.abs(y) - half + round;
  return Math.min(Math.max(dx, dy), 0) + len(Math.max(dx, 0), Math.max(dy, 0)) - round;
}

/** Upright cone with its base of radius r at y = 0 and its tip at y = h. */
export function spire(x, y, z, r, h) {
  const slope = h / len(h, r);
  return Math.max((len(x, z) - r * (1 - y / h)) * slope, -y);
}

const linear = (hex) =>
  [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
const cache = new Map();
export function rgb(hex) {
  let v = cache.get(hex);
  if (!v) cache.set(hex, (v = linear(hex)));
  return v;
}

const norm = (x, y, z) => {
  const l = len(x, y, z);
  return [x / l, y / l, z / l];
};
const SUN = norm(-0.45, 0.8, 0.62);

function normal(map, x, y, z) {
  const e = 0.0015;
  const a = map(x + e, y - e, z - e);
  const b = map(x - e, y - e, z + e);
  const c = map(x - e, y + e, z - e);
  const d = map(x + e, y + e, z + e);
  return norm(a - b - c + d, -a - b + c + d, -a + b - c + d);
}

function shadow(map, x, y, z) {
  let res = 1;
  let t = 0.02;
  for (let i = 0; i < 40 && t < 6; i++) {
    const h = map(x + SUN[0] * t, y + SUN[1] * t, z + SUN[2] * t);
    res = Math.min(res, (9 * h) / t);
    if (res < 0.001) return 0;
    t += clamp(h, 0.015, 0.3);
  }
  return clamp(res, 0, 1);
}

function occlusion(map, x, y, z, n) {
  let occ = 0;
  let weight = 1;
  for (let i = 1; i <= 5; i++) {
    const h = 0.035 * i;
    occ += (h - map(x + n[0] * h, y + n[1] * h, z + n[2] * h)) * weight;
    weight *= 0.75;
  }
  return clamp(1 - 2.2 * occ, 0, 1);
}

/**
 * Renders rows [y0, y1) of a scene to straight-alpha RGBA.
 * scene: { map(x,y,z), surface(x,y,z) -> {color,spec,shine,emit}, miss(origin,dir), bound:[x,y,z,r], steps? }
 */
export function renderRows(scene, camera, width, height, y0, y1, samples = 3) {
  const { eye, target, fov } = camera;
  const f = norm(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
  const r = norm(-f[2], 0, f[0]);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const span = Math.tan((fov * Math.PI) / 360);
  const out = new Uint8ClampedArray(width * (y1 - y0) * 4);
  const { map, bound } = scene;

  for (let py = y0; py < y1; py++) {
    for (let px = 0; px < width; px++) {
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const ndcX = ((2 * (px + (sx + 0.5) / samples)) / width - 1) * span * (width / height);
          const ndcY = (1 - (2 * (py + (sy + 0.5) / samples)) / height) * span;
          const d = norm(f[0] + r[0] * ndcX + u[0] * ndcY, f[1] + r[1] * ndcX + u[1] * ndcY, f[2] + r[2] * ndcX + u[2] * ndcY);

          // Skip to the bounding sphere; rays that miss it are background.
          const ox = eye[0] - bound[0], oy = eye[1] - bound[1], oz = eye[2] - bound[2];
          const b = ox * d[0] + oy * d[1] + oz * d[2];
          const disc = b * b - (ox * ox + oy * oy + oz * oz - bound[3] * bound[3]);
          let hit = false;
          let t = 0;
          if (disc > 0) {
            t = Math.max(0, -b - Math.sqrt(disc));
            const end = -b + Math.sqrt(disc);
            for (let i = 0; i < (scene.steps ?? 120) && t < end; i++) {
              const h = map(eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t);
              if (h < 0.0009 * Math.max(1, t * 0.2)) {
                hit = true;
                break;
              }
              t += h * 0.92;
            }
          }

          if (!hit) {
            const bg = scene.miss?.(eye, d);
            if (bg) {
              cr += bg[0] * bg[3];
              cg += bg[1] * bg[3];
              cb += bg[2] * bg[3];
              ca += bg[3];
            }
            continue;
          }

          const x = eye[0] + d[0] * t, y = eye[1] + d[1] * t, z = eye[2] + d[2] * t;
          const n = normal(map, x, y, z);
          const m = scene.surface(x, y, z);
          const color = m.color;
          const facing = n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2];
          const lit = facing > 0 ? facing * shadow(map, x + n[0] * 0.004, y + n[1] * 0.004, z + n[2] * 0.004) : 0;
          const ao = occlusion(map, x, y, z, n);
          const up = 0.5 + 0.5 * n[1];
          const ambient = [mix(0.5, 0.52, up), mix(0.36, 0.68, up), mix(0.3, 0.92, up)];
          const hv = norm(SUN[0] - d[0], SUN[1] - d[1], SUN[2] - d[2]);
          const spec = Math.pow(Math.max(0, n[0] * hv[0] + n[1] * hv[1] + n[2] * hv[2]), m.shine) * m.spec * (lit > 0 ? 1 : 0);
          const fres = Math.pow(1 - Math.max(0, -(n[0] * d[0] + n[1] * d[1] + n[2] * d[2])), 3);
          const sun = [1.5, 1.34, 1.14];
          const rim = [0.55, 0.78, 1];
          const px3 = [0, 1, 2].map((k) => {
            const c = color[k] * (sun[k] * lit + ambient[k] * ao * 0.8) + spec * sun[k] + fres * ao * 0.28 * rim[k] + color[k] * (m.emit ?? 0);
            return Math.pow(clamp((c / (1 + 0.14 * c)) * 1.1, 0, 1), 1 / 2.2);
          });
          cr += px3[0];
          cg += px3[1];
          cb += px3[2];
          ca += 1;
        }
      }
      const i = ((py - y0) * width + px) * 4;
      if (ca > 0) {
        out[i] = (cr / ca) * 255;
        out[i + 1] = (cg / ca) * 255;
        out[i + 2] = (cb / ca) * 255;
        out[i + 3] = (ca / (samples * samples)) * 255;
      }
    }
  }
  return out;
}
