/**
 * Writes secrets/vercel.env, to paste into a host's environment variable screen. The file holds
 * real keys and stays under secrets/, which is git-ignored. Nothing is printed but the names.
 *
 *   node scripts/vercel-env.mjs
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

process.loadEnvFile(".env");
if (!process.env.COINGECKO_API_KEY) throw new Error("COINGECKO_API_KEY is empty in .env");
let cron = process.env.CRON_SECRET;
if (!cron) {
  cron = randomBytes(24).toString("hex");
  appendFileSync(".env", `\n# Password for /api/cron/*\nCRON_SECRET=${cron}\n`);
}

const key = (path) => JSON.stringify(JSON.parse(readFileSync(path, "utf8")));
const attestors = readdirSync("secrets/attestors")
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => key(`secrets/attestors/${f}`));

const vars = {
  COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
  CRON_SECRET: cron,
  OPERATOR_SECRET: key("secrets/operator.json"),
  ATTESTOR_SECRETS: `[${attestors.join(",")}]`,
  FAUCET_SECRET: key("secrets/faucet.json"),
  NEXT_PUBLIC_REPO_URL: "https://github.com/shinothelegend/Draw-Bridge",
  ENABLE_EXPERIMENTAL_COREPACK: "1",
};
writeFileSync("secrets/vercel.env", Object.entries(vars).map(([n, v]) => `${n}=${v}\n`).join(""), { mode: 0o600 });
console.log(`secrets/vercel.env: ${Object.keys(vars).join(", ")}`);
