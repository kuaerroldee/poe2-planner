import { describe, expect, it } from "vitest";
import {
  applyLocalOverlay,
  buildOfferRawText,
  buildUpgradePlan,
  decodePob2Input,
  estimatePassiveRespecGold,
  type BuildStateData,
  type LocalOverlayChange,
  type MilestoneBundleDefinition
} from "../../src/core/pob";
import { extractOverlayItemStats } from "../../src/core/pob/diff/stats";
import type { TradeListingOffer } from "../../src/core/trade";
import { createDiffSnapshotPob2Xml, createTargetBuildPob2Xml } from "../fixtures/pob2-xml";

function parseBuild(xml: string): BuildStateData {
  const result = decodePob2Input(xml);
  if (!result.ok) {
    throw new Error(`Unexpected decode failure: ${result.error.code} ${result.error.message}`);
  }
  const { rawXml: _rawXml, ...data } = result.data;
  return data;
}

const VIPER_BAND_OFFER: TradeListingOffer = {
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
  mods: { fire: 24, str: 16, life: 62, es: 48 },
  modLines: [
    "+24% to Fire Resistance",
    "+16 to Strength",
    "+62 to maximum Life",
    "+48 to maximum Energy Shield"
  ],
  dpsDelta: 6200,
  ehpDelta: 1180,
  whisper: "",
  tradeUrl: ""
};

describe("extractOverlayItemStats & buildOfferRawText", () => {
  it("parses base Spirit: N lines and flat Life/ES, and synthesizes canonical text when modLines is empty", () => {
    const stats = extractOverlayItemStats("Spirit: 52\n+24% to Fire Resistance\n+62 to maximum Life\n+48 to maximum Energy Shield");
    expect(stats.spirit).toBe(52);
    expect(stats.fireResist).toBe(24);
    expect(stats.life).toBe(62);
    expect(stats.energyShield).toBe(48);

    const minimalOffer: TradeListingOffer = {
      ...VIPER_BAND_OFFER,
      modLines: [],
      mods: { fire: 24, str: 16, spirit: 15, life: 60 }
    };
    const raw = buildOfferRawText(minimalOffer);
    const derived = extractOverlayItemStats(raw);
    expect(derived.fireResist).toBe(24);
    expect(derived.str).toBe(16);
    expect(derived.spirit).toBe(15);
    expect(derived.life).toBe(60);
  });

  it("computes a separate deterministic passive respec gold estimate", () => {
    expect(estimatePassiveRespecGold(0, 89)).toBeNull();
    expect(estimatePassiveRespecGold(6, 89)).toBe(28302);
    expect(estimatePassiveRespecGold(3, 1)).toBe(300);
  });
});

