import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const stage = path.join(root, "dist", "release-app");

await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });

const rendererAssetsDir = "dist/renderer/assets";
const rendererAssets = await readdir(path.join(root, rendererAssetsDir), { withFileTypes: true });
const output = [
  "dist/main/index.cjs",
  "dist/preload/index.cjs",
  "dist/preload/trade-live-bridge.cjs",
  "dist/renderer/index.html",
  "assets/desktop/icon.png",
  "assets/desktop/tray.png",
  "assets/desktop/trayTemplate.png",
  "assets/desktop/trayTemplate@2x.png",
  ...rendererAssets
    .filter((file) => file.isFile() && /-[\w-]+\.(?:js|css|png|woff2)$/.test(file.name))
    .map(({ name }) => path.join(rendererAssetsDir, name))
];

for (const file of output) {
  const destination = path.join(stage, file);
  await mkdir(path.dirname(destination), { recursive: true });
  await copyFile(path.join(root, file), destination);
}
await writeFile(path.join(stage, "package.json"), JSON.stringify({
  name: manifest.name,
  version: manifest.version,
  description: "Local Path of Exile 2 upgrade planner",
  author: "POE2Planner contributors",
  desktopName: "poe2-planner.desktop",
  main: manifest.main,
  private: true
}, null, 2));
