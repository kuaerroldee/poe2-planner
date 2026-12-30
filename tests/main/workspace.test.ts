import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openPlannerWorkspace, resolveUserDataDir } from "../../src/main/workspace";
import {
  createAltProfilePob2Xml,
  createSamplePob2Xml,
  encodePob2ShareCode
} from "../fixtures/pob2-xml";

const tempDirs: string[] = [];
function createTempUserDataDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "poe2planner-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveUserDataDir", () => {
  it("resolves Windows AppData Local path", () => {
    const dir = resolveUserDataDir({
      platform: "win32",
      env: { LOCALAPPDATA: "C:\\Users\\Errol\\AppData\\Local" },
      homeDir: "C:\\Users\\Errol",
      appDir: "C:\\Program Files\\POE2Planner"
    });
    expect(dir).toBe("C:\\Users\\Errol\\AppData\\Local\\POE2Planner");
  });

  it("falls back to APPDATA or homeDir on Windows when LOCALAPPDATA is unset", () => {
    expect(
      resolveUserDataDir({
        platform: "win32",
        env: { APPDATA: "C:\\Users\\Errol\\AppData\\Roaming" },
        homeDir: "C:\\Users\\Errol",
        appDir: "C:\\Program Files\\POE2Planner"
      })
    ).toBe("C:\\Users\\Errol\\AppData\\Roaming\\POE2Planner");

    expect(
      resolveUserDataDir({
        platform: "win32",
        env: {},
        homeDir: "C:\\Users\\Errol",
        appDir: "C:\\Program Files\\POE2Planner"
      })
    ).toBe("C:\\Users\\Errol\\AppData\\Local\\POE2Planner");
  });

  it("resolves macOS Application Support path", () => {
    const dir = resolveUserDataDir({
      platform: "darwin",
      env: {},
      homeDir: "/Users/errol",
      appDir: "/Applications/POE2Planner.app/Contents/Resources/app"
    });
    expect(dir).toBe("/Users/errol/Library/Application Support/POE2Planner");
  });

  it("resolves Linux XDG_CONFIG_HOME or ~/.config path", () => {
    expect(
      resolveUserDataDir({
        platform: "linux",
        env: { XDG_CONFIG_HOME: "/home/errol/.custom-config" },
        homeDir: "/home/errol",
        appDir: "/opt/poe2planner"
      })
    ).toBe("/home/errol/.custom-config/poe2planner");

    expect(
      resolveUserDataDir({
        platform: "linux",
        env: {},
        homeDir: "/home/errol",
        appDir: "/opt/poe2planner"
      })
    ).toBe("/home/errol/.config/poe2planner");
  });

  it("refuses to store data inside the application install directory", () => {
    expect(() =>
      resolveUserDataDir({
        platform: "linux",
        env: { XDG_CONFIG_HOME: "/opt/poe2planner/data" },
        homeDir: "/home/errol",
        appDir: "/opt/poe2planner"
      })
    ).toThrow(/application directory/i);

    expect(() =>
      resolveUserDataDir({
        platform: "win32",
        env: { LOCALAPPDATA: "C:\\Apps" },
        homeDir: "C:\\Users\\Errol",
        appDir: "C:\\Apps\\POE2Planner"
      })
    ).toThrow(/application directory/i);
  });
});

