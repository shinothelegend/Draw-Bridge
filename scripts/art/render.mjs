/**
 * Renders the mascot sprite sheets, the bridge frames and the island into apps/web/public/art/.
 *
 *   node scripts/art/render.mjs            everything
 *   node scripts/art/render.mjs guide walk surf bridge island   only the named sets
 *   node scripts/art/render.mjs --preview  two small stills into data/art-preview/
 */
import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { bridge } from "./bridge.mjs";
import { PALMS, crownOf, island } from "./island.mjs";
import { renderRows } from "./lib.mjs";
import { contact, pip } from "./pip.mjs";

const PIP_CAMERA = { eye: [0, 0.75, 6.6], target: [0, 0.01, 0], fov: 18.6 };
// Roomier than the guide's, so the hat stays in frame as the walker bobs. See FEET in crossing.ts.
const WALK_CAMERA = { eye: [0, 0.82, 6.6], target: [0, 0.08, 0], fov: 20 };
// Wider still, for the board and the outstretched wings.
const SURF_CAMERA = { eye: [0, 1.2, 6.6], target: [0, -0.04, 0], fov: 22.5 };
// bridge.tsx projects the walkers with the same camera: change both together.
const BRIDGE_CAMERA = { eye: [0, 4.4, 11.2], target: [0, 0.5, 0], fov: 27 };
const ISLAND_CAMERA = { eye: [0, 3.6, 10], target: [0.1, 1.05, 0], fov: 29 };
const CAMERAS = { pip: PIP_CAMERA, walk: WALK_CAMERA, surf: SURF_CAMERA, bridge: BRIDGE_CAMERA, island: ISLAND_CAMERA };

function sceneFor(job) {
  if (job.kind === "pip" || job.kind === "walk") return { ...pip(job.pose), miss: contact, bound: [0, 0, 0, 1.45], steps: 90 };
  // A surfer is over water, so it casts no shadow of its own.
  if (job.kind === "surf") return { ...pip(job.pose), bound: [0, 0, 0, 1.5], steps: 110 };
  if (job.kind === "island") return { ...island(job.pose), bound: [0.1, 1, 0, 3.6], steps: 170 };
  return { ...bridge(job.pose), bound: [0, 0.5, 0, 5.4], steps: 150 };
}

if (!isMainThread) {
  parentPort.on("message", (job) => {
    const camera = CAMERAS[job.kind];
    const data = renderRows(sceneFor(job), camera, job.width, job.height, job.y0, job.y1, job.samples);
    parentPort.postMessage({ data }, [data.buffer]);
  });
} else {
  await main();
}

/** Splits every frame into bands and feeds them to one worker per core. */
async function renderAll(jobs) {
  const frames = jobs.map((j) => Buffer.alloc(j.width * j.height * 4));
  const queue = [];
  jobs.forEach((job, frame) => {
    for (let y0 = 0; y0 < job.height; y0 += 40) queue.push({ frame, job: { ...job, y0, y1: Math.min(job.height, y0 + 40) } });
  });
  const workers = Array.from({ length: Math.max(1, availableParallelism() - 1) }, () => new Worker(new URL(import.meta.url)));
  await Promise.all(
    workers.map(
      (worker) =>
        new Promise((resolve, reject) => {
          worker.on("error", reject);
          const next = () => {
            const task = queue.pop();
            if (!task) return void worker.terminate().then(resolve);
            worker.once("message", ({ data }) => {
              frames[task.frame].set(data, task.job.y0 * task.job.width * 4);
              next();
            });
            worker.postMessage(task.job);
          };
          next();
        }),
    ),
  );
  return frames;
}

