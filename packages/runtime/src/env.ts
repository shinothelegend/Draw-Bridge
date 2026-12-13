import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The workspace root, found by walking up from the current directory. */
export function repoRoot(from: string = process.cwd()): string {
  let dir = resolve(/*turbopackIgnore: true*/ from);
  while (!existsSync(join(/*turbopackIgnore: true*/ dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir) return resolve(/*turbopackIgnore: true*/ from);
    dir = parent;
  }
  return dir;
}

/** Loads `.env` from the workspace root. Variables already set in the process win. */
export function loadEnv(): void {
  const file = join(/*turbopackIgnore: true*/ repoRoot(), ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}

export const env = (name: string, fallback = ""): string => process.env[name]?.trim() || fallback;

export const readJson = <T>(relative: string): T =>
  JSON.parse(readFileSync(join(/*turbopackIgnore: true*/ repoRoot(), relative), "utf8")) as T;

export const databaseUrl = (): string =>
  env("DATABASE_URL", join(/*turbopackIgnore: true*/ repoRoot(), "data", "drawbridge.db"));
