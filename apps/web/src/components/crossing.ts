/**
 * Where a crossing Pip is at a given moment, in the bridge scene's own coordinates, and where
 * that lands on the rendered picture. Geometry and cameras match scripts/art/.
 */

export interface Walker {
  x: number;
  /** Cell of public/art/pip-walk.webp, one full stride laid out six to a row. */
  frame: number;
  opacity: number;
}

/** A Pip against the bridge: world units per unit of the bird. */
const SCALE = 0.52;
const FRAMES = 12;
/** Ground covered in one stride (REACH in pip.mjs, seen at 66 degrees), so planted feet never skate. */
const STRIDE = 4 * 0.26 * Math.sin((66 * Math.PI) / 180) * SCALE;
const PACE = 0.66;
const START = -3.45;
const END = 3.45;
const REST = 0.6;
const CROSSING = (END - START) / PACE;

/** Top of the walking surface: the stone banks, then one step up to the planks. */
function ground(x: number): number {
  const up = Math.max(0, Math.min(1, (1.74 - Math.abs(x)) / 0.12));
  return 0.21 + 0.065 * up;
}

/** offset: this Pip's place in the line, 0 to 1. */
export function stateAt(time: number, offset: number): Walker {
  const cycle = CROSSING + REST;
  const t = (time + offset * cycle) % cycle;
  const walked = t * PACE;
  return {
    x: START + Math.min(walked, END - START),
    frame: Math.floor((walked / STRIDE) * FRAMES) % FRAMES,
    opacity: Math.max(0, Math.min(1, t / 0.6, (CROSSING - t) / 0.6)),
  };
}

// The bridge camera: eye (0, 4.4, 11.2) looking at (0, 0.5, 0) with a 27 degree field of view.
const LENGTH = Math.hypot(3.9, 11.2);
const FY = -3.9 / LENGTH;
const FZ = -11.2 / LENGTH;
const SPAN = Math.tan((27 * Math.PI) / 360);
const ASPECT = 1200 / 640;
/** Walking line across the deck. */
const LINE = 0.2;
/** Height of one sprite cell in world units, and of the feet within it. */
const CELL = 2.328 * SCALE;
const FEET = 0.934;

export function place(el: HTMLElement | null | undefined, w: Walker): void {
  if (!el) return;
  const dy = ground(w.x) - 4.4, dz = LINE - 11.2;
  const depth = dy * FY + dz * FZ;
  const across = w.x / depth / (SPAN * ASPECT);
  const up = (dy * -FZ + dz * FY) / depth / SPAN;
  // Fractions of the picture's width (the cell) and height (where the feet go).
  const width = CELL / (2 * SPAN * depth) / ASPECT;
  const left = (across + 1) / 2 - width / 2;
  const top = (1 - up) / 2 - width * ASPECT * FEET;
  el.style.width = `${width * 100}%`;
  // Moved by transform, in units of its own size, so it glides without snapping to pixels.
  el.style.transform = `translate(${(left / width) * 100}%, ${(top / (width * ASPECT)) * 100}%)`;
  el.style.backgroundPosition = `${((w.frame % 6) / 5) * 100}% ${Math.floor(w.frame / 6) * 100}%`;
  el.style.opacity = String(w.opacity);
}