async function main() {
  const { default: sharp } = await import("sharp");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const preview = process.argv.includes("--preview");
  const out = join(root, preview ? "data/art-preview" : "apps/web/public/art");
  mkdirSync(out, { recursive: true });
  const raw = (data, width, height) => sharp(data, { raw: { width, height, channels: 4 } });

  if (preview) {
    const jobs = [
      { kind: "pip", pose: { yaw: -12 }, width: 400, height: 400, samples: 2 },
      { kind: "bridge", pose: { angle: 36 }, width: 900, height: 480, samples: 2 },
    ];
    const [a, b] = await renderAll(jobs);
    await raw(a, 400, 400).png().toFile(join(out, "pip.png"));
    await raw(b, 900, 480).png().toFile(join(out, "bridge.png"));
    return;
  }

  const sets = process.argv.slice(2);
  const wanted = (name) => !sets.length || sets.includes(name);
  const sheet = async (file, cells, columns, size) => {
    await sharp({ create: { width: size * columns, height: size * Math.ceil(cells.length / columns), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(cells.map((data, i) => ({ input: data, raw: { width: size, height: size, channels: 4 }, left: (i % columns) * size, top: Math.floor(i / columns) * size })))
      .webp({ quality: 84, alphaQuality: 90 })
      .toFile(join(out, file));
    console.log(`${file}: ${cells.length} poses`);
  };
  const still = (data, width, height, file) => raw(data, width, height).webp({ quality: 82, alphaQuality: 90 }).toFile(join(out, file));

  if (wanted("guide")) {
    // Mascot sheet: three rows of head turns (up, level, down) and one row of actions.
    const SIZE = 320;
    const yaws = [-36, -24, -12, 0, 12, 24, 36];
    // Negative raises a wing away from the body; a positive angle would bury it.
    const poses = [
      ...[-13, 0, 14].flatMap((pitch) => yaws.map((yaw) => ({ yaw, pitch }))),
      { eyes: "shut" },
      { yaw: -10, right: -122, eyes: "happy" },
      { yaw: -10, right: -148, eyes: "happy" },
      { mouth: true },
      { yaw: -30, left: -55 },
      { brows: true, pitch: 6, left: -35, right: -35 },
      { eyes: "happy", mouth: true, left: -125, right: -125 },
    ];
    const cells = await renderAll(poses.map((pose) => ({ kind: "pip", pose, width: SIZE, height: SIZE, samples: 3 })));
    await sheet("pip.webp", cells, 7, SIZE);
  }

  // The crossing: one full stride of the walk, seen three-quarters on.
  if (wanted("walk")) {
    const poses = Array.from({ length: 12 }, (_, i) => ({ turn: 66, walk: i / 12 }));
    const cells = await renderAll(poses.map((pose) => ({ kind: "walk", pose, width: 256, height: 256, samples: 3 })));
    await sheet("pip-walk.webp", cells, 6, 256);
  }

  // The page transition: balancing on a board, wings beating out of step.
  if (wanted("surf")) {
    const poses = [[-68, -108], [-88, -92], [-106, -70], [-86, -90]].map(([left, right]) => ({ turn: 20, eyes: "happy", mouth: true, board: true, left, right }));
    const cells = await renderAll(poses.map((pose) => ({ kind: "surf", pose, width: 384, height: 384, samples: 3 })));
    await sheet("pip-surf.webp", cells, 4, 384);
  }

  if (wanted("bridge")) {
    const angles = [0, 9, 18, 27, 36, 45, 54, 62];
    const [W, H] = [1200, 640];
    // The near railings are only needed with the deck down, which is when it is crossed.
    for (const front of [false, true]) {
      const shown = front ? [0] : angles;
      const jobs = shown.map((angle) => ({ kind: "bridge", pose: { angle, gate: angle === 62, front }, width: W, height: H, samples: 2 }));
      for (const [i, data] of (await renderAll(jobs)).entries()) await still(data, W, H, `bridge-${front ? "front-" : ""}${shown[i]}.webp`);
    }
    console.log(`bridge frames: ${angles.join(", ")}`);
  }

  if (wanted("island")) {
    const [W, H] = [960, 800];
    const layers = ["base", "0", "1"];
    const stills = await renderAll(layers.map((layer) => ({ kind: "island", pose: { layer }, width: W, height: H, samples: 2 })));
    const names = ["island.webp", "island-crown-0.webp", "island-crown-1.webp"];
    for (const [i, data] of stills.entries()) await still(data, W, H, names[i]);
    // Where each crown sits in the picture, for the sway pivot in globals.css.
    for (const p of PALMS) console.log("crown at", project(ISLAND_CAMERA, crownOf(p), W / H));
  }
}

/** Percent position of a world point in a render. */
function project({ eye, target, fov }, p, aspect) {
  const unit = (v) => v.map((n) => n / Math.hypot(...v));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = unit(target.map((n, i) => n - eye[i]));
  const r = unit([-f[2], 0, f[0]]);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const v = p.map((n, i) => n - eye[i]);
  const span = Math.tan((fov * Math.PI) / 360);
  const x = dot(v, r) / dot(v, f) / (span * aspect);
  const y = dot(v, u) / dot(v, f) / span;
  return [((x + 1) * 50).toFixed(1) + "%", ((1 - y) * 50).toFixed(1) + "%"];
}
