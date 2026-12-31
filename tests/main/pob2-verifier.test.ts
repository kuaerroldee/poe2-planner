import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { resolvePob2Runtime } from "../../src/main/pob2/installation";
import { runPob2Process } from "../../src/main/pob2/process";
import { createFinalistVerifier } from "../../src/main/pob2/verifier";

const runtime = { executable: process.execPath, cwd: tmpdir(), luaPath: "", fingerprint: "fixture" };
const input = { xml: "<PathOfBuilding2/>\r\n", upgradeKey: "gear:Ring 2", items: ["Rarity: RARE\nRóse Ring", "invalid"] };

it("uses byte-framed input and maps exact child output plus an unsupported item", async () => {
  const script = `
    const data = require("node:fs").readFileSync(process.argv[2]);
    const expected = Buffer.from("POE2PLANNER/1\\n20\\n<PathOfBuilding2/>\\r\\n11\\ngear:Ring 22\\n23\\nRarity: RARE\\nRóse Ring7\\ninvalid");
    if (!data.equals(expected)) process.exit(2);
    console.log("PoB2 startup diagnostic");
    console.log("POE2PLANNER/1 1 120 -15 3 0 -1 0 4 0 0 5");
    console.log("POE2PLANNER/1 2 skip");
    console.log("POE2PLANNER/1 done");
  `;
  await expect(runPob2Process(runtime, input, { script })).resolves.toEqual([
    { dps: 120, ehp: -15, fire: 3, cold: 0, lightning: -1, chaos: 0, str: 4, dex: 0, int: 0, spirit: 5 },
    null
  ]);
});

it("returns typed errors for timeout, a crash, and incomplete protocol output", async () => {
  await expect(runPob2Process(runtime, input, { script: "setInterval(() => {}, 1000)", timeoutMs: 100 })).rejects.toMatchObject({ kind: "timeout" });
  await expect(runPob2Process(runtime, input, { script: "process.exit(7)" })).rejects.toMatchObject({ kind: "failed" });
  await expect(runPob2Process(runtime, input, { script: 'console.log("POE2PLANNER/1 done")' })).rejects.toMatchObject({ kind: "failed" });
});

it("reuses successful deltas only for an identical Snapshot, item, slot and runtime", async () => {
  const run = vi.fn<typeof runPob2Process>(async (_runtime, request) => request.items.map(() => ({
    dps: 120, ehp: -15, fire: 3, cold: 0, lightning: -1, chaos: 0, str: 4, dex: 0, int: 0, spirit: 5
  })));
  let xml = "<PathOfBuilding2/>";
  let item = "first";
  let fingerprint = "one";
  let current = true;
  const verifier = createFinalistVerifier({
    readInput: () => ({ xml, offers: [{ offerId: "offer-1", itemText: item }] }),
    resolveRuntime: async () => ({ ...runtime, fingerprint }),
    isCurrent: () => current,
    verificationRevision: () => 0,
    run
  });
  const request = { profileId: "profile", snapshotId: "old", upgradeKey: "gear:Ring 1" };
  await expect(verifier.verify(request)).resolves.toMatchObject({ status: "ok", listings: [{ deltas: { dps: 120 } }] });
  await verifier.verify(request);
  expect(run).toHaveBeenCalledTimes(1);
  await verifier.verify({ ...request, upgradeKey: "gear:Ring 2" });
  xml = "<PathOfBuilding2><Build/></PathOfBuilding2>";
  await verifier.verify({ ...request, snapshotId: "new" });
  item = "second";
  await verifier.verify({ ...request, snapshotId: "new" });
  fingerprint = "two";
  await verifier.verify({ ...request, snapshotId: "new" });
  expect(run).toHaveBeenCalledTimes(5);
  current = false;
  await expect(verifier.verify(request)).resolves.toMatchObject({ status: "stale" });
});

it("drops verification if the selected runtime changes while the child is running", async () => {
  let revision = "first";
  const deltas = { dps: 120, ehp: -15, fire: 3, cold: 0, lightning: -1, chaos: 0, str: 4, dex: 0, int: 0, spirit: 5 };
  const verifier = createFinalistVerifier({
    readInput: () => ({ xml: input.xml, offers: [{ offerId: "listing", itemText: "ring" }] }),
    isCurrent: () => true,
    verificationRevision: () => 0,
    resolveRuntime: async () => ({ ...runtime, fingerprint: revision }),
    run: async () => {
      revision = "second";
      return [deltas];
    }
  });
  await expect(verifier.verify({ profileId: "profile", snapshotId: "snapshot", upgradeKey: "gear:Ring 2" }))
    .resolves.toMatchObject({ status: "stale" });
});

