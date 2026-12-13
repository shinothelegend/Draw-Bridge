/**
 * Renders the mascot sprite sheet and the bridge frames into apps/web/public/art/.
 *
 *   node scripts/art/render.mjs            everything
 *   node scripts/art/render.mjs --preview  two small stills into data/art-preview/
 */
import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { bridge } from "./bridge.mjs";
import { renderRows } from "./lib.mjs";
import { contact, pip } from "./pip.mjs";

const PIP_CAMERA = { eye: [0, 0.75, 6.6], target: [0, 0.01, 0], fov: 18.6 };
const BRIDGE_CAMERA = { eye: [0, 4.4, 11.2], target: [0, 0.5, 0], fov: 27 };

function sceneFor(job) {
  if (job.kind === "pip") return { ...pip(job.pose), miss: contact, bound: [0, 0, 0, 1.45], steps: 90 };
  return { ...bridge(job.pose), bound: [0, 0.5, 0, 5.4], steps: 150 };
}

if (!isMainThread) {
  parentPort.on("message", (job) => {
    const camera = job.kind === "pip" ? PIP_CAMERA : BRIDGE_CAMERA;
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

  // Mascot sheet: three rows of head turns (up, level, down) and one row of actions.
  const SIZE = 320;
  const yaws = [-36, -24, -12, 0, 12, 24, 36];
  const poses = [
    ...[-13, 0, 14].flatMap((pitch) => yaws.map((yaw) => ({ yaw, pitch }))),
    { eyes: "shut" },
    { yaw: -10, right: 122, eyes: "happy" },
    { yaw: -10, right: 152, eyes: "happy" },
    { mouth: true },
    { yaw: -30, left: 92 },
    { brows: true, pitch: 6, left: 40, right: 40 },
    { eyes: "happy", mouth: true, left: 110, right: 110 },
  ];
  const cells = await renderAll(poses.map((pose) => ({ kind: "pip", pose, width: SIZE, height: SIZE, samples: 3 })));
  await sharp({ create: { width: SIZE * 7, height: SIZE * 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(cells.map((data, i) => ({ input: data, raw: { width: SIZE, height: SIZE, channels: 4 }, left: (i % 7) * SIZE, top: Math.floor(i / 7) * SIZE })))
    .webp({ quality: 84, alphaQuality: 90 })
    .toFile(join(out, "pip.webp"));
  console.log(`pip.webp: ${poses.length} poses`);

  const angles = [0, 9, 18, 27, 36, 45, 54, 62];
  const [W, H] = [1200, 640];
  const stills = await renderAll(angles.map((angle) => ({ kind: "bridge", pose: { angle, gate: angle === 62 }, width: W, height: H, samples: 2 })));
  for (const [i, data] of stills.entries()) {
    await raw(data, W, H).webp({ quality: 82, alphaQuality: 90 }).toFile(join(out, `bridge-${angles[i]}.webp`));
  }
  console.log(`bridge frames: ${angles.join(", ")}`);
}
