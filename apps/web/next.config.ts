import type { NextConfig } from "next";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

const config: NextConfig = {
  transpilePackages: ["@drawbridge/core", "@drawbridge/sdk", "@drawbridge/runtime"],
  serverExternalPackages: ["pg"],
  // Anchor's browser bundle mentions fs on a path it never takes there.
  turbopack: { root, resolveAlias: { fs: { browser: "./src/lib/no-fs.ts" } } },
  outputFileTracingRoot: root,
  // Deployment addresses and constants are read from the repository at run time.
  outputFileTracingIncludes: { "/**": ["../../config/**", "../../pnpm-workspace.yaml"] },
  // The CoinGecko key is used by the attestor only; nothing here may read it.
  poweredByHeader: false,
  // The floating dev badge sat on top of the island; build errors still show their overlay.
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