const luaJit = process.env.LUAJIT ?? "luajit";
const hasLuaJit = spawnSync(luaJit, ["-v"]).status === 0;

function headlessStub(baseline: string, candidate: string) {
  return `
    local function output(fields)
      for _, stat in ipairs({ "TotalEHP", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Spirit" }) do
        fields[stat] = 0
      end
      return fields
    end
    build = {
      targetVersion = "0_1",
      itemsTab = { slots = { ["Ring 2"] = {} }, IsItemValidForSlot = function() return true end },
      calcsTab = { GetMiscCalculator = function()
        return function() return output(${candidate}) end, output(${baseline})
      end }
    }
    __mainObject__ = { main = { mode = "BUILD", modes = { BUILD = build } } }
    function loadBuildFromXML() end
    function new() return { Item = function() return { base = {} } end } end
  `;
}

it.skipIf(!hasLuaJit).each([
  ["a minion build with no player DPS", "{ Minion = { CombinedDPS = 1000 } }", "{ Minion = { CombinedDPS = 1250 } }", 250],
  ["player and minion damage", "{ CombinedDPS = 100, Minion = { CombinedDPS = 1000 } }", "{ CombinedDPS = 90, Minion = { CombinedDPS = 1250 } }", 240],
  ["Full DPS, which already includes minions", "{ FullDPS = 500, Minion = { CombinedDPS = 400 } }", "{ FullDPS = 650, Minion = { CombinedDPS = 550 } }", 150]
])("reports the DPS delta for %s", async (_label, baseline, candidate, dps) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "planner-pob2-stub-"));
  try {
    await writeFile(path.join(cwd, "HeadlessWrapper.lua"), headlessStub(baseline, candidate));
    await expect(runPob2Process({ ...runtime, executable: luaJit, cwd }, { ...input, items: ["ring"] }))
      .resolves.toMatchObject([{ dps, ehp: 0 }]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

it("loads libraries and tracks updates from the checkout root when its src folder is selected", async () => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), "planner-pob2-checkout-")));
  try {
    const src = path.join(repo, "src");
    await mkdir(src);
    await mkdir(path.join(repo, ".git"));
    await writeFile(path.join(src, "HeadlessWrapper.lua"), "");
    await writeFile(path.join(repo, "luajit"), "", { mode: 0o755 });
    await writeFile(path.join(repo, ".git", "HEAD"), "first");
    await writeFile(path.join(repo, "manifest.xml"), "<PoBVersion/>");
    const chosen = { pob2Directory: src, luaJitPath: path.join(repo, "luajit") };

    const first = (await resolvePob2Runtime(chosen, chosen))!;
    const extension = process.platform === "win32" ? "dll" : "so";
    expect(first.cwd).toBe(src);
    expect(first.luaPath.split(";")).toContain(path.join(repo, "runtime", "lua", "?.lua"));
    expect(first.luaCPath!.split(";")).toContain(path.join(repo, "runtime", `?.${extension}`));

    await writeFile(path.join(repo, ".git", "HEAD"), "second");
    const pulled = (await resolvePob2Runtime(chosen, chosen))!;
    expect(pulled.fingerprint).not.toBe(first.fingerprint);
    await writeFile(path.join(repo, "manifest.xml"), "<PoBVersion><Version/></PoBVersion>");
    expect((await resolvePob2Runtime(chosen, chosen))!.fingerprint).not.toBe(pulled.fingerprint);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

function weaponSetStub(lockedSkillSet: number | null, fullDps = false) {
  return `
    local locked = ${lockedSkillSet ?? "nil"}
    local itemSet = { weaponSet = 1 }
    local slots = { ["Weapon 1"] = { weaponSet = 1 }, ["Weapon 1 Swap"] = { weaponSet = 2 }, ["Jewel 7"] = {} }
    local jewelMode = 2
    local function calculate(override)
      local groupSet = locked or itemSet.weaponSet
      local envSet = override.weaponSet or groupSet
      local slot = override.repSlotName and slots[override.repSlotName]
      local slotSet = slot and (slot.weaponSet or jewelMode)
      local function damageIn(set) return 100 * set + (slotSet == set and 50 or 0) end
      local output = {
        CombinedDPS = damageIn(envSet),
        FullDPS = ${fullDps ? "damageIn(groupSet)" : "nil"},
        TotalEHP = 1000 * envSet + (slotSet == envSet and 20 or 0)
      }
      for _, stat in ipairs({ "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "Spirit" }) do
        output[stat] = 0
      end
      return output
    end
    build = {
      targetVersion = "0_1",
      mainSocketGroup = 1,
      skillsTab = { socketGroupList = { { set1 = locked ~= 2, set2 = locked ~= 1 } } },
      spec = { allocNodes = { [7] = { allocMode = jewelMode } } },
      itemsTab = { activeItemSet = itemSet, slots = slots, sockets = { [7] = { slotName = "Jewel 7" } },
        IsItemValidForSlot = function() return true end },
      calcsTab = { GetMiscCalculator = function() return calculate, calculate({}) end }
    }
    __mainObject__ = { main = { mode = "BUILD", modes = { BUILD = build } } }
    function loadBuildFromXML() end
    function new() return { Item = function() return { base = {} } end } end
  `;
}

async function verifyWeaponSetStub(stub: string, upgradeKey: string) {
  const cwd = await mkdtemp(path.join(tmpdir(), "planner-pob2-stub-"));
  try {
    await writeFile(path.join(cwd, "HeadlessWrapper.lua"), stub);
    return await runPob2Process({ ...runtime, executable: luaJit, cwd }, { ...input, upgradeKey, items: ["item"] });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

it.skipIf(!hasLuaJit).each([
  ["a swap weapon while set 1 is active", "gear:Weapon 1 Swap", null, false],
  ["a swap weapon in a Full DPS build", "gear:Weapon 1 Swap", null, true],
  ["a swap weapon the set 2 main skill uses", "gear:Weapon 1 Swap", 2, false],
  ["a set 1 weapon the set 1 main skill uses", "gear:Weapon 1", 1, false],
  ["a jewel in a set 2 passive socket", "jewel:7", null, false]
])("measures %s in the slot's own weapon set", async (_label, upgradeKey, lockedSkillSet, fullDps) => {
  await expect(verifyWeaponSetStub(weaponSetStub(lockedSkillSet, fullDps), upgradeKey))
    .resolves.toMatchObject([{ dps: 50, ehp: 20 }]);
});

it.skipIf(!hasLuaJit).each([
  ["a set 1 weapon", "gear:Weapon 1", 2],
  ["a swap weapon", "gear:Weapon 1 Swap", 1],
  ["a jewel in a set 2 passive socket", "jewel:7", 1]
])("skips %s when the main skill group excludes that weapon set", async (_label, upgradeKey, lockedSkillSet) => {
  await expect(verifyWeaponSetStub(weaponSetStub(lockedSkillSet), upgradeKey)).resolves.toEqual([null]);
});

it.each([false, true])("tracks linked worktree revisions for src selection: %s", async (selectSrc) => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), "planner-worktree-")));
  try {
    const checkout = path.join(repo, "checkout");
    const common = path.join(repo, "git");
    const gitDir = path.join(common, "worktrees", "checkout");
    await mkdir(path.join(checkout, "src"), { recursive: true });
    await mkdir(gitDir, { recursive: true });
    await mkdir(path.join(common, "refs", "heads", "release"), { recursive: true });
    await writeFile(path.join(checkout, ".git"), `gitdir: ${gitDir}\n`);
    await writeFile(path.join(gitDir, "commondir"), "../..\n");
    await writeFile(path.join(gitDir, "HEAD"), "ref: refs/heads/release/0.28+fix@local\n");
    await writeFile(path.join(common, "packed-refs"), "1111111111111111111111111111111111111111 refs/heads/release/0.28+fix@local\n");
    await writeFile(path.join(checkout, "src", "HeadlessWrapper.lua"), "");
    await writeFile(path.join(repo, "luajit"), "", { mode: 0o755 });
    const chosen = { pob2Directory: selectSrc ? path.join(checkout, "src") : checkout, luaJitPath: path.join(repo, "luajit") };
    const first = (await resolvePob2Runtime(chosen, chosen))!.fingerprint;
    await writeFile(path.join(common, "refs", "heads", "release", "0.28+fix@local"), "2222222222222222222222222222222222222222\n");
    const second = (await resolvePob2Runtime(chosen, chosen))!.fingerprint;
    expect(second).not.toBe(first);
    await writeFile(path.join(gitDir, "HEAD"), "3333333333333333333333333333333333333333\n");
    expect((await resolvePob2Runtime(chosen, chosen))!.fingerprint).not.toBe(second);
  } finally { await rm(repo, { recursive: true, force: true }); }
});
