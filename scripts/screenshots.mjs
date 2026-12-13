/**
 * Captures the README screenshots from a running deployment, with whatever it shows at that moment.
 *
 *   node scripts/screenshots.mjs https://draw-bridge-three.vercel.app
 *
 * Needs Chrome; set CHROME to its path if it is not in the default Windows location.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const cluster = JSON.parse(readFileSync("config/cluster.devnet.json", "utf8"));
const mint = JSON.parse(readFileSync("config/mint_map.json", "utf8"))[0].mainnetMint;
const shots = [
  // Shorter, so that the guide in the corner sits above the figures and not on them.
  { name: "home", path: "/", height: 1000 },
  { name: "depth", path: "/depth" },
  { name: "vault", path: `/vaults/${cluster.vaults[0].address}` },
  {
    name: "verify",
    path: `/depth/${mint}`,
    run: `(async () => {
      const button = [...document.querySelectorAll("button")].find((b) => /recompute/i.test(b.textContent));
      button.click();
      await new Promise((r) => setTimeout(r, 9000));
      button.closest(".plate").scrollIntoView({ block: "center", behavior: "instant" });
    })()`,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "shots-"));
const chrome = spawn(
  process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "--hide-scrollbars", "about:blank"],
  { stdio: "ignore" },
);

try {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    await sleep(200);
    page = await fetch("http://127.0.0.1:9333/json/list")
      .then((r) => r.json())
      .then((tabs) => tabs.find((t) => t.type === "page"), () => undefined);
  }
  if (!page) throw new Error("Chrome did not start");

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  };
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });

  mkdirSync("docs/screenshots", { recursive: true });
  for (const shot of shots) {
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: shot.height ?? 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: base + shot.path });
    await sleep(9000);
    if (shot.run) await send("Runtime.evaluate", { expression: shot.run, awaitPromise: true });
    await sleep(2000);
    const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    writeFileSync(`docs/screenshots/${shot.name}.jpg`, Buffer.from(data, "base64"));
    console.log(`docs/screenshots/${shot.name}.jpg`);
  }
  socket.close();
} finally {
  chrome.kill();
}
