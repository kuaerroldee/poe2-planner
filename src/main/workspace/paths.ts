import path from "node:path";

export interface ResolveUserDataDirOptions {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  homeDir: string;
  appDir: string;
}

function isInsideOrEqual(target: string, parent: string, platform: NodeJS.Platform): boolean {
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const resolvedTarget =
    platform === "win32" ? pathImpl.resolve(target).toLowerCase() : pathImpl.resolve(target);
  const resolvedParent =
    platform === "win32" ? pathImpl.resolve(parent).toLowerCase() : pathImpl.resolve(parent);

  const relative = pathImpl.relative(resolvedParent, resolvedTarget);
  return relative === "" || (!relative.startsWith("..") && !pathImpl.isAbsolute(relative));
}

export function resolveUserDataDir(options: ResolveUserDataDirOptions): string {
  const { platform, env, homeDir, appDir } = options;

  let resolved: string;
  if (platform === "win32") {
    const base =
      env.LOCALAPPDATA?.trim() ||
      env.APPDATA?.trim() ||
      path.win32.join(homeDir, "AppData", "Local");
    resolved = path.win32.join(base, "POE2Planner");
  } else if (platform === "darwin") {
    resolved = path.posix.join(homeDir, "Library", "Application Support", "POE2Planner");
  } else {
    const configHome = env.XDG_CONFIG_HOME?.trim() || path.posix.join(homeDir, ".config");
    resolved = path.posix.join(configHome, "poe2planner");
  }

  if (appDir && isInsideOrEqual(resolved, appDir, platform)) {
    throw new Error(
      `Refusing to store POE2Planner data inside the application directory (${appDir}).`
    );
  }

  return resolved;
}
