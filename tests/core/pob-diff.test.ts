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
      expect(piece.addressesDeficits).toEqual([]);
      expect(piece.summary).not.toMatch(/^Addresses /);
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

  it("never marks missing or unverified bundle members as complete, and enforces zero-valued prerequisite floors", () => {
    const target = parseBuild(createTargetBuildPob2Xml());
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ chaosResist: -10, spirit: 160 }));

    // Bundle referencing a slot absent from Target Build must stay locked/unverified
    const missingMemberPlan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      milestoneBundles: [
        {
          id: "bundle-stale",
          name: "Stale Bundle",
          notes: "",
          prerequisites: { minChaosResist: 0 },
          memberKeys: ["gear:Belt"]
        }
      ]
    });
    const staleStatus = missingMemberPlan.milestoneBundles[0]!;
    expect(staleStatus.status).toBe("locked");
    expect(staleStatus.readyCount).toBe(0);
    expect(staleStatus.members[0]?.satisfied).toBe(false);
    expect(staleStatus.members[0]?.reason).toMatch(/Unverified/i);
    expect(staleStatus.unmetPrerequisites).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Chaos Resist -10%\/0%/),
        expect.stringMatching(/Unverified: Belt/)
      ])
    );

    // Zero-member corrupt bundle stays locked rather than ready
    const emptyBundlePlan = buildUpgradePlan({
      snapshot: target,
      targetBuild: target,
      milestoneBundles: [
        { id: "empty", name: "Empty", notes: "", prerequisites: {}, memberKeys: [] }
      ]
    });
    expect(emptyBundlePlan.milestoneBundles[0]!.status).toBe("locked");
  });

  it("handles disabled gems in socketCount, gemId-only gems, duplicate skill groups, bare rune markers, reordered mods, dual-stat mods, and avoids double-crediting runes on gear", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ fireResist: 60, coldResist: 60, str: 90, reqStr: 95 }));
    const target = parseBuild(createDiffSnapshotPob2Xml({ fireResist: 60, coldResist: 60, str: 90, reqStr: 95 }));

    // Reordered mods on Body Armour should not produce a gear upgrade
    const snapChest = snapshot.items.find((i) => i.slot === "Body Armour")!;
    const targetChest = target.items.find((i) => i.slot === "Body Armour")!;
    targetChest.rawText = snapChest.rawText.split("\n").reverse().join("\n");

    // Disabled gem already occupies a socket; should NOT falsely ask for a 4-link upgrade
    snapshot.skills[0]!.gems.push({
      nameSpec: "Concentrated Effect",
      skillId: "ConcentratedEffect",
      gemId: "Metadata/Items/Gems/SkillGemConcentratedEffect",
      level: 1,
      quality: 0,
      enabled: false
    });
    snapshot.skills[0]!.socketCount = 4;
    target.skills[0]!.gems.push({
      nameSpec: "Concentrated Effect",
      skillId: "ConcentratedEffect",
      gemId: "Metadata/Items/Gems/SkillGemConcentratedEffect",
      level: 1,
      quality: 0,
      enabled: true
    });
    target.skills[0]!.socketCount = 4;

    // Duplicate primary gem skill groups get distinct keys
    target.skills.push({
      slot: "Boots",
      label: "Secondary",
      enabled: true,
      mainActiveSkill: 1,
      socketCount: 4,
      gems: [
        { nameSpec: "Whirling Blades", skillId: "WhirlingBlades", gemId: "", level: 1, quality: 0, enabled: true },
        { nameSpec: "", skillId: "", gemId: "GemSupportA", level: 1, quality: 0, enabled: true },
        { nameSpec: "Close Combat", skillId: "CloseCombat", gemId: "", level: 1, quality: 0, enabled: true },
        { nameSpec: "Martial Tempo", skillId: "MartialTempo", gemId: "", level: 1, quality: 0, enabled: true }
      ]
    });

    // Weapon 1 gets a dual-res mod in a rune line + bare {rune} marker
    const targetWeapon = target.items.find((i) => i.slot === "Weapon 1")!;
    targetWeapon.rawText = `${targetWeapon.rawText}\n{rune}\n{rune}Soul Core: +15% to Fire and Cold Resistances`;

    // Ring 1 gets a dual attribute mod directly on the gear item
    const targetRing = target.items.find((i) => i.slot === "Ring 1")!;
    targetRing.rawText = `${targetRing.rawText}\n+14 to Strength and Intelligence`;

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });

    // Reordered chest mods ignored
    expect(plan.queue.some((i) => i.key === "gear:Body Armour")).toBe(false);
    // Socket link NOT falsely recommended when 4 sockets already exist (1 disabled gem)
    expect(plan.queue.some((i) => i.key === "links:Whirling Blades")).toBe(false);
    // Missing 4-link duplicate group gets unique key #2 and emits socket-links
    expect(plan.queue.some((i) => i.key === "gem:Whirling Blades #2")).toBe(true);
    expect(plan.queue.some((i) => i.key === "links:Whirling Blades #2")).toBe(true);
    // Bare {rune} emits warning instead of empty entry
    expect(plan.warnings.some((w) => /unreadable rune marker/i.test(w))).toBe(true);
    // Rune dual-res credits rune:Weapon 1, NOT gear:Weapon 1 (which didn't change base item)
    expect(plan.queue.some((i) => i.key === "gear:Weapon 1")).toBe(false);
    const weaponRune = plan.queue.find((i) => i.key === "rune:Weapon 1");
    expect(weaponRune?.addressesDeficits).toEqual(
      expect.arrayContaining(["Fire Resistance", "Cold Resistance"])
    );
    // Ring dual-attribute mod credits Strength deficit
    const ringItem = plan.queue.find((i) => i.key === "gear:Ring 1");
    expect(ringItem?.addressesDeficits).toContain("Strength");
  });

  it("marks links: bundle members complete once the Snapshot reaches the Target socket count", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ spirit: 160 }));
    const target = parseBuild(createTargetBuildPob2Xml());
    const bundle: MilestoneBundleDefinition = {
      id: "bundle-links",
      name: "Whirling 5-Link",
      notes: "",
      prerequisites: {},
      memberKeys: ["links:Whirling Blades"]
    };

    const pendingPlan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      milestoneBundles: [bundle]
    });
    expect(pendingPlan.milestoneBundles[0]!.status).toBe("ready");
    expect(pendingPlan.milestoneBundles[0]!.readyCount).toBe(0);

    snapshot.skills[0]!.socketCount = 5;
    const completedPlan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      milestoneBundles: [bundle]
    });
    expect(completedPlan.queue.some((i) => i.key === "links:Whirling Blades")).toBe(false);
    expect(completedPlan.milestoneBundles[0]!.status).toBe("complete");
    expect(completedPlan.milestoneBundles[0]!.readyCount).toBe(1);
    expect(completedPlan.milestoneBundles[0]!.members[0]?.satisfied).toBe(true);
    expect(completedPlan.milestoneBundles[0]!.unmetPrerequisites).toEqual([]);
  });

  it("ignores weapon rune alias fallbacks when an explicit stat payload is present", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 64,
        coldResist: 64,
        lightningResist: 64,
        spirit: 130,
        spiritUnreserved: 30
      })
    );
    const target = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 64,
        coldResist: 64,
        lightningResist: 64,
        spirit: 130,
        spiritUnreserved: 30
      })
    );

    const targetWeapon = target.items.find((i) => i.slot === "Weapon 1")!;
    targetWeapon.rawText = [
      targetWeapon.rawText,
      "{rune}Desert Rune: Adds 7 to 11 Fire Damage",
      "{rune}Glacial Rune: Adds 4 to 8 Cold Damage",
      "{rune}Storm Rune: Adds 1 to 14 Lightning Damage",
      "{rune}Soul Core of Azcapa: Increased Mana Regeneration"
    ].join("\n");

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });
    const weaponRune = plan.queue.find((i) => i.key === "rune:Weapon 1");
    expect(weaponRune).toBeDefined();
    expect(weaponRune?.addressesDeficits).toEqual([]);
    expect(weaponRune?.priorityTier).toBe("general");
  });

  it("clears deficit summary prefix on locked rune and jewel bundle members promoted by bundle floors", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 75,
        coldResist: 75,
        lightningResist: 75,
        chaosResist: 50,
        spirit: 130,
        spiritUnreserved: 30
      })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    const targetJewel = target.jewels.find((j) => j.nodeId === 26725)!;
    targetJewel.rawText = `${targetJewel.rawText}\n+12 to Spirit`;
    const targetWeapon = target.items.find((i) => i.slot === "Weapon 1")!;
    targetWeapon.rawText = `${targetWeapon.rawText}\n{rune}Soul Core of Azcapa: +15 to Spirit`;

    const bundle: MilestoneBundleDefinition = {
      id: "bundle-spirit-lock",
      name: "Spirit Swap",
      notes: "",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "jewel:26725", "rune:Weapon 1"]
    };

    const plan = buildUpgradePlan({ snapshot, targetBuild: target, milestoneBundles: [bundle] });
    for (const key of ["gear:Body Armour", "jewel:26725", "rune:Weapon 1"]) {
      const item = plan.queue.find((i) => i.key === key)!;
      expect(item.bundleLocked).toBe(true);
      expect(item.addressesDeficits).toEqual([]);
      expect(item.summary).not.toMatch(/^Addresses /);
    }
  });

  it("review-7: includes prerequisite floors from bundles whose member detector threw mid-loop", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 75,
        coldResist: 75,
        lightningResist: 75,
        chaosResist: 50,
        spirit: 130,
        spiritUnreserved: 30
      })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    // Trigger a mid-loop exception in detectJewelUpgrades AFTER jewel:26725 was added to targetKeys.
    const throwingJewel = {
      nodeId: 99999,
      itemId: 99,
      rarity: "RARE",
      name: "Broken",
      baseType: "Emerald",
      get rawText(): string {
        throw new Error("Simulated patch parse crash");
      }
    };
    target.jewels.push(throwingJewel);

    const plan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      milestoneBundles: [
        {
          id: "bundle-jewel-crash",
          name: "Jewel Spirit Swap",
          notes: "",
          prerequisites: { minSpirit: 160 },
          memberKeys: ["jewel:26725"]
        }
      ]
    });

    expect(plan.warnings.some((w) => /jewels/.test(w))).toBe(true);
    expect(plan.milestoneBundles[0]?.status).toBe("locked");
    expect(plan.milestoneBundles[0]?.members[0]?.reason).toMatch(/Unverified \(jewels diff skipped\)/);
    expect(plan.hardDeficits.some((d) => d.id === "spirit" && d.required === 160)).toBe(true);
  });

  it("ranks within a priority tier by value-per-currency when pricing is provided and omits unavailable costs", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({
        fireResist: 75,
        coldResist: 75,
        lightningResist: 75,
        chaosResist: 50,
        str: 120,
        reqStr: 114,
        spirit: 180,
        spiritUnreserved: 30
      })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    // Start at 4 sockets so upgrading to 5 sockets requires only Greater Jeweller's Orb (38 ex).
    snapshot.skills[0]!.socketCount = 4;

    const plan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      pricing: {
        slotPricesEx: {
          "gear:Weapon 1": 400,
          "gear:Body Armour": 200
        },
        itemPricesInExalted: {
          "Greater Jeweller's Orb": 38,
          "Diluted Liquid Ire": 11,
          "Concentrated Liquid Suffering": 9,
          "Liquid Paranoia": 8,
          "Desert Rune": 2
        }
      }
    });

    const weapon = plan.queue.find((i) => i.key === "gear:Weapon 1")!;
    const body = plan.queue.find((i) => i.key === "gear:Body Armour")!;
    const links = plan.queue.find((i) => i.key === "links:Whirling Blades")!;
    const anoint = plan.queue.find((i) => i.key === "anoint:Amulet")!;
    const charm = plan.queue.find((i) => i.key === "flask-charm:Charm 1")!;

    expect(weapon.estimatedCostEx).toBe(400);
    expect(body.estimatedCostEx).toBe(200);
    expect(links.estimatedCostEx).toBe(38);
    expect(links.materials).toEqual([{ name: "Greater Jeweller's Orb", costEx: 38 }]);
    expect(anoint.estimatedCostEx).toBe(28);
    expect(anoint.materials).toEqual([
      { name: "Diluted Liquid Ire", costEx: 11 },
      { name: "Concentrated Liquid Suffering", costEx: 9 },
      { name: "Liquid Paranoia", costEx: 8 }
    ]);
    // Unpriced slot stays null (never fabricated 0)
    expect(charm.estimatedCostEx).toBeNull();
    // Inside general tier, anoint (66/28 = 2.36) ranks ahead of links (75/38 = 1.97) and weapon (55/400 = 0.14)
    expect(plan.queue.indexOf(anoint)).toBeLessThan(plan.queue.indexOf(links));
    expect(plan.queue.indexOf(links)).toBeLessThan(plan.queue.indexOf(weapon));
  });

  it("rejects zero-cost prices and quotes exact material quantities for gem quality, skipped Jeweller's Orb tiers, and missing runes", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ spirit: 180 }));
    const target = parseBuild(createTargetBuildPob2Xml());

    // 3 -> 5 sockets requires both Lesser and Greater Jeweller's Orbs.
    snapshot.skills[0]!.socketCount = 3;
    snapshot.skills[0]!.gems = snapshot.skills[0]!.gems.slice(0, 3);
    snapshot.skills[0]!.gems[0]!.quality = 0;
    target.skills[0]!.gems[0]!.quality = 20;

    // 1 -> 2 Desert Runes on Body Armour should quote only 1 missing Desert Rune.
    const snapChest = snapshot.items.find((i) => i.slot === "Body Armour")!;
    const targetChest = target.items.find((i) => i.slot === "Body Armour")!;
    snapChest.rawText = `${snapChest.rawText}\n{rune}Desert Rune: +12% to Fire Resistance`;
    targetChest.rawText = `${targetChest.rawText}\n{rune}Desert Rune: +12% to Fire Resistance\n{rune}Desert Rune: +12% to Fire Resistance`;

    const plan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      pricing: {
        slotPricesEx: {
          "gear:Weapon 1": 0
        },
        itemPricesInExalted: {
          "Lesser Jeweller's Orb": 5,
          "Greater Jeweller's Orb": 38,
          "Gemcutter's Prism": 3,
          "Desert Rune": 2,
          "Diluted Liquid Ire": 0
        }
      }
    });

    const weapon = plan.queue.find((i) => i.key === "gear:Weapon 1")!;
    expect(weapon.estimatedCostEx).toBeNull();
    expect(weapon.priceSource).toBe("unavailable");

    const anoint = plan.queue.find((i) => i.key === "anoint:Amulet")!;
    expect(anoint.estimatedCostEx).toBeNull();

    const links = plan.queue.find((i) => i.key === "links:Whirling Blades")!;
    expect(links.estimatedCostEx).toBe(43);
    expect(links.materials).toEqual([
      { name: "Lesser Jeweller's Orb", costEx: 5 },
      { name: "Greater Jeweller's Orb", costEx: 38 }
    ]);

    const gemUpgrade = plan.queue.find((i) => i.key === "gem:Whirling Blades")!;
    expect(gemUpgrade.estimatedCostEx).toBe(60);
    expect(gemUpgrade.materials).toEqual([
      { name: "Gemcutter's Prism", quantity: 20, costEx: 60 }
    ]);

    const chestRunes = plan.queue.find((i) => i.key === "rune:Body Armour")!;
    expect(chestRunes.estimatedCostEx).toBe(2);
    expect(chestRunes.materials).toEqual([{ name: "Desert Rune", costEx: 2 }]);
  });

  it("omits rune pricing instead of returning a partial poe.ninja total when any target rune is unrecognized", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ spirit: 180 }));
    const target = parseBuild(createTargetBuildPob2Xml());
    const targetChest = target.items.find((i) => i.slot === "Body Armour")!;
    targetChest.rawText = `${targetChest.rawText}\n{rune}Desert Rune: +12% to Fire Resistance\n{rune}Soul Core of Citaqualotl: +5% to all Elemental Resistances`;

    const plan = buildUpgradePlan({
      snapshot,
      targetBuild: target,
      pricing: {
        itemPricesInExalted: {
          "Desert Rune": 2
        }
      }
    });

    const chestRunes = plan.queue.find((i) => i.key === "rune:Body Armour")!;
    expect(chestRunes.estimatedCostEx).toBeNull();
    expect(chestRunes.priceSource).toBe("unavailable");
    expect(chestRunes.materials).toBeUndefined();
  });

  it("carries targetRarity and targetName onto unique equipment and jewel queue items", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ spirit: 180 }));
    const target = parseBuild(createTargetBuildPob2Xml());
    const targetRing = target.items.find((i) => i.slot === "Ring 1")!;
    targetRing.rarity = "UNIQUE";
    targetRing.name = "Grip of Kulemak";
    targetRing.baseType = "Abyssal Signet";

    const targetJewel = target.jewels[0]!;
    targetJewel.rarity = "UNIQUE";
    targetJewel.name = "Prism of Belief";
    targetJewel.baseType = "Diamond";
    targetJewel.rawText = "Rarity: UNIQUE\nPrism of Belief\nDiamond\n--------\n+2 to Level of all Whirling Blades Skills";

    const plan = buildUpgradePlan({ snapshot, targetBuild: target });
    const ring = plan.queue.find((i) => i.key === "gear:Ring 1")!;
    expect(ring.targetRarity).toBe("UNIQUE");
    expect(ring.targetName).toBe("Grip of Kulemak");

    const jewel = plan.queue.find((i) => i.key === `jewel:${targetJewel.nodeId}`)!;
    expect(jewel.targetRarity).toBe("UNIQUE");
    expect(jewel.targetName).toBe("Prism of Belief");
    expect(jewel.targetModLines).toEqual(["+2 to Level of all Whirling Blades Skills"]);
  });
});
