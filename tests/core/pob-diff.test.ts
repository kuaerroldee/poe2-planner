import { describe, expect, it } from "vitest";
import { buildUpgradePlan, decodePob2Input, type BuildStateData, type MilestoneBundleDefinition } from "../../src/core/pob";
import { createDiffSnapshotPob2Xml, createTargetBuildPob2Xml } from "../fixtures/pob2-xml";

function parseBuild(xml: string): BuildStateData {
  const result = decodePob2Input(xml);
  if (!result.ok) {
    throw new Error(`Unexpected decode failure: ${result.error.code} ${result.error.message}`);
  }
  const { rawXml: _rawXml, ...data } = result.data;
  return data;
}

describe("buildUpgradePlan", () => {
  it("detects gaps across all 8 domains and returns an empty queue when Snapshot matches Target Build", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml());
    const target = parseBuild(createTargetBuildPob2Xml());

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });
    const keys = new Set(plan.queue.map((item) => item.key));
    const subKinds = new Set(plan.queue.map((item) => item.subKind));

    // All 8 sub-kinds detected
    expect(subKinds).toEqual(
      new Set([
        "equipment",
        "gem",
        "socket-links",
        "passive-tree",
        "jewel",
        "anoint",
        "rune",
        "flask-charm"
      ])
    );

    // Representative keys across slots and non-gear domains
    expect(keys.has("gear:Weapon 1")).toBe(true);
    expect(keys.has("gear:Body Armour")).toBe(true);
    expect(keys.has("gear:Amulet")).toBe(true);
    expect(keys.has("gear:Ring 1")).toBe(true);
    expect(keys.has("flask-charm:Charm 1")).toBe(true);
    expect(keys.has("flask-charm:Flask 1")).toBe(false); // identical flask
    expect(keys.has("rune:Weapon 1")).toBe(true);
    expect(keys.has("anoint:Amulet")).toBe(true);
    expect(keys.has("jewel:26725")).toBe(true);
    expect(keys.has("links:Whirling Blades")).toBe(true);
    expect(keys.has("gem:Whirling Blades")).toBe(true);
    expect(keys.has("gem:Ghost Dance")).toBe(true);
    expect(keys.has("gem:Despair")).toBe(true);
    expect(keys.has("passives:tree")).toBe(true);

    // Category counts match queue exactly
    expect(plan.categoryCounts.all).toBe(plan.queue.length);
    expect(plan.categoryCounts.gear).toBe(
      plan.queue.filter((item) => item.category === "gear").length
    );
    expect(plan.categoryCounts.gems).toBe(
      plan.queue.filter((item) => item.category === "gems").length
    );
    expect(plan.categoryCounts.anoint).toBe(
      plan.queue.filter((item) => item.category === "anoint").length
    );
    expect(plan.categoryCounts.passives).toBe(
      plan.queue.filter((item) => item.category === "passives").length
    );

    // Passive tree diff notes both allocate and refund counts
    const treeItem = plan.queue.find((item) => item.key === "passives:tree");
    expect(treeItem?.details.join(" ")).toMatch(/2001/);
    expect(treeItem?.details.join(" ")).toMatch(/1003/);

    // Identical builds produce an empty queue and zero warnings
    const matched = buildUpgradePlan({ snapshot: target, targetBuild: target });
    expect(matched.queue).toEqual([]);
    expect(matched.warnings).toEqual([]);
    expect(matched.categoryCounts).toEqual({
      all: 0,
      gear: 0,
      gems: 0,
      anoint: 0,
      passives: 0
    });
  });

  it("fails open with warnings on unknown/malformed non-gear entries without blocking other upgrades", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ treeVersion: "0_1" }));
    const target = parseBuild(createTargetBuildPob2Xml("0_2"));

    // Corrupt amulet anoint line
    const amulet = target.items.find((item) => item.slot === "Amulet")!;
    amulet.rawText = `${amulet.rawText.replace("{enchant}Allocates Subterfuge Mask", "{enchant}Allocates   ")}`;

    // Corrupt rune marker on Weapon 1
    const weapon = target.items.find((item) => item.slot === "Weapon 1")!;
    weapon.rawText = `${weapon.rawText}\n{rune}Rune:   `;

    // Unnamed gem
    target.skills[0]!.gems.push({
      nameSpec: "",
      skillId: "",
      gemId: "",
      level: 1,
      quality: 0,
      enabled: true
    });

    // Empty jewel
    target.jewels.push({
      nodeId: 55555,
      itemId: 99,
      rarity: "RARE",
      name: "",
      baseType: "",
      rawText: ""
    });

    // Empty charm
    const charm = target.items.find((item) => item.slot === "Charm 1")!;
    charm.name = "";
    charm.baseType = "";
    charm.rawText = "";

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });
    expect(plan.warnings.length).toBeGreaterThanOrEqual(5);
    expect(plan.warnings.some((w) => /tree/i.test(w))).toBe(true);
    expect(plan.warnings.some((w) => /anoint/i.test(w))).toBe(true);
    expect(plan.warnings.some((w) => /rune/i.test(w))).toBe(true);
    expect(plan.warnings.some((w) => /gem/i.test(w))).toBe(true);
    expect(plan.warnings.some((w) => /jewel/i.test(w))).toBe(true);
    expect(plan.warnings.some((w) => /charm|flask/i.test(w))).toBe(true);

    // Core equipment diff still succeeded
    expect(plan.queue.some((item) => item.key === "gear:Body Armour")).toBe(true);
    expect(plan.queue.some((item) => item.key === "gear:Ring 1")).toBe(true);
  });

  it("ranks resistance, attribute, and Spirit cap fixes strictly ahead of general DPS/EHP upgrades", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 64,
        coldResist: 75,
        lightningResist: 75,
        chaosResist: 25,
        str: 94,
        reqStr: 96,
        spirit: 130,
        spiritUnreserved: 30
      })
    );
    const target = parseBuild(createTargetBuildPob2Xml());

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });

    expect(plan.hardDeficits.map((d) => d.label)).toEqual(
      expect.arrayContaining(["Fire Resistance", "Chaos Resistance", "Strength", "Spirit"])
    );

    const ring = plan.queue.find((item) => item.key === "gear:Ring 1")!;
    const bodyArmour = plan.queue.find((item) => item.key === "gear:Body Armour")!;
    const weapon = plan.queue.find((item) => item.key === "gear:Weapon 1")!;
    const charm = plan.queue.find((item) => item.key === "flask-charm:Charm 1")!;

    expect(ring.priorityTier).toBe("cap-fix");
    expect(bodyArmour.priorityTier).toBe("cap-fix");
    expect(weapon.priorityTier).toBe("general");
    expect(charm.priorityTier).toBe("general");

    const ringIdx = plan.queue.indexOf(ring);
    const bodyIdx = plan.queue.indexOf(bodyArmour);
    const weaponIdx = plan.queue.indexOf(weapon);
    expect(ringIdx).toBeLessThan(weaponIdx);
    expect(bodyIdx).toBeLessThan(weaponIdx);
  });

  it("enforces Milestone Bundle gating from locked -> ready -> complete and prevents partial recommendation of locked pieces", () => {
    const target = parseBuild(createTargetBuildPob2Xml());
    const bundle: MilestoneBundleDefinition = {
      id: "bundle-immortal",
      name: "Immortal Defensive Swap",
      notes: "Equip Body Armour, Amulet, and Life Recoup Jewel together at 160 Spirit.",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "gear:Amulet", "jewel:26725"]
    };

    // Locked state: Snapshot has 130 Spirit (< 160), and Ring 1 fixes Fire/Chaos/Str deficits outside bundle
    const lockedSnapshot = parseBuild(createDiffSnapshotPob2Xml({ spirit: 130, spiritUnreserved: 30 }));
    const lockedPlan = buildUpgradePlan({
      snapshot: lockedSnapshot,
      targetBuild: target,
      milestoneBundles: [bundle]
    });

    const lockedStatus = lockedPlan.milestoneBundles[0]!;
    expect(lockedStatus.status).toBe("locked");
    expect(lockedStatus.readyCount).toBe(0);
    expect(lockedStatus.totalCount).toBe(3);
    expect(lockedStatus.unmetPrerequisites).toEqual([expect.stringMatching(/Spirit 130\/160/)]);

    const lockedRing = lockedPlan.queue.find((i) => i.key === "gear:Ring 1")!;
    const lockedWeapon = lockedPlan.queue.find((i) => i.key === "gear:Weapon 1")!;
    const lockedBody = lockedPlan.queue.find((i) => i.key === "gear:Body Armour")!;
    const lockedAmulet = lockedPlan.queue.find((i) => i.key === "gear:Amulet")!;
    const lockedJewel = lockedPlan.queue.find((i) => i.key === "jewel:26725")!;

    expect(lockedRing.priorityTier).toBe("cap-fix");
    expect(lockedWeapon.priorityTier).toBe("general");
    for (const piece of [lockedBody, lockedAmulet, lockedJewel]) {
      expect(piece.bundleLocked).toBe(true);
      expect(piece.priorityTier).toBe("milestone-locked");
      expect(piece.lockReason).toContain("Immortal Defensive Swap");
      expect(lockedPlan.queue.indexOf(piece)).toBeGreaterThan(lockedPlan.queue.indexOf(lockedWeapon));
    }

    // Ready state: Snapshot reaches 160 Spirit, Fire/Chaos/Str already capped
    const readySnapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        spirit: 160,
        spiritUnreserved: 15,
        fireResist: 75,
        chaosResist: 50,
        str: 120,
        reqStr: 114
      })
    );
    const readyPlan = buildUpgradePlan({
      snapshot: readySnapshot,
      targetBuild: target,
      milestoneBundles: [bundle]
    });

    const readyStatus = readyPlan.milestoneBundles[0]!;
    expect(readyStatus.status).toBe("ready");
    expect(readyStatus.unmetPrerequisites).toEqual([]);

    const readyBody = readyPlan.queue.find((i) => i.key === "gear:Body Armour")!;
    const readyAmulet = readyPlan.queue.find((i) => i.key === "gear:Amulet")!;
    const readyJewel = readyPlan.queue.find((i) => i.key === "jewel:26725")!;
    const readyWeapon = readyPlan.queue.find((i) => i.key === "gear:Weapon 1")!;

    for (const piece of [readyBody, readyAmulet, readyJewel]) {
      expect(piece.bundleLocked).toBe(false);
      expect(piece.priorityTier).toBe("milestone-ready");
      expect(readyPlan.queue.indexOf(piece)).toBeLessThan(readyPlan.queue.indexOf(readyWeapon));
    }

    // Complete state: all pieces match Target Build
    const completePlan = buildUpgradePlan({
      snapshot: target,
      targetBuild: target,
      milestoneBundles: [bundle]
    });
    expect(completePlan.milestoneBundles[0]!.status).toBe("complete");
    expect(completePlan.milestoneBundles[0]!.readyCount).toBe(3);
  });
});
