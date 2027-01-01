import { realpathSync } from "node:fs";
import path from "node:path";

export interface ResolveUserDataDirOptions {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  homeDir: string;
  appDir: string;
}

function getPathImpl(platform: NodeJS.Platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function normalizePath(target: string, platform: NodeJS.Platform): string {
  const resolved = getPathImpl(platform).resolve(target);
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

function absoluteEnvDir(
  candidate: string | undefined,
  platform: NodeJS.Platform
): string | undefined {
  const trimmed = candidate?.trim();
  if (!trimmed) return undefined;
  return getPathImpl(platform).isAbsolute(trimmed) ? trimmed : undefined;
}

function isInsideOrEqual(target: string, parent: string, platform: NodeJS.Platform): boolean {
  const pathImpl = getPathImpl(platform);
  const relative = pathImpl.relative(
    normalizePath(parent, platform),
    normalizePath(target, platform)
  );
  return relative === "" || (!relative.startsWith(`..${pathImpl.sep}`) && relative !== ".." && !pathImpl.isAbsolute(relative));
}

function resolveNativePath(target: string): string {
  try {
    return realpathSync.native(target);
  } catch (error) {
    const parent = path.dirname(target);
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === target) throw error;
    return path.join(resolveNativePath(parent), path.basename(target));
  }
}

export function assertNativeUserDataIsolation(userDataDir: string, installDir: string): void {
  if (isInsideOrEqual(resolveNativePath(userDataDir), resolveNativePath(installDir), process.platform)) {
    throw new Error(`Refusing to store POE2Planner data inside the application directory (${installDir}).`);
  }
}

export function resolveUserDataDir(options: ResolveUserDataDirOptions): string {
  const { platform, env, homeDir, appDir } = options;

  let resolved: string;
  if (platform === "win32") {
    const base =
      absoluteEnvDir(env.LOCALAPPDATA, platform) ??
      absoluteEnvDir(env.APPDATA, platform) ??
      path.win32.join(homeDir, "AppData", "Local");
    resolved = path.win32.join(base, "POE2Planner");
  } else if (platform === "darwin") {
    resolved = path.posix.join(homeDir, "Library", "Application Support", "POE2Planner");
  } else {
    const configHome =
      absoluteEnvDir(env.XDG_CONFIG_HOME, platform) ?? path.posix.join(homeDir, ".config");
    resolved = path.posix.join(configHome, "poe2planner");
  }

  if (appDir && isInsideOrEqual(resolved, appDir, platform)) {
    throw new Error(
      `Refusing to store POE2Planner data inside the application directory (${appDir}).`
    );
  }

  return resolved;
}
