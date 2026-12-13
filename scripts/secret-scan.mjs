#!/usr/bin/env node
// Fails when a CoinGecko key, a Solana keypair or a private key would be committed.
//   node scripts/secret-scan.mjs            staged changes (pre-commit)
//   node scripts/secret-scan.mjs --history  every commit in the repository
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

const RULES = [
  ["CoinGecko API key", /CG-[A-Za-z0-9]{20,}/],
  ["Solana keypair array", /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^([A-Z_]*(?:KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL)[A-Z_]*)=(.{8,})$/.exec(line.trim());
    if (m) {
      const value = m[2].replace(/^["']|["']$/g, "");
      RULES.push([`value of ${m[1]}`, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))]);
    }
  }
}

const findings = [];
const check = (where, text) => {
  for (const [name, re] of RULES) if (re.test(text)) findings.push(`${where}: ${name}`);
};

if (process.argv.includes("--history")) {
  check("git history", git("log", "--all", "-p", "--no-color"));
} else {
  const files = git("diff", "--cached", "--name-only", "--diff-filter=ACMR").split("\n").filter(Boolean);
  for (const file of files) {
    if (/(^|\/)\.env($|\.(?!example$))|(^|\/)secrets\//.test(file)) findings.push(`${file}: secret file staged`);
    check(file, git("show", `:${file}`));
  }
}

if (findings.length) {
  console.error(`secret scan failed\n  ${findings.join("\n  ")}`);
  process.exit(1);
}
console.log("secret scan clean");
