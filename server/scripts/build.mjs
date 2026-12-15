// Bundles the server for Vercel into a single plain-JavaScript file.
//
// Why bundle: Vercel's docs don't say whether its build handles relative
// imports ending in `.ts`, or a workspace package (@chat/shared) that exports
// TypeScript source. One bundled file sidesteps both: esbuild compiles our
// TypeScript, inlines @chat/shared and the npm dependencies, and writes
// dist/vercel.mjs. See docs/DECISIONS.md (007).
import { build } from "esbuild";

await build({
  entryPoints: ["src/vercel.ts"],
  outfile: "dist/vercel.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  // Some bundled dependencies (e.g. express) are CommonJS and call require().
  // ES modules have no `require`, so create one for them.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  // Optional native add-ons that `ws` tries to load inside try/catch. We don't
  // install them, so leave the require() calls alone instead of bundling.
  external: ["bufferutil", "utf-8-validate"],
});

console.log("[build] wrote dist/vercel.mjs");
