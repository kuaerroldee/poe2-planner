import { build } from "esbuild";
import { builtinModules } from "node:module";

const nodeExternals = builtinModules.flatMap((mod) => [mod, `node:${mod}`]);

await Promise.all([
  build({
    entryPoints: ["src/main/index.ts"],
    outfile: "dist/main/index.cjs",
    platform: "node",
    format: "cjs",
    target: "node22",
    bundle: true,
    sourcemap: true,
    external: ["electron", ...nodeExternals]
  }),
  build({
    entryPoints: ["src/preload/index.ts"],
    outfile: "dist/preload/index.cjs",
    platform: "node",
    format: "cjs",
    target: "node22",
    bundle: true,
    sourcemap: true,
    external: ["electron", ...nodeExternals]
  }),
  build({
    entryPoints: ["src/preload/trade-live-bridge.ts"],
    outfile: "dist/preload/trade-live-bridge.cjs",
    platform: "node",
    format: "cjs",
    target: "node22",
    bundle: true,
    sourcemap: true,
    external: ["electron", ...nodeExternals]
  })
]);
