import { constants } from "node:fs";
import { access, readFile, realpath, stat } from "node:fs/promises";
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
  const pointer = await readFile(dotGit, "utf8").catch(() => "");
  const matchPointer = /^gitdir: (.+)\s*$/m.exec(pointer);
  const gitDir = matchPointer ? path.resolve(root, matchPointer[1]!.trim()) : dotGit;
  const common = (await readFile(path.join(gitDir, "commondir"), "utf8").catch(() => "")).trim();
  const commonDir = common ? path.resolve(gitDir, common) : gitDir;
  const head = (await readFile(path.join(gitDir, "HEAD"), "utf8").catch(() => "")).trim();
  const match = /^ref: (refs\/(?:heads|tags)\/[^\s\\]+)$/.exec(head);
  if (!match || match[1]!.split("/").some((part) => part === "." || part === ".." || part === "")) return head;
  const ref = match[1]!;
  const loose = await readFile(path.join(commonDir, ref), "utf8").catch(() => "");
  if (loose) return loose.trim();
  const packed = await readFile(path.join(commonDir, "packed-refs"), "utf8").catch(() => "");
  return packed.split("\n").find((line) => line.endsWith(` ${ref}`))?.split(" ")[0] ?? head;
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
  const roots = path.basename(cwd) === "src" ? [path.dirname(cwd), cwd] : [cwd];
  const luaPath = roots.flatMap((root) => [
    path.join(root, "runtime", "lua", "?.lua"),
    path.join(root, "runtime", "lua", "?", "init.lua"),
    path.join(root, "lua", "?.lua"),
    path.join(root, "lua", "?", "init.lua")
  ]).join(";");
  const nativeExtension = process.platform === "win32" ? "dll" : "so";
  const luaCPath = roots.flatMap((root) => [
    path.join(root, "runtime", "lua"), path.join(root, "runtime"), path.join(root, "lua")
  ]).map((root) => path.join(root, `?.${nativeExtension}`)).join(";");
  const files = [current.luaJitPath, wrapper, ...roots.map((root) => path.join(root, "manifest.xml"))];
  const identities = await Promise.all(files.map(async (file) => {
    const info = await stat(file).catch(() => null);
    return [file, info?.size, info?.mtimeMs, info?.ctimeMs];
  }));
  const revisions = await Promise.all(roots.map(gitRevision));
  const fingerprint = createHash("sha256").update(JSON.stringify([identities, revisions])).digest("hex");
  return { executable: current.luaJitPath, cwd, luaPath, luaCPath, fingerprint };
}

export async function resolveWorkspacePob2Runtime(workspace: {
  adoptSavedPob2Installation(): Promise<void>;
  readSetup(): { settings: Pob2Installation | null };
  readChosenPob2Installation(): Pob2Installation | null;
}): Promise<Pob2Runtime | null> {
  await workspace.adoptSavedPob2Installation();
  return resolvePob2Runtime(workspace.readSetup().settings, workspace.readChosenPob2Installation());
}
