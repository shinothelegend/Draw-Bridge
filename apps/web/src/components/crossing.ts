/**
 * Where a crossing Pip is at a given moment, in the bridge scene's own coordinates, and where
 * that lands on the rendered picture. Geometry and camera match scripts/art/bridge.mjs and
 * render.mjs.
 */

export interface Walker {
  x: number;
  y: number;
  /** Cell of public/art/pip-walk.webp: 0-7 walk, 8 crouch, 9 leap, 10 glide, 11 land. */
  frame: number;
  tilt: number;
  opacity: number;
  /** In the air, so nothing on the bridge hides it. */
  above: boolean;
}

type Point = readonly [number, number];
interface Leg {
  kind: "walk" | "crouch" | "leap" | "land";
  from: Point;
  to: Point;
  seconds: number;
  tilt: number;
}

const PIVOT = 1.62;
const LEAF = 1.6;
const DECK = 0.2;
const START: Point = [-3.45, 0.21];
const END: Point = [3.45, 0.21];
const LANDING: Point = [2.35, 0.21];
const PACE = 1.05;
const REST = 0.5;

const walk = (from: Point, to: Point, tilt = 0): Leg => ({
  kind: "walk",
  from,
  to,
  tilt,
  seconds: Math.hypot(to[0] - from[0], to[1] - from[1]) / PACE,
});

function route(degrees: number): Leg[] {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  /** A point on the walking surface of the left leaf, d along it from the pivot. */
  const left = (d: number): Point => [-(PIVOT - (d * c - 0.075 * s)), DECK + d * s + 0.075 * c];
  const right = ([x, y]: Point): Point => [-x, y];
  const [root, tip] = [left(0), left(LEAF)];
  const lean = degrees * 0.45;
  const onto = [walk(START, root), walk(root, tip, -lean)];
  if (degrees <= 12) {
    return [...onto, walk(tip, right(tip)), walk(right(tip), right(root), lean), walk(right(root), END)];
  }
  // Raised: a pause at the edge, then over the gap like a sheep over a fence.
  return [
    ...onto,
    { kind: "crouch", from: tip, to: tip, seconds: 0.4, tilt: -lean },
    { kind: "leap", from: tip, to: LANDING, seconds: 1.15, tilt: 0 },
    { kind: "land", from: LANDING, to: LANDING, seconds: 0.3, tilt: 0 },
    walk(LANDING, END),
  ];
}

export function stateAt(time: number, offset: number, degrees: number): Walker {
  const legs = route(degrees);
  const total = legs.reduce((sum, l) => sum + l.seconds, 0);
  const cycle = total + REST;
  let t = (time + offset * cycle) % cycle;
  const opacity = Math.max(0, Math.min(1, t / 0.5, (total - t) / 0.5));
  let walked = 0;
  for (const leg of legs) {
    if (t > leg.seconds) {
      t -= leg.seconds;
      if (leg.kind === "walk") walked += leg.seconds * PACE;
      continue;
    }
    const p = t / leg.seconds;
    const x = leg.from[0] + (leg.to[0] - leg.from[0]) * p;
    let y = leg.from[1] + (leg.to[1] - leg.from[1]) * p;
    if (leg.kind === "leap") {
      const height = 0.4 + 0.9 * Math.sin((degrees * Math.PI) / 180);
      y += 4 * height * p * (1 - p);
      return { x, y, frame: p < 0.35 ? 9 : 10, tilt: (p - 0.5) * 26, opacity, above: true };
    }
    const frame = leg.kind === "crouch" ? 8 : leg.kind === "land" ? 11 : Math.floor((walked + t * PACE) * 6.5) % 8;
    return { x, y, frame, tilt: leg.tilt, opacity, above: false };
  }
  return { x: END[0], y: END[1], frame: 0, tilt: 0, opacity: 0, above: false };
}

// The bridge camera: eye (0, 4.4, 11.2) looking at (0, 0.5, 0) with a 27 degree field of view.
const LENGTH = Math.hypot(3.9, 11.2);
const FY = -3.9 / LENGTH;
const FZ = -11.2 / LENGTH;
const SPAN = Math.tan((27 * Math.PI) / 360);
const ASPECT = 1200 / 640;
/** Walking line across the deck, and the size of a Pip against the bridge. */
const LINE = 0.2;
const SIZE = 2.16 * 0.52;
/** Height of the feet within a sprite cell. */
const FEET = 0.93;

export function place(el: HTMLElement | null | undefined, w: Walker): void {
  if (!el) return;
  const dy = w.y - 4.4, dz = LINE - 11.2;
  const depth = dy * FY + dz * FZ;
  const across = w.x / depth / (SPAN * ASPECT);
  const up = (dy * -FZ + dz * FY) / depth / SPAN;
  const width = (SIZE / (2 * SPAN * depth) / ASPECT) * 100;
  el.style.width = `${width}%`;
  el.style.left = `${(across + 1) * 50 - width / 2}%`;
  el.style.top = `${(1 - up) * 50 - width * ASPECT * FEET}%`;
  el.style.backgroundPosition = `${((w.frame % 6) / 5) * 100}% ${Math.floor(w.frame / 6) * 100}%`;
  el.style.transform = `rotate(${w.tilt}deg)`;
  el.style.opacity = String(w.opacity);
  el.style.zIndex = w.above ? "3" : "1";
}
