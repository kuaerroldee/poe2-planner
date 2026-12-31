import { constants } from "node:fs";
import { access, lstat, readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Pob2Installation, SetupCheckResult } from "../../shared/setup-api";
import type { Pob2Runtime } from "./process";

async function isFile(file: string, mode: number): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, mode);
    return true;
  } catch {
    return false;
  }
}

async function wrapperPath(folder: string): Promise<string | null> {
  const root = path.join(folder, "HeadlessWrapper.lua");
  const source = path.join(folder, "src", "HeadlessWrapper.lua");
  if (await isFile(root, constants.R_OK)) return root;
  return await isFile(source, constants.R_OK) ? source : null;
}

function isLuaJitName(file: string) {
  return /^luajit(?:[-.]\d[\w.-]*)?(?:\.exe)?$/i.test(path.basename(file));
}

export async function verifyPob2Installation(input: Pob2Installation): Promise<SetupCheckResult> {
  if (!path.isAbsolute(input.pob2Directory) || !path.isAbsolute(input.luaJitPath)) {
    return { status: "invalid", message: "Enter absolute paths to the PoB2 folder and LuaJIT executable." };
  }
  if (/[;?]/.test(input.pob2Directory)) {
    return { status: "invalid", message: "The PoB2 folder path cannot contain semicolons or question marks." };
  }
  if (!(await wrapperPath(input.pob2Directory))) {
    return { status: "invalid", message: "Could not read HeadlessWrapper.lua in the PoB2 folder or its src folder." };
  }
  if (!isLuaJitName(input.luaJitPath) || !(await isFile(input.luaJitPath, constants.X_OK))) {
    return { status: "invalid", message: "Could not find an executable LuaJIT file at that path." };
  }
  return { status: "ok", message: "PoB2 wrapper and executable LuaJIT file found." };
}

export async function canonicalInstallation(input: Pob2Installation): Promise<Pob2Installation | null> {
  if ((await verifyPob2Installation(input)).status !== "ok") return null;
  const [pob2Directory, luaJitPath] = await Promise.all([realpath(input.pob2Directory), realpath(input.luaJitPath)]);
  return /[;?]/.test(pob2Directory) ? null : { pob2Directory, luaJitPath };
}

async function gitRevision(root: string): Promise<string> {
  const dotGit = path.join(root, ".git");
  const head = (await readFile(path.join(dotGit, "HEAD"), "utf8").catch(() => "")).trim();
  const match = /^ref: (refs\/(?:heads|tags)\/[a-zA-Z0-9_./-]+)$/.exec(head);
  if (!match || match[1]!.split("/").includes("..")) return head;
  return (await readFile(path.join(dotGit, match[1]!), "utf8").catch(() => head)).trim();
}

export async function resolvePob2Runtime(
  saved: Pob2Installation | null, chosen: Pob2Installation | null
): Promise<Pob2Runtime | null> {
  if (!saved || !chosen || saved.pob2Directory !== chosen.pob2Directory || saved.luaJitPath !== chosen.luaJitPath) return null;
  const current = await canonicalInstallation(saved).catch(() => null);
  if (!current || current.pob2Directory !== chosen.pob2Directory || current.luaJitPath !== chosen.luaJitPath) return null;
  const wrapper = await wrapperPath(current.pob2Directory);
  if (!wrapper) return null;
  const cwd = path.dirname(wrapper);
  const roots = [...new Set([current.pob2Directory, cwd])];
  const luaPath = roots.flatMap((root) => [
    path.join(root, "runtime", "lua", "?.lua"),
    path.join(root, "runtime", "lua", "?", "init.lua"),
    path.join(root, "lua", "?.lua"),
    path.join(root, "lua", "?", "init.lua")
  ]).join(";");
  const nativeExtension = process.platform === "win32" ? "dll" : "so";
  const nativeRoots = [...roots.flatMap((root) => [
    path.join(root, "runtime", "lua"), path.join(root, "runtime"), path.join(root, "lua")
  ])];
  const luaCPath = nativeRoots.map((root) => path.join(root, `?.${nativeExtension}`)).join(";");
  const files = [current.luaJitPath, wrapper, path.join(cwd, "Launch.lua"), path.join(cwd, "GameVersions.lua"),
    path.join(cwd, "Modules", "Calcs.lua"), path.join(cwd, "Data", "ModCache.lua"),
    ...roots.map((root) => path.join(root, "manifest.xml")),
    ...nativeRoots.map((root) => path.join(root, `lua-utf8.${nativeExtension}`))];
  // Include local data or calculator edits that do not change the checkout's Git revision.
  const directoryState: Array<[string, number, number, number]> = [];
  const sourceDirs = ["Modules", "Classes", "Data", "TreeData"].map((dir) => path.join(cwd, dir));
  for (const dir of sourceDirs) {
    const paths = (await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []))
      .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && /\.(?:lua|bin)$/i.test(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name)).sort();
    for (let index = 0; index < paths.length; index += 64) {
      const entries = await Promise.all(paths.slice(index, index + 64).map(async (file) => {
        const info = await lstat(file).catch(() => null);
        return [file, info?.size ?? 0, info?.mtimeMs ?? 0, info?.ctimeMs ?? 0] as [string, number, number, number];
      }));
      directoryState.push(...entries);
    }
  }
  const identities = await Promise.all(files.map(async (file) => {
    const info = await stat(file).catch(() => null);
    return [file, info?.size, info?.mtimeMs, info?.ctimeMs];
  }));
  const revisions = await Promise.all(roots.map(gitRevision));
  const fingerprint = createHash("sha256").update(JSON.stringify([identities, revisions, directoryState])).digest("hex");
  return { executable: current.luaJitPath, cwd, luaPath, luaCPath, fingerprint };
}
