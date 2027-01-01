import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it("generates stable SHA-256 checksums for distributable files only", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "poe2-checksums-"));
  try {
    writeFileSync(path.join(folder, "POE2Planner-Test.exe"), "abc");
    writeFileSync(path.join(folder, "POE2Planner-Test.AppImage"), "");
    writeFileSync(path.join(folder, ".env.local"), "not-an-artifact");
    writeFileSync(path.join(folder, "builder-output.yml"), "not-an-artifact");
    mkdirSync(path.join(folder, "linux-unpacked"));
    const run = () => execFileSync(process.execPath, ["scripts/release-checksums.mjs", folder]);
    run();
    run();
    expect(readFileSync(path.join(folder, "SHA256SUMS.txt"), "utf8")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  POE2Planner-Test.AppImage\n" +
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  POE2Planner-Test.exe\n"
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it("stages compiled app files and leaves developer config and databases out", () => {
  const root = mkdtempSync(path.join(tmpdir(), "poe2-release-stage-"));
  try {
    for (const dir of ["scripts", "dist/main", "dist/preload", "dist/renderer/assets", "assets/desktop"]) {
      mkdirSync(path.join(root, dir), { recursive: true });
    }
    writeFileSync(path.join(root, "scripts/stage-desktop.mjs"), readFileSync("scripts/stage-desktop.mjs"));
    writeFileSync(path.join(root, "package.json"), JSON.stringify({
      name: "poe2-planner", version: "1.0.0", main: "dist/main/index.cjs"
    }));
    const ship = [
      "dist/main/index.cjs", "dist/preload/index.cjs", "dist/preload/trade-live-bridge.cjs", "dist/renderer/index.html",
      "dist/renderer/assets/index-fixture.js", "assets/desktop/icon.png",
      "assets/desktop/tray.png", "assets/desktop/trayTemplate.png", "assets/desktop/trayTemplate@2x.png"
    ];
    const exclude = [".env.local", "dist/main/.env.local", "dist/renderer/assets/poe2planner.sqlite", "assets/desktop/key.sqlite"];
    for (const file of [...ship, ...exclude]) writeFileSync(path.join(root, file), file);
    execFileSync(process.execPath, [path.join(root, "scripts/stage-desktop.mjs")]);
    const stage = path.join(root, "dist/release-app");
    for (const file of ship) expect(readFileSync(path.join(stage, file), "utf8")).toBe(file);
    for (const file of exclude) expect(() => readFileSync(path.join(stage, file))).toThrow(/ENOENT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