describe("openPlannerWorkspace", () => {
  it("creates SQLite database in userDataDir, seeds a default profile, and persists profile creation and selection across restarts", async () => {
    const userDataDir = path.join(createTempUserDataDir(), "nested");
    let now = new Date("2026-12-30T01:00:00.000Z");

    const ws1 = openPlannerWorkspace({ userDataDir, clock: () => now });
    expect(existsSync(path.join(userDataDir, "poe2planner.sqlite"))).toBe(true);

    const initial = await ws1.getWorkspaceState();
    expect(initial.userDataDir).toBe(userDataDir);
    expect(initial.profiles).toHaveLength(1);
    expect(initial.profiles[0]).toMatchObject({
      name: "Main Character",
      league: "Dawn of the Hunt",
      snapshotCount: 0,
      latestSnapshotAt: null
    });
    expect(initial.activeProfileId).toBe(initial.profiles[0]?.id);
    expect(initial.activeSnapshot).toBeNull();
    expect(initial.snapshotHistory).toEqual([]);

    now = new Date("2026-12-30T01:05:00.000Z");
    const afterCreate = await ws1.createProfile({ name: "  KaelStorm  ", league: "  Standard  " });
    expect(afterCreate.profiles).toHaveLength(2);
    const created = afterCreate.profiles.find((p) => p.name === "KaelStorm");
    expect(created).toMatchObject({ name: "KaelStorm", league: "Standard" });
    expect(afterCreate.activeProfileId).toBe(created?.id);

    const mainId = initial.profiles[0]!.id;
    const afterSwitchBack = await ws1.selectProfile(mainId);
    expect(afterSwitchBack.activeProfileId).toBe(mainId);
    await ws1.selectProfile(created!.id);

    await expect(ws1.createProfile({ name: "   ", league: "Standard" })).rejects.toThrow(/name/i);
    await expect(ws1.selectProfile("missing-profile-id")).rejects.toThrow(/profile/i);
    ws1.close();

    const ws2 = openPlannerWorkspace({ userDataDir, clock: () => now });
    const reopened = await ws2.getWorkspaceState();
    expect(reopened.profiles.map((p) => p.name)).toEqual(["Main Character", "KaelStorm"]);
    expect(reopened.activeProfileId).toBe(created!.id);
    ws2.close();
  });

  it("imports valid share-code and raw XML Snapshots with descending history and persists across restarts", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T01:00:00.000Z");

    const ws1 = openPlannerWorkspace({ userDataDir, clock: () => now });
    const initial = await ws1.getWorkspaceState();
    const profileId = initial.activeProfileId;

    const firstXml = createSamplePob2Xml({
      level: 85,
      stats: { FullDPS: 95000, TotalEHP: 22000, FireResist: 70, ColdResist: 75, LightningResist: 75, ChaosResist: 15, Str: 90, ReqStr: 96, Dex: 180, ReqDex: 170, Int: 138, ReqInt: 135, Spirit: 110, SpiritUnreserved: 10 }
    });
    const firstImport = await ws1.importSnapshot(profileId, encodePob2ShareCode(firstXml));
    expect(firstImport.ok).toBe(true);
    if (!firstImport.ok) return;
    expect(firstImport.snapshot.importedAt).toBe("2026-12-30T01:00:00.000Z");
    expect(firstImport.snapshot.build.level).toBe(85);
    expect(firstImport.snapshot.equippedItemCount).toBe(3);
    expect(firstImport.snapshot.skillGroupCount).toBe(2);
    expect(firstImport.snapshot.jewelCount).toBe(1);
    expect(firstImport.snapshot.passiveNodeCount).toBe(4);

    now = new Date("2026-12-30T01:20:00.000Z");
    const secondXml = createSamplePob2Xml({ level: 88 });
    const secondImport = await ws1.importSnapshot(profileId, secondXml);
    expect(secondImport.ok).toBe(true);
    if (!secondImport.ok) return;
    expect(secondImport.state.activeSnapshot?.build.level).toBe(88);
    expect(secondImport.state.activeSnapshot?.vitals.dps).toBe(142800);
    expect(secondImport.state.snapshotHistory.map((h) => h.level)).toEqual([88, 85]);
    expect(secondImport.state.snapshotHistory.map((h) => h.importedAt)).toEqual([
      "2026-12-30T01:20:00.000Z",
      "2026-12-30T01:00:00.000Z"
    ]);
    ws1.close();

    const ws2 = openPlannerWorkspace({ userDataDir, clock: () => now });
    const reopened = await ws2.getWorkspaceState();
    expect(reopened.activeSnapshot?.build.level).toBe(88);
    expect(reopened.activeSnapshot?.items).toHaveLength(3);
    expect(reopened.activeSnapshot?.skills).toHaveLength(2);
    expect(reopened.activeSnapshot?.jewels).toHaveLength(1);
    expect(reopened.activeSnapshot?.passiveTree.nodes).toEqual([1234, 5678, 9012, 26725]);
    expect(reopened.activeSnapshot?.notes).toContain("Immortal Defensive Swap");
    expect(reopened.snapshotHistory).toHaveLength(2);
    expect(reopened.profiles[0]?.snapshotCount).toBe(2);
    expect(reopened.profiles[0]?.latestSnapshotAt).toBe("2026-12-30T01:20:00.000Z");
    ws2.close();
  });

  it("isolates Snapshots per profile when switching between profiles", async () => {
    const userDataDir = createTempUserDataDir();
    const ws = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:00:00.000Z")
    });

    const initial = await ws.getWorkspaceState();
    const shadowId = initial.activeProfileId;
    await ws.importSnapshot(shadowId, createSamplePob2Xml());

    const withMonk = await ws.createProfile({ name: "KaelStorm", league: "Dawn of the Hunt" });
    const monkId = withMonk.activeProfileId;
    expect(withMonk.activeSnapshot).toBeNull();
    expect(withMonk.snapshotHistory).toEqual([]);

    await ws.importSnapshot(monkId, createAltProfilePob2Xml());
    const monkState = await ws.getWorkspaceState();
    expect(monkState.activeSnapshot?.build.className).toBe("Monk");
    expect(monkState.activeSnapshot?.vitals.dps).toBe(68200);

    const shadowState = await ws.selectProfile(shadowId);
    expect(shadowState.activeSnapshot?.build.className).toBe("Shadow");
    expect(shadowState.activeSnapshot?.vitals.dps).toBe(142800);
    ws.close();
  });

  it("rejects invalid or corrupted imports without modifying existing stored Snapshots", async () => {
    const userDataDir = createTempUserDataDir();
    const ws = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:00:00.000Z")
    });

    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    const valid = await ws.importSnapshot(profileId, createSamplePob2Xml());
    expect(valid.ok).toBe(true);

    const garbage = await ws.importSnapshot(profileId, "!!!not-a-pob-code!!!");
    expect(garbage.ok).toBe(false);
    if (!garbage.ok) expect(garbage.error.code).toBe("INVALID_SHARE_CODE");

    const malformed = await ws.importSnapshot(profileId, "<PathOfBuilding2><Build></PathOfBuilding2>");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error.code).toBe("INVALID_XML");

    const pob1 = await ws.importSnapshot(profileId, "<PathOfBuilding><Build level=\"90\"/></PathOfBuilding>");
    expect(pob1.ok).toBe(false);
    if (!pob1.ok) expect(pob1.error.code).toBe("UNSUPPORTED_ROOT");

    const afterFailures = await ws.getWorkspaceState();
    expect(afterFailures.snapshotHistory).toHaveLength(1);
    expect(afterFailures.activeSnapshot?.vitals.dps).toBe(142800);
    ws.close();
  });

  it("ignores relative env path overrides and handles backward clocks and double close safely", async () => {
    expect(
      resolveUserDataDir({
        platform: "linux",
        env: { XDG_CONFIG_HOME: "relative/config" },
        homeDir: "/home/errol",
        appDir: "/opt/poe2planner"
      })
    ).toBe("/home/errol/.config/poe2planner");

    expect(
      resolveUserDataDir({
        platform: "win32",
        env: { LOCALAPPDATA: "relative\\dir" },
        homeDir: "C:\\Users\\Errol",
        appDir: "C:\\Program Files\\POE2Planner"
      })
    ).toBe("C:\\Users\\Errol\\AppData\\Local\\POE2Planner");

    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T02:00:00.000Z");
    const ws = openPlannerWorkspace({ userDataDir, clock: () => now });
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(profileId, createSamplePob2Xml({ level: 88 }));
    now = new Date("2026-12-30T01:55:00.000Z");
    const olderTsResult = await ws.importSnapshot(profileId, createSamplePob2Xml({ level: 89 }));
    expect(olderTsResult.ok).toBe(true);
    if (olderTsResult.ok) {
      expect(olderTsResult.snapshot.build.level).toBe(89);
      expect(olderTsResult.snapshot.importedAt).toBe("2026-12-30T01:55:00.000Z");
    }

    ws.close();
    expect(() => ws.close()).not.toThrow();
  });
});