describe("applyLocalOverlay", () => {
  it("equips standalone gear with exact net stat deltas and recalculates cross-slot deficits including overcap consumption", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    // Give current Ring 1 +10% Fire Res and +10 Str so swapping to Viper Band (+24% Fire, +16 Str) yields +14% Fire (78 uncapped -> 75 capped, 3 overCap) and +6 Str (118 >= 114).
    const ring1 = snapshot.items.find((i) => i.slot === "Ring 1")!;
    ring1.rawText = "Rarity: RARE\nOld Band\nIron Ring\nImplicits: 0\n+10% to Fire Resistance\n+10 to Strength";
    snapshot.vitals.resistances.fire = 64;
    snapshot.vitals.resistances.fireOverCap = 0;

    const target = parseBuild(createTargetBuildPob2Xml());
    const changes: LocalOverlayChange[] = [
      {
        id: "c1",
        seq: 1,
        kind: "equip-standalone",
        upgradeKey: "gear:Ring 1",
        bundleId: null,
        label: "Viper Band bought",
        payload: {
          name: "Viper Band",
          baseType: "Ruby Ring",
          rarity: "Rare",
          rawText: buildOfferRawText(VIPER_BAND_OFFER),
          costEx: 28,
          source: "trade-listing",
          listingId: "viper",
          dpsDelta: 6200,
          ehpDelta: 1180
        },
        createdAt: "2026-12-31T00:00:00.000Z"
      }
    ];

    const overlaid = applyLocalOverlay(snapshot, changes, target, []);
    expect(overlaid.projectedSnapshot.vitals.resistances.fire).toBe(75);
    expect(overlaid.projectedSnapshot.vitals.resistances.fireOverCap).toBe(3);
    expect(overlaid.projectedSnapshot.vitals.attributes.str).toBe(118);
    expect(overlaid.projectedSnapshot.vitals.dps).toBe(snapshot.vitals.dps + 6200);
    expect(overlaid.projectedSnapshot.vitals.ehp).toBe(snapshot.vitals.ehp + 1180);
    expect(overlaid.completedKeys.has("gear:Ring 1")).toBe(true);

    // Build plan sees Ring 1 satisfied and Fire/Str deficits cleared
    const plan = buildUpgradePlan({
      snapshot: overlaid.projectedSnapshot,
      targetBuild: target,
      overlay: {
        completedKeys: overlaid.completedKeys,
        collectedByKey: overlaid.collectedByKey,
        appliedBundleIds: overlaid.appliedBundleIds
      }
    });
    expect(plan.hardDeficits.some((d) => d.id === "resist-fire")).toBe(false);
    expect(plan.hardDeficits.some((d) => d.id === "attr-str")).toBe(false);
    expect(plan.queue.some((q) => q.key === "gear:Ring 1")).toBe(false);
  });

  it("drops resistance below 75% and creates a cross-slot deficit when swapping out a resist item consumes overcap", () => {
    const snapshot = parseBuild(createDiffSnapshotPob2Xml({ fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 }));
    snapshot.vitals.resistances.fireOverCap = 5; // 80 uncapped
    const ring1 = snapshot.items.find((i) => i.slot === "Ring 1")!;
    ring1.rawText = "Rarity: RARE\nRes Band\nRuby Ring\nImplicits: 0\n+25% to Fire Resistance";
    const target = parseBuild(createTargetBuildPob2Xml());

    const overlaid = applyLocalOverlay(
      snapshot,
      [
        {
          id: "c1",
          seq: 1,
          kind: "equip-standalone",
          upgradeKey: "gear:Ring 1",
          bundleId: null,
          label: "Bare Ring bought",
          payload: {
            name: "Bare Ring",
            baseType: "Iron Ring",
            rarity: "Rare",
            rawText: "Rarity: RARE\nBare Ring\nIron Ring\nImplicits: 0\n+50 to maximum Life",
            costEx: 10,
            source: "pasted-item"
          },
          createdAt: "2026-12-31T00:00:00.000Z"
        }
      ],
      target,
      []
    );

    // 80 - 25 = 55% Fire Res -> new cross-slot deficit of +20%
    expect(overlaid.projectedSnapshot.vitals.resistances.fire).toBe(55);
    expect(overlaid.projectedSnapshot.vitals.resistances.fireOverCap).toBe(0);

    const plan = buildUpgradePlan({
      snapshot: overlaid.projectedSnapshot,
      targetBuild: target,
      overlay: {
        completedKeys: overlaid.completedKeys,
        collectedByKey: overlaid.collectedByKey,
        appliedBundleIds: overlaid.appliedBundleIds
      }
    });
    const fireDeficit = plan.hardDeficits.find((d) => d.id === "resist-fire");
    expect(fireDeficit?.missing).toBe(20);
  });

  it("isolates collected Milestone Bundle pieces until Apply Together updates stats and passives atomically", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    const bundle: MilestoneBundleDefinition = {
      id: "bundle-swap",
      name: "Immortal defensive swap",
      notes: "Equip armour + jewel + passives together at 160 Spirit.",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "jewel:26725", "passives:tree"]
    };

    const collectChanges: LocalOverlayChange[] = [
      {
        id: "c1",
        seq: 1,
        kind: "collect-bundle-piece",
        upgradeKey: "gear:Body Armour",
        bundleId: "bundle-swap",
        label: "Mirage Shroud collected",
        payload: {
          name: "Mirage Shroud",
          baseType: "Sleek Jacket",
          rarity: "Rare",
          rawText: "Rarity: RARE\nMirage Shroud\nSleek Jacket\nSpirit: 52\nImplicits: 0\n+52 to Spirit\n+24% to Fire Resistance",
          costEx: 245,
          source: "trade-listing"
        },
        createdAt: "2026-12-31T00:00:00.000Z"
      }
    ];

    const partial = applyLocalOverlay(snapshot, collectChanges, target, [bundle]);
    // Stats MUST remain unchanged while collecting
    expect(partial.projectedSnapshot.vitals.spirit.total).toBe(130);
    expect(partial.collectedByKey["gear:Body Armour"]?.name).toBe("Mirage Shroud");
    expect(partial.completedKeys.has("gear:Body Armour")).toBe(false);

    const partialPlan = buildUpgradePlan({
      snapshot: partial.projectedSnapshot,
      targetBuild: target,
      milestoneBundles: [bundle],
      pricing: { slotPricesEx: { "gear:Body Armour": 245, "jewel:26725": 58 } },
      overlay: {
        completedKeys: partial.completedKeys,
        collectedByKey: partial.collectedByKey,
        appliedBundleIds: partial.appliedBundleIds
      }
    });
    const partialStatus = partialPlan.milestoneBundles[0]!;
    expect(partialStatus.status).toBe("locked");
    expect(partialStatus.collectedCount).toBe(1);
    expect(partialStatus.remainingCostEx).toBe(58);
    expect(partialStatus.passiveRespecNodes).toBeGreaterThan(0);
    expect(partialStatus.passiveRespecGold).toBeGreaterThan(0);
    expect(partialStatus.canApplyTogether).toBe(false);

    // Collect the second piece (jewel) -> projected Spirit becomes 182 >= 160, bundle unlocks!
    const allCollectedChanges: LocalOverlayChange[] = [
      ...collectChanges,
      {
        id: "c2",
        seq: 2,
        kind: "collect-bundle-piece",
        upgradeKey: "jewel:26725",
        bundleId: "bundle-swap",
        label: "Gale Prism collected",
        payload: {
          name: "Gale Prism",
          baseType: "Emerald",
          rarity: "Rare",
          rawText: "Rarity: RARE\nGale Prism\nEmerald\nImplicits: 0\n8% of Damage taken Recouped as Life",
          costEx: 58,
          source: "trade-listing"
        },
        createdAt: "2026-12-31T00:00:01.000Z"
      }
    ];
    const readyOverlay = applyLocalOverlay(snapshot, allCollectedChanges, target, [bundle]);
    // Still unmutated before Apply!
    expect(readyOverlay.projectedSnapshot.vitals.spirit.total).toBe(130);

    const readyPlan = buildUpgradePlan({
      snapshot: readyOverlay.projectedSnapshot,
      targetBuild: target,
      milestoneBundles: [bundle],
      pricing: { slotPricesEx: { "gear:Body Armour": 245, "jewel:26725": 58 } },
      overlay: {
        completedKeys: readyOverlay.completedKeys,
        collectedByKey: readyOverlay.collectedByKey,
        appliedBundleIds: readyOverlay.appliedBundleIds
      }
    });
    const readyStatus = readyPlan.milestoneBundles[0]!;
    expect(readyStatus.status).toBe("ready");
    expect(readyStatus.collectedCount).toBe(2);
    expect(readyStatus.remainingCostEx).toBe(0);
    expect(readyStatus.projectedPrerequisitesMet).toBe(true);
    expect(readyStatus.canApplyTogether).toBe(true);

    // Apply set together -> Spirit jumps to 182, passives updated, bundle complete!
    const appliedOverlay = applyLocalOverlay(
      snapshot,
      [
        ...allCollectedChanges,
        {
          id: "c3",
          seq: 3,
          kind: "apply-bundle",
          upgradeKey: null,
          bundleId: "bundle-swap",
          label: "Immortal defensive swap applied",
          payload: null,
          createdAt: "2026-12-31T00:00:02.000Z"
        }
      ],
      target,
      [bundle]
    );
    expect(appliedOverlay.projectedSnapshot.vitals.spirit.total).toBe(182);
    expect(appliedOverlay.projectedSnapshot.passiveTree.nodes).toEqual(target.passiveTree.nodes);
    expect(appliedOverlay.collectedByKey).toEqual({});
    expect(appliedOverlay.appliedBundleIds.has("bundle-swap")).toBe(true);

    const appliedPlan = buildUpgradePlan({
      snapshot: appliedOverlay.projectedSnapshot,
      targetBuild: target,
      milestoneBundles: [bundle],
      overlay: {
        completedKeys: appliedOverlay.completedKeys,
        collectedByKey: appliedOverlay.collectedByKey,
        appliedBundleIds: appliedOverlay.appliedBundleIds
      }
    });
    expect(appliedPlan.milestoneBundles[0]!.status).toBe("complete");
    expect(appliedPlan.queue.some((q) => q.bundleId === "bundle-swap")).toBe(false);

    // Undo last (dropping c3) restores collected pieces and reverts Spirit to 130
    const undone = applyLocalOverlay(snapshot, allCollectedChanges, target, [bundle]);
    expect(undone.projectedSnapshot.vitals.spirit.total).toBe(130);
    expect(Object.keys(undone.collectedByKey)).toHaveLength(2);
  });

  it("marks a fully collected bundle locked with post-swap unmet prerequisites when swapping breaks a prerequisite", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ spirit: 170, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 })
    );
    const armour = snapshot.items.find((i) => i.slot === "Body Armour")!;
    armour.rawText = "Rarity: RARE\nCurrent Jacket\nSleek Jacket\nSpirit: 40\nImplicits: 0\n+40 to Spirit";
    const target = parseBuild(createTargetBuildPob2Xml());
    const bundle: MilestoneBundleDefinition = {
      id: "bundle-post-swap",
      name: "Armour swap",
      notes: "",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour"]
    };

    const collected = applyLocalOverlay(
      snapshot,
      [
        {
          id: "c1",
          seq: 1,
          kind: "collect-bundle-piece",
          upgradeKey: "gear:Body Armour",
          bundleId: "bundle-post-swap",
          label: "Low Spirit Jacket collected",
          payload: {
            name: "Low Spirit Jacket",
            baseType: "Sleek Jacket",
            rarity: "Rare",
            rawText: "Rarity: RARE\nLow Spirit Jacket\nSleek Jacket\nSpirit: 10\nImplicits: 0\n+10 to Spirit",
            costEx: 50,
            source: "trade-listing"
          },
          createdAt: "2026-12-31T00:00:00.000Z"
        }
      ],
      target,
      [bundle]
    );

    const plan = buildUpgradePlan({
      snapshot: collected.projectedSnapshot,
      targetBuild: target,
      milestoneBundles: [bundle],
      overlay: {
        completedKeys: collected.completedKeys,
        collectedByKey: collected.collectedByKey,
        appliedBundleIds: collected.appliedBundleIds
      }
    });
    const status = plan.milestoneBundles[0]!;
    expect(status.projectedPrerequisitesMet).toBe(false);
    expect(status.canApplyTogether).toBe(false);
    expect(status.status).toBe("locked");
    expect(status.unmetPrerequisites).toEqual(["Spirit 140/160"]);
  });

  it("ignores collected pieces removed from a bundle before apply-bundle replays", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 })
    );
    const target = parseBuild(createTargetBuildPob2Xml());
    const editedBundle: MilestoneBundleDefinition = {
      id: "bundle-edited",
      name: "Edited swap",
      notes: "",
      prerequisites: {},
      memberKeys: ["jewel:26725"]
    };

    const result = applyLocalOverlay(
      snapshot,
      [
        {
          id: "c1",
          seq: 1,
          kind: "collect-bundle-piece",
          upgradeKey: "gear:Body Armour",
          bundleId: "bundle-edited",
          label: "Mirage Shroud collected",
          payload: {
            name: "Mirage Shroud",
            baseType: "Sleek Jacket",
            rarity: "Rare",
            rawText: "Rarity: RARE\nMirage Shroud\nSleek Jacket\nSpirit: 52\nImplicits: 0\n+52 to Spirit",
            costEx: 245,
            source: "trade-listing"
          },
          createdAt: "2026-12-31T00:00:00.000Z"
        },
        {
          id: "c2",
          seq: 2,
          kind: "collect-bundle-piece",
          upgradeKey: "jewel:26725",
          bundleId: "bundle-edited",
          label: "Gale Prism collected",
          payload: {
            name: "Gale Prism",
            baseType: "Emerald",
            rarity: "Rare",
            rawText: "Rarity: RARE\nGale Prism\nEmerald\nImplicits: 0\n8% of Damage taken Recouped as Life",
            costEx: 58,
            source: "trade-listing"
          },
          createdAt: "2026-12-31T00:00:01.000Z"
        },
        {
          id: "c3",
          seq: 3,
          kind: "apply-bundle",
          upgradeKey: null,
          bundleId: "bundle-edited",
          label: "Edited swap applied",
          payload: null,
          createdAt: "2026-12-31T00:00:02.000Z"
        }
      ],
      target,
      [editedBundle]
    );

    expect(result.projectedSnapshot.vitals.spirit.total).toBe(130);
    expect(result.collectedByKey["gear:Body Armour"]).toBeUndefined();
    expect(result.completedKeys.has("gear:Body Armour")).toBe(false);
    expect(result.summary.equippedKeys).not.toContain("gear:Body Armour");
    expect(result.completedKeys.has("jewel:26725")).toBe(true);
    expect(result.summary.equippedKeys).toContain("jewel:26725");
  });

  it("clears a stale collectedByKey entry when equip-standalone equips the slot", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    const result = applyLocalOverlay(
      snapshot,
      [
        {
          id: "c1",
          seq: 1,
          kind: "collect-bundle-piece",
          upgradeKey: "gear:Body Armour",
          bundleId: "old-bundle",
          label: "Mirage Shroud collected",
          payload: {
            name: "Mirage Shroud",
            baseType: "Sleek Jacket",
            rarity: "Rare",
            rawText: "Rarity: RARE\nMirage Shroud\nSleek Jacket\nSpirit: 52\nImplicits: 0\n+52 to Spirit",
            costEx: 245,
            source: "trade-listing"
          },
          createdAt: "2026-12-31T00:00:00.000Z"
        },
        {
          id: "c2",
          seq: 2,
          kind: "equip-standalone",
          upgradeKey: "gear:Body Armour",
          bundleId: null,
          label: "Solo Jacket equipped",
          payload: {
            name: "Solo Jacket",
            baseType: "Sleek Jacket",
            rarity: "Rare",
            rawText: "Rarity: RARE\nSolo Jacket\nSleek Jacket\nSpirit: 20\nImplicits: 0\n+20 to Spirit",
            costEx: 40,
            source: "trade-listing"
          },
          createdAt: "2026-12-31T00:00:01.000Z"
        }
      ],
      null,
      []
    );

    expect(result.collectedByKey["gear:Body Armour"]).toBeUndefined();
    expect(result.projectedSnapshot.vitals.spirit.total).toBe(150);
    expect(result.completedKeys.has("gear:Body Armour")).toBe(true);
  });

  it("ignores malformed jewel, empty-slot gear/flask, and unknown upgrade keys without mutating items, jewels, or vitals", () => {
    const snapshot = parseBuild(
      createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 64, chaosResist: 50, str: 112, reqStr: 114 })
    );
    const initialItems = snapshot.items.length;
    const initialJewels = snapshot.jewels.length;
    const initialFire = snapshot.vitals.resistances.fire;

    const payload = {
      name: "Bad Item",
      baseType: "Emerald",
      rarity: "Rare",
      rawText: "Rarity: RARE\nBad Item\nEmerald\nImplicits: 0\n+20% to Fire Resistance",
      costEx: 10,
      source: "pasted-item" as const
    };
    const result = applyLocalOverlay(
      snapshot,
      [
        {
          id: "c1",
          seq: 1,
          kind: "equip-standalone",
          upgradeKey: "jewel:",
          bundleId: null,
          label: "Bad jewel",
          payload,
          createdAt: "2026-12-31T00:00:00.000Z"
        },
        {
          id: "c2",
          seq: 2,
          kind: "equip-standalone",
          upgradeKey: "gear:",
          bundleId: null,
          label: "Empty gear",
          payload,
          createdAt: "2026-12-31T00:00:01.000Z"
        },
        {
          id: "c3",
          seq: 3,
          kind: "equip-standalone",
          upgradeKey: "flask-charm:   ",
          bundleId: null,
          label: "Blank flask",
          payload,
          createdAt: "2026-12-31T00:00:02.000Z"
        },
        {
          id: "c4",
          seq: 4,
          kind: "equip-standalone",
          upgradeKey: "unknown:foo",
          bundleId: null,
          label: "Unknown prefix",
          payload,
          createdAt: "2026-12-31T00:00:03.000Z"
        }
      ],
      null,
      []
    );

    expect(result.projectedSnapshot.items).toHaveLength(initialItems);
    expect(result.projectedSnapshot.jewels).toHaveLength(initialJewels);
    expect(result.projectedSnapshot.jewels.some((j) => j.nodeId === 0)).toBe(false);
    expect(result.projectedSnapshot.vitals.resistances.fire).toBe(initialFire);
  });
});
