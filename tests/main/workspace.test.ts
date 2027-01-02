import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Trade2Client } from "../../src/core/trade";
import { resolvePob2Runtime, resolveWorkspacePob2Runtime } from "../../src/main/pob2/installation";
import { createFinalistVerifier } from "../../src/main/pob2/verifier";
import { openPlannerWorkspace, resolveUserDataDir } from "../../src/main/workspace";
import { assertNativeUserDataIsolation } from "../../src/main/workspace/paths";
import { WORKSPACE_SCHEMA_SQL } from "../../src/main/workspace/schema";
import {
  createAltProfilePob2Xml,
  createDiffSnapshotPob2Xml,
  createSamplePob2Xml,
  createTargetBuildPob2Xml,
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

  it("refuses a native alias that resolves new data inside the installation", () => {
    const folder = createTempUserDataDir();
    const install = createTempUserDataDir();
    const alias = path.join(folder, "config-alias");
    symlinkSync(install, alias, process.platform === "win32" ? "junction" : "dir");
    expect(() => assertNativeUserDataIsolation(path.join(alias, "future", "poe2planner"), install))
      .toThrow(/application directory/i);
    expect(() => assertNativeUserDataIsolation(path.join(folder, "poe2planner"), install)).not.toThrow();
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

  it("migrates an existing #1 user_version=0 SQLite database to v5 without losing profiles or Snapshots, and rejects newer versions", async () => {
    const userDataDir = createTempUserDataDir();
    const dbPath = path.join(userDataDir, "poe2planner.sqlite");

    // Seed a real #1 database (user_version = 0) with 2 profiles, active selection, and 1 Snapshot.
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(WORKSPACE_SCHEMA_SQL);
    legacyDb
      .prepare(
        "INSERT INTO profiles (id, name, league, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run("p-main", "Legacy Main", "Dawn of the Hunt", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
    legacyDb
      .prepare(
        "INSERT INTO profiles (id, name, league, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run("p-alt", "Legacy Alt", "Standard", "2026-12-02T00:00:00.000Z", "2026-12-02T00:00:00.000Z");
    legacyDb
      .prepare("INSERT INTO app_state (key, value) VALUES (?, ?)")
      .run("active_profile_id", "p-alt");

    // Import one real Snapshot via workspace v1 schema directly into p-alt using a parsed fixture.
    const tempWsDir = createTempUserDataDir();
    const seedWs = openPlannerWorkspace({
      userDataDir: tempWsDir,
      clock: () => new Date("2026-12-03T00:00:00.000Z")
    });
    const seedId = (await seedWs.getWorkspaceState()).activeProfileId;
    await seedWs.importSnapshot(seedId, createDiffSnapshotPob2Xml());
    seedWs.close();
    const seedDb = new DatabaseSync(path.join(tempWsDir, "poe2planner.sqlite"));
    const snapRow = seedDb.prepare("SELECT * FROM snapshots LIMIT 1").get() as Record<string, unknown>;
    seedDb.close();

    legacyDb
      .prepare(
        `INSERT INTO snapshots (
           id, profile_id, imported_at, raw_xml, level, class_name, ascend_class_name, dps, ehp, parsed_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "snap-legacy",
        "p-alt",
        String(snapRow.imported_at),
        String(snapRow.raw_xml),
        Number(snapRow.level),
        String(snapRow.class_name),
        String(snapRow.ascend_class_name),
        Number(snapRow.dps),
        Number(snapRow.ehp),
        String(snapRow.parsed_json)
      );
    legacyDb.close();

    const ws = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:00:00.000Z")
    });
    const state = await ws.getWorkspaceState();
    expect(state.profiles.map((p) => p.name)).toEqual(["Legacy Main", "Legacy Alt"]);
    expect(state.activeProfileId).toBe("p-alt");
    expect(state.activeSnapshot?.id).toBe("snap-legacy");
    expect(state.activeTargetBuild).toBeNull();
    expect(state.milestoneBundles).toEqual([]);
    expect(state.upgradePlan).toBeNull();

    const saved = await ws.saveTargetBuild("p-alt", {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Equip Immortal swap together."
    });
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.state.upgradePlan?.queue.length).toBeGreaterThan(0);
    }
    ws.close();

    const checkDb = new DatabaseSync(dbPath);
    const versionRow = checkDb.prepare("PRAGMA user_version").get() as { user_version: number };
    expect(versionRow.user_version).toBe(5);
    checkDb.close();

    const futureDir = createTempUserDataDir();
    const futureDb = new DatabaseSync(path.join(futureDir, "poe2planner.sqlite"));
    futureDb.exec("PRAGMA user_version = 99;");
    futureDb.close();
    expect(() => openPlannerWorkspace({ userDataDir: futureDir })).toThrow(/schema version/i);
  });

  it("persists hybrid Target Builds, allows metadata updates without re-pasting XML, isolates profiles, and preserves prior state on invalid input", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T01:00:00.000Z");

    const ws1 = openPlannerWorkspace({ userDataDir, clock: () => now });
    const initial = await ws1.getWorkspaceState();
    const shadowId = initial.activeProfileId;

    const missingXml = await ws1.saveTargetBuild(shadowId, {
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "No build yet"
    });
    expect(missingXml.ok).toBe(false);
    if (!missingXml.ok) expect(missingXml.error.code).toBe("EMPTY_INPUT");

    await ws1.importSnapshot(shadowId, createDiffSnapshotPob2Xml());
    const saved = await ws1.saveTargetBuild(shadowId, {
      rawInput: encodePob2ShareCode(createTargetBuildPob2Xml()),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Immortal Version notes"
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.targetBuild.title).toBe("Peuget2 Immortal Whirling Blades");
    expect(saved.targetBuild.guideUrl).toBe("https://poe.ninja/poe2/pob/31d08");
    expect(saved.state.upgradePlan).not.toBeNull();

    // Update guide URL and notes without re-pasting PoB2 XML
    now = new Date("2026-12-30T01:10:00.000Z");
    const updated = await ws1.saveTargetBuild(shadowId, {
      title: "Peuget2 Whirling Blades v2",
      guideUrl: "https://mobalytics.gg/poe-2/builds/pueget2-shadow-league-starter",
      guideNotes: "Updated Immortal notes"
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.targetBuild.title).toBe("Peuget2 Whirling Blades v2");
    expect(updated.targetBuild.guideNotes).toBe("Updated Immortal notes");
    expect(updated.state.activeTargetBuild?.updatedAt).toBe("2026-12-30T01:10:00.000Z");

    // Invalid share code leaves existing Target Build intact
    const bad = await ws1.saveTargetBuild(shadowId, {
      rawInput: "!!!invalid-target!!!",
      guideUrl: "https://broken.example",
      guideNotes: "Should not save"
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("INVALID_SHARE_CODE");

    const stillSaved = await ws1.getWorkspaceState();
    expect(stillSaved.activeTargetBuild?.title).toBe("Peuget2 Whirling Blades v2");
    expect(stillSaved.activeTargetBuild?.guideNotes).toBe("Updated Immortal notes");

    // Metadata-only update with omitted title preserves custom title
    const preservedTitle = await ws1.saveTargetBuild(shadowId, {
      guideUrl: "https://mobalytics.gg/poe-2/builds/pueget2-shadow-league-starter",
      guideNotes: "Notes tweaked again"
    });
    expect(preservedTitle.ok).toBe(true);
    if (preservedTitle.ok) {
      expect(preservedTitle.targetBuild.title).toBe("Peuget2 Whirling Blades v2");
    }

    // Replacing PoB2 export with cleared title derives fallback title from the new export
    const replacedWithClearedTitle = await ws1.saveTargetBuild(shadowId, {
      rawInput: createTargetBuildPob2Xml(),
      title: "",
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Replaced target"
    });
    expect(replacedWithClearedTitle.ok).toBe(true);
    if (replacedWithClearedTitle.ok) {
      expect(replacedWithClearedTitle.targetBuild.title).toBe("Peuget2 Immortal Whirling Blades");
    }

    // Restore custom title for subsequent persistence check
    await ws1.saveTargetBuild(shadowId, {
      title: "Peuget2 Whirling Blades v2",
      guideUrl: "https://mobalytics.gg/poe-2/builds/pueget2-shadow-league-starter",
      guideNotes: "Updated Immortal notes"
    });

    // Profile isolation
    const withAlt = await ws1.createProfile({ name: "Alt Monk", league: "Standard" });
    expect(withAlt.activeTargetBuild).toBeNull();
    expect(withAlt.upgradePlan).toBeNull();
    ws1.close();

    // Persists across restart
    const ws2 = openPlannerWorkspace({ userDataDir, clock: () => now });
    const reopened = await ws2.selectProfile(shadowId);
    expect(reopened.activeTargetBuild?.title).toBe("Peuget2 Whirling Blades v2");
    expect(reopened.upgradePlan?.queue.length).toBeGreaterThan(0);
    ws2.close();
  });

  it("supports Milestone Bundle CRUD per profile and recomputes upgradePlan automatically", async () => {
    const userDataDir = createTempUserDataDir();
    const ws = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:00:00.000Z")
    });
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml({ spirit: 130 }));
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Immortal Defensive Swap"
    });

    const created = await ws.saveMilestoneBundle(profileId, {
      name: "Immortal Defensive Swap",
      notes: "Equip all three together at 160 Spirit.",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "gear:Amulet", "jewel:26725", "gear:Amulet"]
    });
    expect(created.milestoneBundles).toHaveLength(1);
    const bundle = created.milestoneBundles[0]!;
    expect(bundle.memberKeys).toEqual(["gear:Body Armour", "gear:Amulet", "jewel:26725"]);
    expect(created.upgradePlan?.milestoneBundles[0]?.status).toBe("locked");
    expect(
      created.upgradePlan?.queue.find((item) => item.key === "gear:Body Armour")?.bundleLocked
    ).toBe(true);

    // Edit bundle prerequisite downward to unlock
    const edited = await ws.saveMilestoneBundle(profileId, {
      id: bundle.id,
      name: "Immortal Defensive Swap",
      notes: "Unlocked early",
      prerequisites: { minSpirit: 120 },
      memberKeys: ["gear:Body Armour", "gear:Amulet", "jewel:26725"]
    });
    expect(edited.upgradePlan?.milestoneBundles[0]?.status).toBe("ready");
    expect(
      edited.upgradePlan?.queue.find((item) => item.key === "gear:Body Armour")?.bundleLocked
    ).toBe(false);
    expect(
      edited.upgradePlan?.queue.find((item) => item.key === "gear:Body Armour")?.priorityTier
    ).toBe("cap-fix");
    expect(
      edited.upgradePlan?.queue.find((item) => item.key === "jewel:26725")?.priorityTier
    ).toBe("milestone-ready");

    // Validation errors
    await expect(
      ws.saveMilestoneBundle(profileId, {
        name: "   ",
        notes: "",
        prerequisites: {},
        memberKeys: ["gear:Body Armour"]
      })
    ).rejects.toThrow(/name/i);
    await expect(
      ws.saveMilestoneBundle(profileId, {
        name: "Empty",
        notes: "",
        prerequisites: {},
        memberKeys: []
      })
    ).rejects.toThrow(/piece|member/i);

    ws.close();

    // Persistence across restart + delete
    const ws2 = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:05:00.000Z")
    });
    const afterReopen = await ws2.getWorkspaceState();
    expect(afterReopen.milestoneBundles).toHaveLength(1);
    const afterDelete = await ws2.deleteMilestoneBundle(profileId, bundle.id);
    expect(afterDelete.milestoneBundles).toEqual([]);
    expect(afterDelete.upgradePlan?.milestoneBundles).toEqual([]);
    expect(
      afterDelete.upgradePlan?.queue.find((item) => item.key === "gear:Body Armour")?.bundleId
    ).toBeNull();
    ws2.close();
  });

  it("migrates a v2 database cleanly to v5 preserving existing profiles, Snapshots, Target Builds, and Milestone Bundles", async () => {
    const userDataDir = createTempUserDataDir();
    const dbPath = path.join(userDataDir, "poe2planner.sqlite");
    const seedWs = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T01:00:00.000Z")
    });
    const profileId = (await seedWs.getWorkspaceState()).activeProfileId;
    await seedWs.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    await seedWs.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Keep me"
    });
    await seedWs.saveMilestoneBundle(profileId, {
      name: "Immortal Defensive Swap",
      notes: "Linked",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "gear:Amulet"]
    });
    seedWs.close();

    // Simulate a pre-existing v2 DB by dropping v3 tables and downgrading PRAGMA user_version to 2.
    const rawDb = new DatabaseSync(dbPath);
    rawDb.exec(`
      DROP TABLE IF EXISTS trade_catalog_cache;
      DROP TABLE IF EXISTS economy_rates_cache;
      DROP TABLE IF EXISTS slot_trade_filters;
      DROP TABLE IF EXISTS slot_trade_results_cache;
      PRAGMA user_version = 2;
    `);
    rawDb.close();

    const reopenedWs = openPlannerWorkspace({
      userDataDir,
      clock: () => new Date("2026-12-30T02:00:00.000Z")
    });
    const state = await reopenedWs.getWorkspaceState();
    expect(state.activeSnapshot?.build.className).toBe("Shadow");
    expect(state.activeTargetBuild?.guideNotes).toBe("Keep me");
    expect(state.milestoneBundles).toHaveLength(1);
    expect(state.economyRates).toBeNull();
    expect(state.slotFilters["gear:Ring 1"]?.showFirst).toBe("price");
    expect(state.slotFilters["gear:Ring 1"]?.watchEnabled).toBe(false);
    expect(state.slotSearchResults).toEqual({});
    reopenedWs.close();

    const verifyDb = new DatabaseSync(dbPath);
    expect((verifyDb.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(5);
    verifyDb.close();
  });

  it("caches Trade2 catalog (24h TTL) and poe.ninja economy rates (30m TTL) and refetches on expiry or force", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T10:00:00.000Z");

    const syncCatalog = vi.fn(async () => ({
      fetchedAt: now.toISOString(),
      leagues: ["Dawn of the Hunt", "Standard"],
      stats: [{ id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" }],
      itemBases: ["Ruby Ring"]
    }));
    const syncEconomyRates = vi.fn(async (league: string) => ({
      league,
      fetchedAt: now.toISOString(),
      exaltedPerDivine: 85,
      ratesInExalted: { exalted: 1, ex: 1, divine: 85, chaos: 3.5 },
      itemPricesInExalted: { "Greater Jeweller's Orb": 38 }
    }));
    const mockClient = {
      syncCatalog,
      syncEconomyRates,
      searchSlot: vi.fn()
    } as unknown as Trade2Client;

    const ws = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    const first = await ws.refreshMarketData(profileId, false);
    expect(syncCatalog).toHaveBeenCalledTimes(1);
    expect(syncEconomyRates).toHaveBeenCalledTimes(1);
    expect(first.economyRates?.exaltedPerDivine).toBe(85);
    expect(first.catalogStatus?.statCount).toBe(1);

    // Within both TTLs: zero extra network calls.
    now = new Date("2026-12-30T10:15:00.000Z");
    await ws.refreshMarketData(profileId, false);
    expect(syncCatalog).toHaveBeenCalledTimes(1);
    expect(syncEconomyRates).toHaveBeenCalledTimes(1);

    // After 31 min: economy refreshes, catalog still warm.
    now = new Date("2026-12-30T10:31:00.000Z");
    await ws.refreshMarketData(profileId, false);
    expect(syncCatalog).toHaveBeenCalledTimes(1);
    expect(syncEconomyRates).toHaveBeenCalledTimes(2);

    // Force refresh refetches both.
    await ws.refreshMarketData(profileId, true);
    expect(syncCatalog).toHaveBeenCalledTimes(2);
    expect(syncEconomyRates).toHaveBeenCalledTimes(3);
    ws.close();
  });

  it("searches slot listings, persists filters across restarts, clamps required floors, keeps cheapest price separate from browsing sort, and preserves watchEnabled on reset", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T10:00:00.000Z");

    const searchSlot = vi.fn(async () => ({
      searchId: "search-ring",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/search-ring",
      fetchedAt: now.toISOString(),
      warnings: [],
      offers: [
        {
          id: "viper",
          name: "Viper Band",
          baseType: "Ruby Ring",
          itemLevel: 81,
          corrupted: false,
          inPerson: false,
          seller: "s1",
          priceAmount: 28,
          priceCurrency: "exalted",
          normalizedPriceEx: 28,
          openSockets: 0,
          iconUrl: null,
          mods: { fire: 24, str: 24, life: 62, chaos: 19 },
          modLines: ["+24% to Fire Resistance", "+24 to Strength", "+62 to maximum Life"],
          dpsDelta: 6100,
          ehpDelta: 4320,
          whisper: "@s1 Viper Band",
          tradeUrl: "https://www.pathofexile.com/trade2"
        },
        {
          id: "dusk",
          name: "Dusk Loop",
          baseType: "Prismatic Ring",
          itemLevel: 83,
          corrupted: false,
          inPerson: false,
          seller: "s2",
          priceAmount: 38,
          priceCurrency: "exalted",
          normalizedPriceEx: 38,
          openSockets: 0,
          iconUrl: null,
          mods: { fire: 21, str: 22, es: 54, cold: 10, lightning: 10 },
          modLines: ["+21% to Fire Resistance", "+22 to Strength", "+54 to maximum Energy Shield"],
          dpsDelta: 7400,
          ehpDelta: 3980,
          whisper: "@s2 Dusk Loop",
          tradeUrl: "https://www.pathofexile.com/trade2"
        }
      ]
    }));

    const mockClient = {
      syncCatalog: vi.fn(async () => ({
        fetchedAt: now.toISOString(),
        leagues: ["Dawn of the Hunt"],
        stats: [
          { id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" },
          { id: "explicit.stat_str", text: "+# to Strength", type: "explicit" }
        ],
        itemBases: ["Ruby Ring", "Prismatic Ring"]
      })),
      syncEconomyRates: vi.fn(async (league: string) => ({
        league,
        fetchedAt: now.toISOString(),
        exaltedPerDivine: 85,
        ratesInExalted: { exalted: 1, ex: 1, divine: 85, chaos: 3.5 },
        itemPricesInExalted: {}
      })),
      searchSlot
    } as unknown as Trade2Client;

    const ws1 = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const profileId = (await ws1.getWorkspaceState()).activeProfileId;
    await ws1.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws1.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    await ws1.refreshMarketData(profileId, true);

    const searchState = await ws1.searchSlotListings(profileId, "gear:Ring 1", true);
    expect(searchSlot).toHaveBeenCalledTimes(1);
    const ringResult = searchState.slotSearchResults["gear:Ring 1"]!;
    expect(ringResult.cheapestEligibleEx).toBe(28);
    expect(ringResult.rankedOffers.map((o) => o.name)).toEqual(["Viper Band", "Dusk Loop"]);
    expect(
      searchState.upgradePlan?.queue.find((i) => i.key === "gear:Ring 1")?.estimatedCostEx
    ).toBe(28);

    // Change browsing sort to Most ES and turn on watchEnabled while attempting to lower fire floor to 0.
    const savedState = await ws1.saveSlotFilter(profileId, {
      upgradeKey: "gear:Ring 1",
      maxPriceEx: null,
      includeInPerson: false,
      minItemLevel: 0,
      minOpenSockets: 0,
      allowCorrupted: true,
      showFirst: "es",
      rankingMode: "",
      priorities: [],
      minScore: 0,
      minStats: { fire: 0 },
      weights: { fire: 1, str: 1, es: 0.5, life: 0.5 },
      watchEnabled: true
    });

    // Zero extra HTTP searches; floor clamped to 11; browsing order flips; cheapest plan price stays 28.
    expect(searchSlot).toHaveBeenCalledTimes(1);
    expect(savedState.slotFilters["gear:Ring 1"]?.minStats.fire).toBe(11);
    expect(savedState.slotFilters["gear:Ring 1"]?.watchEnabled).toBe(true);
    expect(savedState.slotSearchResults["gear:Ring 1"]?.rankedOffers.map((o) => o.name)).toEqual([
      "Dusk Loop",
      "Viper Band"
    ]);
    expect(savedState.slotSearchResults["gear:Ring 1"]?.cheapestEligibleEx).toBe(28);
    expect(
      savedState.upgradePlan?.queue.find((i) => i.key === "gear:Ring 1")?.estimatedCostEx
    ).toBe(28);
    ws1.close();

    // Persistence across restart + watch-preserving reset
    const ws2 = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const reopened = await ws2.getWorkspaceState();
    expect(reopened.slotFilters["gear:Ring 1"]?.showFirst).toBe("es");
    expect(reopened.slotFilters["gear:Ring 1"]?.watchEnabled).toBe(true);

    const afterReset = await ws2.resetSlotFilter(profileId, "gear:Ring 1");
    expect(afterReset.slotFilters["gear:Ring 1"]?.showFirst).toBe("price");
    expect(afterReset.slotFilters["gear:Ring 1"]?.watchEnabled).toBe(true);
    ws2.close();
  });

  it("re-normalizes cached offer prices when economy rates are refreshed or changed", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-30T10:00:00.000Z");
    let currentDivRate = 85;
    let ratesAvailable = false;

    const mockClient = {
      syncCatalog: vi.fn(async () => ({
        fetchedAt: now.toISOString(),
        leagues: ["Dawn of the Hunt"],
        stats: [{ id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" }],
        itemBases: ["Ruby Ring"]
      })),
      syncEconomyRates: vi.fn(async (league: string) => {
        if (!ratesAvailable) throw new Error("offline");
        return {
          league,
          fetchedAt: now.toISOString(),
          exaltedPerDivine: currentDivRate,
          ratesInExalted: { exalted: 1, ex: 1, divine: currentDivRate, div: currentDivRate, chaos: 3.5 },
          itemPricesInExalted: {}
        };
      }),
      searchSlot: vi.fn(async () => ({
        searchId: "search-div",
        tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Dawn%20of%20the%20Hunt/search-div",
        fetchedAt: now.toISOString(),
        warnings: [],
        offers: [
          {
            id: "div-ring",
            name: "Divine Band",
            baseType: "Ruby Ring",
            itemLevel: 82,
            corrupted: false,
            inPerson: false,
            seller: "s1",
            priceAmount: 2,
            priceCurrency: "divine",
            normalizedPriceEx: null,
            openSockets: 0,
            iconUrl: null,
            mods: { fire: 24, str: 24 },
            modLines: ["+24% to Fire Resistance", "+24 to Strength"],
            dpsDelta: null,
            ehpDelta: null,
            whisper: "@s1 Divine Band",
            tradeUrl: "https://www.pathofexile.com/trade2"
          }
        ]
      }))
    } as unknown as Trade2Client;

    const ws = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });

    const offlineState = await ws.searchSlotListings(profileId, "gear:Ring 1", true);
    expect(offlineState.slotSearchResults["gear:Ring 1"]?.cheapestEligibleEx).toBeNull();

    ratesAvailable = true;
    const at85 = await ws.refreshMarketData(profileId, true);
    expect(at85.slotSearchResults["gear:Ring 1"]?.cheapestEligibleEx).toBe(170);
    expect(at85.upgradePlan?.queue.find((i) => i.key === "gear:Ring 1")?.estimatedCostEx).toBe(170);

    currentDivRate = 100;
    now = new Date("2026-12-30T10:35:00.000Z");
    const at100 = await ws.refreshMarketData(profileId, true);
    expect(at100.slotSearchResults["gear:Ring 1"]?.cheapestEligibleEx).toBe(200);
    expect(at100.upgradePlan?.queue.find((i) => i.key === "gear:Ring 1")?.estimatedCostEx).toBe(200);
    ws.close();
  });

  it("persists standalone Mark Bought, Paste Item routing/ambiguity, bundle collect-then-apply, Undo/Revert, and Snapshot reconciliation across restarts", async () => {
    const userDataDir = createTempUserDataDir();
    let now = new Date("2026-12-31T01:00:00.000Z");

    const mockClient = {
      syncCatalog: vi.fn(async () => ({
        fetchedAt: now.toISOString(),
        leagues: ["Dawn of the Hunt"],
        stats: [],
        itemBases: ["Ruby Ring", "Sleek Jacket", "Emerald"]
      })),
      syncEconomyRates: vi.fn(async (league: string) => ({
        league,
        fetchedAt: now.toISOString(),
        exaltedPerDivine: 85,
        ratesInExalted: { exalted: 1, ex: 1, divine: 85, chaos: 3.5 },
        itemPricesInExalted: {}
      })),
      searchSlot: vi.fn(async (_league: string, payload: { query: { filters?: { type_filters?: { filters?: { category?: { option?: string } } } } } }) => {
        const category = payload.query.filters?.type_filters?.filters?.category?.option;
        if (category === "accessory.ring") {
          return {
            searchId: "ring-q",
            tradeUrl: "https://www.pathofexile.com/trade2",
            fetchedAt: now.toISOString(),
            warnings: [],
            offers: [
              {
                id: "viper",
                name: "Viper Band",
                baseType: "Ruby Ring",
                itemLevel: 81,
                corrupted: false,
                inPerson: false,
                seller: "s1",
                priceAmount: 28,
                priceCurrency: "exalted",
                normalizedPriceEx: 28,
                openSockets: 0,
                iconUrl: null,
                mods: { fire: 35, str: 16, life: 62 },
                modLines: ["+35% to Fire Resistance", "+16 to Strength", "+62 to maximum Life"],
                dpsDelta: 6200,
                ehpDelta: 1180,
                whisper: "@s1 Viper",
                tradeUrl: "https://www.pathofexile.com/trade2"
              }
            ]
          };
        }
        return {
          searchId: "armour-q",
          tradeUrl: "https://www.pathofexile.com/trade2",
          fetchedAt: now.toISOString(),
          warnings: [],
          offers: [
            {
              id: "mirage",
              name: "Mirage Shroud",
              baseType: "Sleek Jacket",
              itemLevel: 81,
              corrupted: false,
              inPerson: false,
              seller: "s2",
              priceAmount: 245,
              priceCurrency: "exalted",
              normalizedPriceEx: 245,
              openSockets: 2,
              iconUrl: null,
              mods: { spirit: 52, fire: 24 },
              modLines: ["Spirit: 52", "+52 to Spirit", "+24% to Fire Resistance"],
              dpsDelta: 2550,
              ehpDelta: 6340,
              whisper: "@s2 Mirage",
              tradeUrl: "https://www.pathofexile.com/trade2"
            }
          ]
        };
      })
    } as unknown as Trade2Client;

    const ws1 = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const profileId = (await ws1.getWorkspaceState()).activeProfileId;

    await ws1.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    await ws1.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    const withBundle = await ws1.saveMilestoneBundle(profileId, {
      name: "Immortal defensive swap",
      notes: "Collect armour and jewel first",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "jewel:26725", "passives:tree"]
    });
    const bundleId = withBundle.milestoneBundles[0]!.id;

    await ws1.refreshMarketData(profileId, true);
    await ws1.searchSlotListings(profileId, "gear:Ring 1", true);
    await ws1.searchSlotListings(profileId, "gear:Body Armour", true);

    // 1. Standalone Mark Bought updates vitals, clears Ring 1 deficits, and lowers remaining slots' Trade2 floors
    const afterRing = await ws1.markListingBought(profileId, {
      upgradeKey: "gear:Ring 1",
      offerId: "viper"
    });
    expect(afterRing.localOverlay.hasChanges).toBe(true);
    expect(afterRing.activeSnapshot?.vitals.resistances.fire).toBe(75);
    expect(afterRing.activeSnapshot?.vitals.attributes.str).toBeGreaterThanOrEqual(114);
    expect(afterRing.upgradePlan?.hardDeficits.some((d) => d.id === "resist-fire")).toBe(false);
    expect(afterRing.slotFilters["gear:Amulet"]?.minStats.fire ?? 0).toBe(0);
    expect(afterRing.upgradePlan?.queue.some((q) => q.key === "gear:Ring 1")).toBe(false);

    // Individual completeUpgradeStep refuses members of an incomplete bundle
    await expect(ws1.completeUpgradeStep(profileId, "passives:tree")).rejects.toThrow(/together/i);

    // 2. Marking a bundle member bought collects it WITHOUT changing Spirit
    const afterCollectArmour = await ws1.markListingBought(profileId, {
      upgradeKey: "gear:Body Armour",
      offerId: "mirage"
    });
    expect(afterCollectArmour.activeSnapshot?.vitals.spirit.total).toBe(130);
    expect(afterCollectArmour.localOverlay.collectedByKey["gear:Body Armour"]?.name).toBe("Mirage Shroud");
    await expect(ws1.applyMilestoneBundle(profileId, bundleId)).rejects.toThrow(/collect|locked/i);

    // 3. Ambiguous Paste Item returns candidateKeys; explicit jewel paste collects the second bundle piece
    const ambiguous = await ws1.pasteItem(profileId, {
      rawText: "Item Class: Rings\nRarity: Rare\nAsh Loop\nRuby Ring\n--------\nItem Level: 80\n--------\n+20% to Fire Resistance"
    });
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) {
      expect(ambiguous.error.code).toBe("AMBIGUOUS_SLOT");
      expect(ambiguous.error.candidateKeys).toContain("gear:Ring 2");
    }

    const pastedJewel = await ws1.pasteItem(profileId, {
      rawText: "Item Class: Jewels\nRarity: Rare\nGale Prism\nEmerald\n--------\nItem Level: 80\n--------\n8% of Damage taken Recouped as Life"
    });
    expect(pastedJewel.ok).toBe(true);
    if (!pastedJewel.ok) return;
    expect(pastedJewel.mode).toBe("collect-bundle-piece");
    expect(pastedJewel.state.activeSnapshot?.vitals.spirit.total).toBe(130);
    expect(
      pastedJewel.state.upgradePlan?.milestoneBundles.find((b) => b.id === bundleId)?.canApplyTogether
    ).toBe(true);

    // 4. Apply bundle atomically -> Spirit jumps to 182
    const afterApply = await ws1.applyMilestoneBundle(profileId, bundleId);
    expect(afterApply.activeSnapshot?.vitals.spirit.total).toBe(182);
    expect(afterApply.upgradePlan?.milestoneBundles.find((b) => b.id === bundleId)?.status).toBe("complete");
    ws1.close();

    // 5. Persistence across restart + Undo last + Revert + Snapshot reconciliation
    const ws2 = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const reopened = await ws2.getWorkspaceState();
    expect(reopened.localOverlay.changeCount).toBe(4);
    expect(reopened.activeSnapshot?.vitals.spirit.total).toBe(182);

    const undone = await ws2.undoLastLocalChange(profileId);
    expect(undone.localOverlay.changeCount).toBe(3);
    expect(undone.activeSnapshot?.vitals.spirit.total).toBe(130);
    expect(Object.keys(undone.localOverlay.collectedByKey)).toHaveLength(2);

    const reverted = await ws2.revertLocalChanges(profileId);
    expect(reverted.localOverlay.hasChanges).toBe(false);
    expect(reverted.activeSnapshot?.vitals.resistances.fire).toBe(64);

    // Fresh Snapshot clears overlay completely
    await ws2.markListingBought(profileId, { upgradeKey: "gear:Ring 1", offerId: "viper" });
    const synced = await ws2.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ spirit: 182, fireResist: 75, chaosResist: 50, str: 128, reqStr: 114 })
    );
    expect(synced.ok).toBe(true);
    if (synced.ok) {
      expect(synced.state.localOverlay.hasChanges).toBe(false);
      expect(synced.state.localOverlay.changeCount).toBe(0);
    }
    ws2.close();
  });

  it("ignores duplicate markListingBought and completeUpgradeStep appends and reports post-swap bundle lock reasons", async () => {
    const userDataDir = createTempUserDataDir();
    const now = new Date("2026-12-31T02:00:00.000Z");

    const mockClient = {
      syncCatalog: vi.fn(async () => ({
        fetchedAt: now.toISOString(),
        leagues: ["Dawn of the Hunt"],
        stats: [],
        itemBases: ["Ruby Ring", "Sleek Jacket"]
      })),
      syncEconomyRates: vi.fn(async (league: string) => ({
        league,
        fetchedAt: now.toISOString(),
        exaltedPerDivine: 85,
        ratesInExalted: { exalted: 1, ex: 1, divine: 85, chaos: 3.5 },
        itemPricesInExalted: {}
      })),
      searchSlot: vi.fn(async (_league: string, payload: { query: { filters?: { type_filters?: { filters?: { category?: { option?: string } } } } } }) => {
        const category = payload.query.filters?.type_filters?.filters?.category?.option;
        if (category === "accessory.ring") {
          return {
            searchId: "ring-dup",
            tradeUrl: "https://www.pathofexile.com/trade2",
            fetchedAt: now.toISOString(),
            warnings: [],
            offers: [
              {
                id: "viper",
                name: "Viper Band",
                baseType: "Ruby Ring",
                itemLevel: 81,
                corrupted: false,
                inPerson: false,
                seller: "s1",
                priceAmount: 28,
                priceCurrency: "exalted",
                normalizedPriceEx: 28,
                openSockets: 0,
                iconUrl: null,
                mods: { fire: 24 },
                modLines: ["+24% to Fire Resistance"],
                dpsDelta: null,
                ehpDelta: null,
                whisper: "@s1 Viper",
                tradeUrl: "https://www.pathofexile.com/trade2"
              },
              {
                id: "dusk",
                name: "Dusk Loop",
                baseType: "Ruby Ring",
                itemLevel: 82,
                corrupted: false,
                inPerson: false,
                seller: "s2",
                priceAmount: 35,
                priceCurrency: "exalted",
                normalizedPriceEx: 35,
                openSockets: 0,
                iconUrl: null,
                mods: { fire: 30 },
                modLines: ["+30% to Fire Resistance"],
                dpsDelta: null,
                ehpDelta: null,
                whisper: "@s2 Dusk",
                tradeUrl: "https://www.pathofexile.com/trade2"
              }
            ]
          };
        }
        return {
          searchId: "armour-low",
          tradeUrl: "https://www.pathofexile.com/trade2",
          fetchedAt: now.toISOString(),
          warnings: [],
          offers: [
            {
              id: "thin",
              name: "Thin Jacket",
              baseType: "Sleek Jacket",
              itemLevel: 80,
              corrupted: false,
              inPerson: false,
              seller: "s3",
              priceAmount: 20,
              priceCurrency: "exalted",
              normalizedPriceEx: 20,
              openSockets: 0,
              iconUrl: null,
              mods: { spirit: 5 },
              modLines: ["Spirit: 5"],
              dpsDelta: null,
              ehpDelta: null,
              whisper: "@s3 Thin",
              tradeUrl: "https://www.pathofexile.com/trade2"
            }
          ]
        };
      })
    } as unknown as Trade2Client;

    const ws = openPlannerWorkspace({ userDataDir, clock: () => now, tradeClient: mockClient });
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(
      profileId,
      createDiffSnapshotPob2Xml({ spirit: 170, fireResist: 64, chaosResist: 50, str: 120, reqStr: 114 })
    );
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });
    const withBundle = await ws.saveMilestoneBundle(profileId, {
      name: "Spirit swap",
      notes: "",
      prerequisites: { minSpirit: 180 },
      memberKeys: ["gear:Body Armour"]
    });
    const bundleId = withBundle.milestoneBundles[0]!.id;

    await ws.refreshMarketData(profileId, true);
    await ws.searchSlotListings(profileId, "gear:Ring 1", true);
    await ws.searchSlotListings(profileId, "gear:Body Armour", true);

    const firstBuy = await ws.markListingBought(profileId, { upgradeKey: "gear:Ring 1", offerId: "viper" });
    const dupBuy = await ws.markListingBought(profileId, { upgradeKey: "gear:Ring 1", offerId: "viper" });
    expect(firstBuy.localOverlay.changeCount).toBe(1);
    expect(dupBuy.localOverlay.changeCount).toBe(1);

    const replacedBuy = await ws.markListingBought(profileId, { upgradeKey: "gear:Ring 1", offerId: "dusk" });
    expect(replacedBuy.localOverlay.changeCount).toBe(2);

    const firstStep = await ws.completeUpgradeStep(profileId, "passives:tree");
    const dupStep = await ws.completeUpgradeStep(profileId, "passives:tree");
    expect(firstStep.localOverlay.changeCount).toBe(3);
    expect(dupStep.localOverlay.changeCount).toBe(3);

    const collectedArmour = await ws.markListingBought(profileId, {
      upgradeKey: "gear:Body Armour",
      offerId: "thin"
    });
    const dupCollect = await ws.markListingBought(profileId, {
      upgradeKey: "gear:Body Armour",
      offerId: "thin"
    });
    expect(collectedArmour.localOverlay.changeCount).toBe(4);
    expect(dupCollect.localOverlay.changeCount).toBe(4);

    const dexBundleState = await ws.saveMilestoneBundle(profileId, {
      id: bundleId,
      name: "Amulet swap",
      notes: "",
      prerequisites: { minDex: 185 },
      memberKeys: ["gear:Amulet"]
    });
    const dexBundleId = dexBundleState.milestoneBundles[0]!.id;
    const amuletRaw =
      "Item Class: Amulets\nRarity: Rare\nPlain Bead\nJade Amulet\n--------\nItem Level: 80\n--------\n+50 to maximum Life";
    const firstPaste = await ws.pasteItem(profileId, {
      rawText: amuletRaw,
      targetUpgradeKey: "gear:Amulet"
    });
    const dupPaste = await ws.pasteItem(profileId, {
      rawText: amuletRaw,
      targetUpgradeKey: "gear:Amulet"
    });
    expect(firstPaste.ok).toBe(true);
    expect(dupPaste.ok).toBe(true);
    if (firstPaste.ok && dupPaste.ok) {
      expect(firstPaste.state.localOverlay.changeCount).toBe(5);
      expect(dupPaste.state.localOverlay.changeCount).toBe(5);
    }
    await expect(ws.applyMilestoneBundle(profileId, dexBundleId)).rejects.toThrow(
      /still locked: Dex 170\/185/
    );

    const readyBundleState = await ws.saveMilestoneBundle(profileId, {
      id: dexBundleId,
      name: "Amulet swap",
      notes: "",
      prerequisites: {},
      memberKeys: ["gear:Amulet"]
    });
    expect(readyBundleState.upgradePlan?.milestoneBundles[0]?.canApplyTogether).toBe(true);
    const appliedOnce = await ws.applyMilestoneBundle(profileId, dexBundleId);
    const appliedTwice = await ws.applyMilestoneBundle(profileId, dexBundleId);
    expect(appliedOnce.localOverlay.changeCount).toBe(6);
    expect(appliedTwice.localOverlay.changeCount).toBe(6);
    expect(appliedOnce.localOverlay.collectedByKey["gear:Body Armour"]).toBeUndefined();
    ws.close();
  });
});

it("persists live alert deduplication and seller cooldown and pauses a bought slot across Snapshots", async () => {
  const userDataDir = createTempUserDataDir();
  let now = Date.parse("2026-12-31T00:00:00Z");
  const open = () => openPlannerWorkspace({ userDataDir, clock: () => new Date(now) });
  let ws = open();
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    const snapshot = createDiffSnapshotPob2Xml();
    await ws.importSnapshot(profileId, snapshot);
    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: ""
    });
    if (!target.ok) throw new Error(target.error.message);
    const key = "gear:Ring 1";
    await ws.saveSlotFilter(profileId, { ...target.state.slotFilters[key]!, watchEnabled: true, maxPriceEx: 10 });
    const budgetOnly = JSON.parse((await ws.exportGuidePreset(profileId))!);
    expect(budgetOnly.slotDefaults).toContainEqual({ upgradeKey: key, maxPriceEx: 10, weights: {} });
    await ws.resetSlotFilter(profileId, key);
    const reset = JSON.parse((await ws.exportGuidePreset(profileId))!);
    expect(reset.slotDefaults.find((slot: { upgradeKey: string }) => slot.upgradeKey === key)).toBeUndefined();
    await ws.saveSlotFilter(profileId, {
      ...target.state.slotFilters[key]!, watchEnabled: true, minScore: 10, maxPriceEx: 30
    });
    ws.saveLiveAlertSettings({ maxWatches: 8, chime: true });
    const firstWatch = ws.getLiveWatchPlan().targets[0]!;
    expect(firstWatch.key).toBe(key);
    const offer = {
      id: "listing-1", name: "Live Ring", baseType: "Prismatic Ring", seller: "seller#2034",
      priceAmount: 24, priceCurrency: "exalted", normalizedPriceEx: 24,
      itemLevel: 80, openSockets: 0, corrupted: false, inPerson: false, iconUrl: null,
      mods: { life: 80, fire: 45, str: 35, cold: 45, lightning: 45, chaos: 45, dex: 30, int: 30 },
      modLines: ["+80 to maximum Life"], dpsDelta: null, ehpDelta: null, whisper: "@seller",
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/search-id"
    };
    const [alert] = ws.recordLiveOffers(firstWatch, [offer, { ...offer, id: "seller-repeat" }]);
    expect(alert?.offer.id).toBe("listing-1");
    expect(alert?.statChanges).toContain("+35 Life");
    expect(ws.readLiveAlerts().unreadCount).toBe(1);
    ws.dismissLiveAlert(alert!.id);
    ws.close();
    ws = open();
    const plan = ws.getLiveWatchPlan();
    expect(plan.settings).toEqual({ maxWatches: 8, chime: true });
    expect(plan.targets.map((watch) => watch.key)).toEqual([key]);
    expect(ws.recordLiveOffers(plan.targets[0]!, [offer, { ...offer, id: "seller-repeat" }])).toEqual([]);
    now += 60_000;
    const next = ws.recordLiveOffers(plan.targets[0]!, [offer, { ...offer, id: "listing-2" }]);
    expect(next.map((entry) => entry.offer.id)).toEqual(["listing-2"]);
    await ws.markLiveAlertBought(next[0]!.id);
    expect(ws.getLiveWatchPlan().targets).toEqual([]);
    expect(ws.readLiveAlerts().pausedKeys).toContain(key);
    await ws.importSnapshot(profileId, snapshot);
    expect(ws.getLiveWatchPlan().targets).toEqual([]);
    expect(ws.readLiveAlerts().pausedKeys).toContain(key);
    ws.resumeLiveWatch(key);
    expect(ws.getLiveWatchPlan().targets.map((watch) => watch.key)).toEqual([key]);
    const bodyKey = "gear:Body Armour";
    const body = (await ws.getWorkspaceState()).slotFilters[bodyKey]!;
    await ws.saveSlotFilter(profileId, { ...body, watchEnabled: true, maxPriceEx: 30 });
    const before = ws.getLiveWatchPlan().targets.find((watch) => watch.key === key)!;
    const bodyWatch = ws.getLiveWatchPlan().targets.find((watch) => watch.key === bodyKey)!;
    now += 60_000;
    ws.recordLiveOffers(before, [{ ...offer, id: "ring-unbought" }]);
    const [bodyAlert] = ws.recordLiveOffers(bodyWatch, [{
      ...offer, id: "body-listing", seller: "body-seller", mods: { ...offer.mods, spirit: 40 }
    }]);
    expect(ws.readLiveAlerts().unreadCount).toBe(2);
    await ws.importSnapshot(profileId, snapshot.replace("+45 to maximum Life", "+49 to maximum Life"));
    expect(ws.readLiveAlerts().pausedKeys).toEqual([key]);
    expect(ws.getLiveWatchPlan().targets.map((watch) => watch.key)).toEqual([bodyKey]);
    expect(ws.recordLiveOffers(before, [{ ...offer, id: "old-snapshot", seller: "late-seller" }])).toEqual([]);
    expect(ws.readLiveAlerts().alerts.map((entry) => entry.offer.id)).toEqual(["body-listing"]);
    expect(ws.readLiveAlerts().unreadCount).toBe(1);
    await ws.markLiveAlertBought(bodyAlert!.id);
    expect(ws.readLiveAlerts().alerts).toEqual([]);
  } finally {
    ws.close();
  }
});

it("leaves the weighted score floor to the local gate in Live Search queries", async () => {
  const fetchedAt = new Date().toISOString();
  const ws = openPlannerWorkspace({
    userDataDir: createTempUserDataDir(),
    tradeClient: {
      syncCatalog: async () => ({
        fetchedAt, leagues: [], itemBases: [],
        stats: [{ id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" }]
      }),
      syncEconomyRates: async (league: string) => ({
        league, fetchedAt, exaltedPerDivine: 85, ratesInExalted: { exalted: 1 }, itemPricesInExalted: {}
      })
    } as unknown as Trade2Client
  });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: ""
    });
    if (!target.ok) throw new Error(target.error.message);
    await ws.refreshMarketData(profileId, true);
    const filter = target.state.slotFilters["gear:Ring 1"]!;
    const weights = Object.fromEntries(Object.keys(filter.weights).map((stat) => [stat, stat === "fire" ? 1 : 0]));
    await ws.saveSlotFilter(profileId, {
      ...filter, watchEnabled: true, maxPriceEx: 30, minScore: 10, rankingMode: "score", weights
    });
    const stats = ws.getLiveWatchPlan().targets[0]!.payload.query.stats as Array<{ type: string; value?: unknown }>;
    const weighted = stats.find((group) => group.type === "weight");
    expect(weighted).toBeDefined();
    expect(weighted).not.toHaveProperty("value");
  } finally {
    ws.close();
  }
});

it("honors maxPriceEquivalent and skips zero non-exalted budgets in Live Search watches", async () => {
  const fetchedAt = new Date().toISOString();
  const ws = openPlannerWorkspace({
    userDataDir: createTempUserDataDir(),
    tradeClient: {
      syncCatalog: async () => ({
        fetchedAt, leagues: [], itemBases: [],
        stats: [{ id: "explicit.stat_fire", text: "+#% to Fire Resistance", type: "explicit" }]
      }),
      syncEconomyRates: async (league: string) => ({
        league, fetchedAt, exaltedPerDivine: 85, ratesInExalted: { exalted: 1, divine: 85 }, itemPricesInExalted: {}
      })
    } as unknown as Trade2Client
  });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: ""
    });
    if (!target.ok) throw new Error(target.error.message);
    await ws.refreshMarketData(profileId, true);
    const filter = target.state.slotFilters["gear:Ring 1"]!;

    await ws.saveSlotFilter(profileId, {
      ...filter,
      watchEnabled: true,
      maxPriceCurrency: "divine",
      maxPriceAmount: 2,
      maxPriceEx: 170,
      maxPriceEquivalent: false
    });
    const exactWatch = ws.getLiveWatchPlan().targets[0]!;
    expect(
      (exactWatch.payload.query.filters as { trade_filters: { filters: { price: { option?: string; max: number } } } })
        .trade_filters.filters.price
    ).toEqual({ option: "divine", max: 2 });

    await ws.saveSlotFilter(profileId, {
      ...filter,
      watchEnabled: true,
      maxPriceCurrency: "divine",
      maxPriceAmount: 2,
      maxPriceEx: 170,
      maxPriceEquivalent: true
    });
    const equivWatch = ws.getLiveWatchPlan().targets[0]!;
    expect(equivWatch.revision).not.toBe(exactWatch.revision);
    expect(
      (equivWatch.payload.query.filters as { trade_filters: { filters: { price: { option?: string; max: number } } } })
        .trade_filters.filters.price
    ).toEqual({ max: 170 });

    await ws.saveSlotFilter(profileId, {
      ...filter,
      watchEnabled: true,
      maxPriceCurrency: "divine",
      maxPriceAmount: 0,
      maxPriceEx: 170
    });
    expect(ws.getLiveWatchPlan().targets).toEqual([]);
  } finally {
    ws.close();
  }
});

const liveOffer = {
  id: "listing", name: "Live Item", baseType: "Prismatic Ring", seller: "seller",
  priceAmount: 24, priceCurrency: "exalted", normalizedPriceEx: 24,
  itemLevel: 80, openSockets: 0, corrupted: false, inPerson: false, iconUrl: null,
  mods: { life: 80, fire: 45, str: 35, cold: 45, lightning: 45, chaos: 45, spirit: 40 },
  modLines: [], dpsDelta: null, ehpDelta: null, whisper: "",
  tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/search-id"
};

it("keeps each slot's cheapest alerts visible behind a busy slot", async () => {
  let now = Date.parse("2026-12-31T00:00:00Z");
  const ws = openPlannerWorkspace({ userDataDir: createTempUserDataDir(), clock: () => new Date(now) });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: ""
    });
    if (!target.ok) throw new Error(target.error.message);
    for (const key of ["gear:Ring 1", "gear:Body Armour"]) {
      await ws.saveSlotFilter(profileId, { ...target.state.slotFilters[key]!, watchEnabled: true, maxPriceEx: 30 });
    }
    const watches = ws.getLiveWatchPlan().targets;
    const ring = watches.find((watch) => watch.key === "gear:Ring 1")!;
    const body = watches.find((watch) => watch.key === "gear:Body Armour")!;
    const record = (watch: typeof ring, id: string, price: number) => {
      now += 1000;
      expect(ws.recordLiveOffers(watch, [{ ...liveOffer, id, seller: id, priceAmount: price }])).toHaveLength(1);
    };
    record(body, "older-body", 20);
    record(ring, "older-cheap-ring", 5);
    for (let index = 0; index < 101; index += 1) record(ring, `ring-${index}`, 24);

    const ids = ws.readLiveAlerts().alerts.map((alert) => alert.offer.id);
    expect(ids).toContain("older-cheap-ring");
    expect(ids).toContain("older-body");
    expect(ids).toContain("ring-100");
    expect(ids).not.toContain("ring-0");
  } finally {
    ws.close();
  }
});

it("applies a weapon's Physical DPS minimum locally instead of in the Live Search query", async () => {
  const fetchedAt = new Date().toISOString();
  const ws = openPlannerWorkspace({
    userDataDir: createTempUserDataDir(),
    tradeClient: {
      syncCatalog: async () => ({
        fetchedAt, leagues: [], itemBases: [],
        stats: [
          { id: "explicit.stat_phys", text: "Adds # to # Physical Damage", type: "explicit" },
          { id: "explicit.stat_speed", text: "#% increased Attack Speed", type: "explicit" }
        ]
      }),
      syncEconomyRates: async (league: string) => ({
        league, fetchedAt, exaltedPerDivine: 85, ratesInExalted: { exalted: 1 }, itemPricesInExalted: {}
      })
    } as unknown as Trade2Client
  });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), guideUrl: "", guideNotes: ""
    });
    if (!target.ok) throw new Error(target.error.message);
    await ws.refreshMarketData(profileId, true);
    const filter = target.state.slotFilters["gear:Weapon 1"]!;
    await ws.saveSlotFilter(profileId, {
      ...filter, watchEnabled: true, maxPriceEx: 30, minStats: { physical: 200, speed: 10 }
    });
    const watch = ws.getLiveWatchPlan().targets.find((entry) => entry.key === "gear:Weapon 1")!;
    expect(watch.payload.query.filters).toMatchObject({ trade_filters: { filters: { price: { max: 30 } } } });
    expect(watch.payload.query.filters).not.toHaveProperty("trade_filters.filters.price.option");
    const stats = watch.payload.query.stats as Array<{ type: string; filters: unknown[] }>;
    expect(stats.find((group) => group.type === "and")?.filters)
      .toEqual([{ id: "explicit.stat_speed", value: { min: 10 } }]);
    const alerts = ws.recordLiveOffers(watch, [
      { ...liveOffer, id: "weak", seller: "weak", mods: { physical: 199, speed: 15 } },
      { ...liveOffer, id: "strong", seller: "strong", mods: { physical: 200, speed: 15 } }
    ]);
    expect(alerts.map((alert) => alert.offer.id)).toEqual(["strong"]);
  } finally {
    ws.close();
  }
});

it("keeps the approved PoB2 installation until Setup saves the newly picked paths", async () => {
  const ws = openPlannerWorkspace({ userDataDir: createTempUserDataDir() });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    const initial = { pob2Directory: "/first/pob2", luaJitPath: "/first/luajit" };
    const other = { pob2Directory: "/second/pob2", luaJitPath: "/second/luajit" };
    ws.writeSetup(profileId, "Standard", { ...initial, credentials: {} });
    expect(ws.readChosenPob2Installation()).toBeNull();
    ws.choosePob2Installation(initial);
    ws.writeSetup(profileId, "Standard", { ...initial, credentials: {} });
    ws.choosePob2Installation(other);
    expect(ws.readChosenPob2Installation()).toEqual(initial);
    ws.writeSetup(profileId, "Standard", { ...other, credentials: {} });
    expect(ws.readChosenPob2Installation()).toEqual(other);
  } finally {
    ws.close();
  }
});

it("approves PoB2 paths saved before native selection once, after validating them", async () => {
  const folder = createTempUserDataDir();
  writeFileSync(path.join(folder, "HeadlessWrapper.lua"), "");
  writeFileSync(path.join(folder, "luajit"), "", { mode: 0o755 });
  const saved = { pob2Directory: folder + path.sep, luaJitPath: path.join(folder, "luajit") };
  const canonical = { pob2Directory: realpathSync(folder), luaJitPath: realpathSync(saved.luaJitPath) };

  const userDataDir = createTempUserDataDir();
  const ws = openPlannerWorkspace({ userDataDir });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    ws.writeSetup(profileId, "Standard", { ...saved, credentials: {} });
    const legacy = new DatabaseSync(path.join(userDataDir, "poe2planner.sqlite"));
    legacy.prepare("DELETE FROM app_state WHERE key = ?").run("native_pob2_installation");
    legacy.close();
    await ws.adoptSavedPob2Installation();
    expect(ws.readChosenPob2Installation()).toEqual(canonical);
    await expect(resolvePob2Runtime(ws.readSetup().settings, ws.readChosenPob2Installation()))
      .resolves.toMatchObject({ executable: canonical.luaJitPath });
  } finally {
    ws.close();
  }

  const fresh = openPlannerWorkspace({ userDataDir: createTempUserDataDir() });
  try {
    const profileId = (await fresh.getWorkspaceState()).activeProfileId;
    await fresh.adoptSavedPob2Installation();
    fresh.writeSetup(profileId, "Standard", { ...saved, credentials: {} });
    await fresh.adoptSavedPob2Installation();
    expect(fresh.readChosenPob2Installation()).toBeNull();
  } finally {
    fresh.close();
  }
});

it("invalidates an in-flight verification when profiles switch away and back", async () => {
  const ws = openPlannerWorkspace({ userDataDir: createTempUserDataDir() });
  try {
    const first = (await ws.getWorkspaceState()).activeProfileId;
    const imported = await ws.importSnapshot(first, createSamplePob2Xml());
    if (!imported.ok) throw new Error(imported.error.message);
    const second = (await ws.createProfile({ name: "Other", league: "Standard" })).activeProfileId;
    await ws.selectProfile(first);
    const { createFinalistVerifier } = await import("../../src/main/pob2/verifier");
    let finish!: () => void;
    let started!: () => void;
    const running = new Promise<void>((resolve) => { started = resolve; });
    const verifier = createFinalistVerifier({
      readInput: () => ({ xml: "snapshot", offers: [{ offerId: "one", itemText: "ring" }] }),
      isCurrent: ws.isCurrentVerification,
      verificationRevision: ws.verificationRevision,
      resolveRuntime: async () => ({ executable: "test", cwd: ".", luaPath: "", fingerprint: "test" }),
      run: async () => {
        started();
        await new Promise<void>((resolve) => { finish = resolve; });
        return [{ dps: 1, ehp: 0, fire: 0, cold: 0, lightning: 0, chaos: 0, str: 0, dex: 0, int: 0, spirit: 0 }];
      }
    });
    const result = verifier.verify({ profileId: first, snapshotId: imported.snapshot.id, upgradeKey: "gear:Ring 1" });
    await running;
    await ws.selectProfile(second);
    await ws.selectProfile(first);
    finish();
    await expect(result).resolves.toMatchObject({ status: "stale" });
  } finally {
    ws.close();
  }
});

it("retries unavailable legacy paths but does not adopt newly typed paths", async () => {
  const folder = createTempUserDataDir();
  const dir = createTempUserDataDir();
  const ws = openPlannerWorkspace({ userDataDir: dir });
  try {
    const profile = (await ws.getWorkspaceState()).activeProfileId;
    const saved = { pob2Directory: folder, luaJitPath: path.join(folder, "luajit"), credentials: {} };
    ws.writeSetup(profile, "Standard", saved);
    const legacy = new DatabaseSync(path.join(dir, "poe2planner.sqlite"));
    legacy.prepare("DELETE FROM app_state WHERE key = ?").run("native_pob2_installation");
    legacy.close();
    await ws.adoptSavedPob2Installation();
    const verifier = createFinalistVerifier({
      readInput: () => ({ xml: "snapshot", offers: [{ offerId: "offer", itemText: "ring" }] }),
      isCurrent: () => true,
      verificationRevision: () => 0,
      resolveRuntime: () => resolveWorkspacePob2Runtime(ws),
      run: async () => [{ dps: 1, ehp: 0, fire: 0, cold: 0, lightning: 0, chaos: 0, str: 0, dex: 0, int: 0, spirit: 0 }]
    });
    const input = { profileId: profile, snapshotId: "snapshot", upgradeKey: "gear:Ring 1" };
    await expect(verifier.verify(input)).resolves.toMatchObject({ status: "unavailable" });
    writeFileSync(path.join(folder, "HeadlessWrapper.lua"), "");
    writeFileSync(saved.luaJitPath, "", { mode: 0o755 });
    await expect(verifier.verify(input)).resolves.toMatchObject({ status: "ok", listings: [{ offerId: "offer", deltas: { dps: 1 } }] });
    expect(ws.readChosenPob2Installation()).toEqual({ pob2Directory: realpathSync(folder), luaJitPath: realpathSync(saved.luaJitPath) });
  } finally { ws.close(); }
});

it("round-trips only Guide Preset data and atomically rejects invalid imports", async () => {
  const ws = openPlannerWorkspace({ userDataDir: createTempUserDataDir() });
  try {
    const profileId = (await ws.getWorkspaceState()).activeProfileId;
    const snapshotXml = createDiffSnapshotPob2Xml().replace(
      "</PathOfBuilding2>", "<Notes>private-snapshot-sentinel</Notes></PathOfBuilding2>"
    );
    const snapshot = await ws.importSnapshot(profileId, snapshotXml);
    if (!snapshot.ok) throw new Error(snapshot.error.message);
    const credentials = {
      poeSession: Buffer.from("private-session-sentinel").toString("base64"),
      discordWebhook: Buffer.from("https://discord.com/api/webhooks/123/private-webhook").toString("base64")
    };
    ws.writeSetup(profileId, "Standard", { credentials, pob2Directory: "", luaJitPath: "" });

    const target = await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(), title: "Shared guide",
      guideUrl: "https://example.com/guide", guideNotes: "Collect both pieces."
    });
    if (!target.ok) throw new Error(target.error.message);
    const key = "gear:Ring 1";
    await ws.saveMilestoneBundle(profileId, {
      name: "Defensive swap", notes: "Save the ring", prerequisites: { minSpirit: 160 }, memberKeys: [key]
    });
    await ws.saveSlotFilter(profileId, {
      ...target.state.slotFilters[key]!, weights: { ...target.state.slotFilters[key]!.weights, life: 0.75 }
    });
    expect(JSON.parse((await ws.exportGuidePreset(profileId))!).slotDefaults)
      .toContainEqual({ upgradeKey: key, maxPriceEx: null, weights: { life: 0.75 } });
    await ws.saveSlotFilter(profileId, {
      ...target.state.slotFilters[key]!, watchEnabled: true, maxPriceEx: 42, weights: { life: 0.75 }
    });
    expect(JSON.parse((await ws.exportGuidePreset(profileId))!).slotDefaults)
      .toContainEqual({ upgradeKey: key, maxPriceEx: 42, weights: { life: 0.75 } });
    const watch = ws.getLiveWatchPlan().targets[0]!;
    ws.recordLiveOffers(watch, [{
      id: "private-alert-sentinel", seller: "seller", name: "Live Ring", baseType: "Prismatic Ring",
      priceAmount: 20, priceCurrency: "exalted", normalizedPriceEx: 20, itemLevel: 80,
      openSockets: 0, corrupted: false, inPerson: false, iconUrl: null,
      mods: { life: 80, fire: 45, str: 35, cold: 45, lightning: 45, chaos: 45, dex: 30, int: 30 },
      modLines: ["+80 to maximum Life"], dpsDelta: null, ehpDelta: null,
      whisper: "@seller", tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/search-id"
    }]);
    expect(ws.readLiveAlerts().unreadCount).toBe(1);
    const json = await ws.exportGuidePreset(profileId);
    expect(json).not.toBeNull();
    expect(JSON.parse(json!)).toEqual({
      schemaVersion: 1,
      targetBuild: {
        title: "Shared guide", pob2Export: expect.any(String),
        guideUrl: "https://example.com/guide", guideNotes: "Collect both pieces."
      },
      milestoneBundles: [{
        name: "Defensive swap", notes: "Save the ring", prerequisites: { minSpirit: 160 }, memberKeys: [key]
      }],
      slotDefaults: [{ upgradeKey: key, maxPriceEx: 42, weights: { life: 0.75 } }]
    });
    for (const marker of [
      "private-snapshot-sentinel", snapshot.snapshot.id, "private-session-sentinel",
      "private-webhook", ...Object.values(credentials), "private-alert-sentinel", "watchEnabled"
    ]) expect(json).not.toContain(marker);

    const before = await ws.getWorkspaceState();
    const invalid = JSON.stringify({ ...JSON.parse(json!), schemaVersion: 2 });
    await expect(ws.importGuidePreset(invalid, { profileId })).resolves.toMatchObject({ ok: false, error: /version/i });
    await expect(ws.importGuidePreset("{", { newProfile: { name: "Friend", league: "Standard" } }))
      .resolves.toMatchObject({ ok: false, error: /JSON/i });
    expect(await ws.getWorkspaceState()).toEqual(before);

    const newProfile = await ws.importGuidePreset(json!, { newProfile: { name: "Friend", league: "Standard" } });
    expect(newProfile).toMatchObject({
      ok: true,
      state: {
        activeSnapshot: null, activeTargetBuild: { title: "Shared guide", guideNotes: "Collect both pieces." },
        milestoneBundles: [{ name: "Defensive swap", memberKeys: [key] }],
        slotFilters: { [key]: { maxPriceEx: 42, weights: { life: 0.75 }, rankingMode: "score", watchEnabled: false } }
      }
    });
    const friendId = (await ws.getWorkspaceState()).activeProfileId;
    const friendSnapshot = await ws.importSnapshot(friendId, createDiffSnapshotPob2Xml());
    expect(friendSnapshot.ok).toBe(true);
    const friendFilter = (await ws.getWorkspaceState()).slotFilters[key]!;
    await ws.saveSlotFilter(friendId, { ...friendFilter, maxPriceEx: 23, watchEnabled: true });
    expect(JSON.parse((await ws.exportGuidePreset(friendId))!).slotDefaults)
      .toContainEqual({ upgradeKey: key, maxPriceEx: 23, weights: { life: 0.75 } });

    const weaponPreset = JSON.parse(json!);
    weaponPreset.slotDefaults = [{ upgradeKey: "gear:Weapon 1", maxPriceEx: null, weights: { life: 0.5 } }];
    const weaponImport = await ws.importGuidePreset(JSON.stringify(weaponPreset), { newProfile: { name: "Weapon", league: "Standard" } });
    expect(weaponImport).toMatchObject({ ok: true, state: { slotFilters: { "gear:Weapon 1": { weights: { life: 0.5 }, rankingMode: "score" } } } });
    const weaponProfile = (await ws.getWorkspaceState()).activeProfileId;
    const weaponExport = JSON.parse((await ws.exportGuidePreset(weaponProfile))!);
    expect(weaponExport.slotDefaults).toContainEqual({ upgradeKey: "gear:Weapon 1", maxPriceEx: null, weights: { life: 0.5 } });
    const reimport = await ws.importGuidePreset(JSON.stringify(weaponExport), { newProfile: { name: "Weapon copy", league: "Standard" } });
    expect(reimport).toMatchObject({ ok: true, state: { slotFilters: { "gear:Weapon 1": { weights: { life: 0.5 }, rankingMode: "score" } } } });

    const changed = JSON.parse(json!);
    changed.targetBuild.title = "Updated guide";
    changed.milestoneBundles = [];
    changed.slotDefaults[0].maxPriceEx = 19;
    await ws.selectProfile(profileId);
    await ws.completeUpgradeStep(profileId, "passives:tree");
    const unverified = await ws.getWorkspaceState();
    expect(unverified.localOverlay.hasChanges).toBe(true);
    await expect(ws.importGuidePreset(JSON.stringify(changed), { profileId }))
      .resolves.toMatchObject({ ok: false, error: /unverified/i });
    expect(await ws.getWorkspaceState()).toEqual(unverified);
    await ws.undoLastLocalChange(profileId);
    await ws.saveSlotFilter(profileId, {
      ...(await ws.getWorkspaceState()).slotFilters[key]!,
      maxPriceCurrency: "divine",
      maxPriceAmount: 2,
      maxPriceEx: 170,
      maxPriceEquivalent: false
    });
    const applied = await ws.importGuidePreset(JSON.stringify(changed), { profileId });
    expect(applied).toMatchObject({
      ok: true,
      state: {
        activeSnapshot: { id: snapshot.snapshot.id }, activeTargetBuild: { title: "Updated guide" },
        milestoneBundles: [],
        slotFilters: {
          [key]: {
            maxPriceEx: 19,
            maxPriceCurrency: "exalted",
            maxPriceAmount: 19,
            maxPriceEquivalent: true,
            watchEnabled: true
          }
        }
      }
    });
    expect(ws.readSetup().settings?.credentials).toEqual(credentials);
    expect(ws.readLiveAlerts().unreadCount).toBe(1);
    await ws.resetSlotFilter(profileId, key);
    expect(JSON.parse((await ws.exportGuidePreset(profileId))!).slotDefaults
      .find((slot: { upgradeKey: string }) => slot.upgradeKey === key)).toBeUndefined();
  } finally {
    ws.close();
  }
});
