import { SETUP_CHANNELS, type SetupApi } from "../../src/shared/setup-api";
import { describe, expect, it, vi } from "vitest";
import { registerPlannerIpcHandlers, registerSetupIpcHandlers } from "../../src/main/ipc";
import { MAX_POB2_INPUT_BYTES } from "../../src/shared/constants";
import { IPC_CHANNELS } from "../../src/shared/ipc-channels";
import type { PlannerApi, WorkspaceState } from "../../src/shared/planner-api";

const EMPTY_STATE: WorkspaceState = {
  userDataDir: "/tmp/test",
  activeProfileId: "p1",
  profiles: [],
  activeSnapshot: null,
  snapshotHistory: [],
  activeTargetBuild: null,
  milestoneBundles: [],
  upgradePlan: null,
  economyRates: null,
  catalogStatus: null,
  slotFilters: {},
  slotSearchResults: {},
  localOverlay: {
    hasChanges: false,
    changeCount: 0,
    changes: [],
    collectedByKey: {},
    equippedKeys: [],
    appliedBundleIds: [],
    unverified: false
  }
};

describe("registerPlannerIpcHandlers", () => {
  it("registers all PlannerApi channels and validates runtime IPC payloads", async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipcMain = {
      handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
        handlers.set(channel, listener);
      }
    };

    const api: PlannerApi = {
      getWorkspaceState: vi.fn(async () => EMPTY_STATE),
      exportGuidePreset: vi.fn(async () => null),
      importGuidePreset: vi.fn(async () => ({ ok: false as const, error: "Invalid preset" })),
      createProfile: vi.fn(async () => EMPTY_STATE),
      selectProfile: vi.fn(async () => EMPTY_STATE),
      importSnapshot: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      saveTargetBuild: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      saveMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      deleteMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      refreshMarketData: vi.fn(async () => EMPTY_STATE),
      searchSlotListings: vi.fn(async () => EMPTY_STATE),
      searchTradeStats: vi.fn(async () => []),
      saveSlotFilter: vi.fn(async () => EMPTY_STATE),
      resetSlotFilter: vi.fn(async () => EMPTY_STATE),
      markListingBought: vi.fn(async () => EMPTY_STATE),
      pasteItem: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      completeUpgradeStep: vi.fn(async () => EMPTY_STATE),
      applyMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      undoLastLocalChange: vi.fn(async () => EMPTY_STATE),
      revertLocalChanges: vi.fn(async () => EMPTY_STATE)
    };

    registerPlannerIpcHandlers(ipcMain as never, api);

    expect([...handlers.keys()].sort()).toEqual(Object.values(IPC_CHANNELS).sort());

    await handlers.get(IPC_CHANNELS.getWorkspaceState)!(null);
    expect(api.getWorkspaceState).toHaveBeenCalledTimes(1);

    await handlers.get(IPC_CHANNELS.createProfile)!(null, { name: "Shadow", league: "Standard" });
    expect(api.createProfile).toHaveBeenCalledWith({ name: "Shadow", league: "Standard" });

    await handlers.get(IPC_CHANNELS.selectProfile)!(null, "p1");
    expect(api.selectProfile).toHaveBeenCalledWith("p1");

    await handlers.get(IPC_CHANNELS.importSnapshot)!(null, "p1", "<PathOfBuilding2/>");
    expect(api.importSnapshot).toHaveBeenCalledWith("p1", "<PathOfBuilding2/>");

    await handlers.get(IPC_CHANNELS.saveTargetBuild)!(null, "p1", {
      rawInput: "<PathOfBuilding2/>",
      title: "Peuget2",
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Immortal notes"
    });
    expect(api.saveTargetBuild).toHaveBeenCalledWith("p1", {
      rawInput: "<PathOfBuilding2/>",
      title: "Peuget2",
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Immortal notes"
    });

    await handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
      name: "Immortal Defensive Swap",
      notes: "Equip together",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "gear:Amulet"]
    });
    expect(api.saveMilestoneBundle).toHaveBeenCalledWith("p1", {
      name: "Immortal Defensive Swap",
      notes: "Equip together",
      prerequisites: { minSpirit: 160 },
      memberKeys: ["gear:Body Armour", "gear:Amulet"]
    });

    await handlers.get(IPC_CHANNELS.deleteMilestoneBundle)!(null, "p1", "bundle-1");
    expect(api.deleteMilestoneBundle).toHaveBeenCalledWith("p1", "bundle-1");

    await handlers.get(IPC_CHANNELS.refreshMarketData)!(null, "p1", true);
    expect(api.refreshMarketData).toHaveBeenCalledWith("p1", true);

    await handlers.get(IPC_CHANNELS.searchSlotListings)!(null, "p1", "gear:Ring 1", false);
    expect(api.searchSlotListings).toHaveBeenCalledWith("p1", "gear:Ring 1", false);

    await handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
      upgradeKey: "gear:Ring 1",
      maxPriceEx: 60,
      includeInPerson: false,
      minItemLevel: 80,
      minOpenSockets: 1,
      allowCorrupted: true,
      showFirst: "es",
      rankingMode: "priorities",
      priorities: ["life", "es"],
      minScore: 0,
      minStats: { fire: 11 },
      weights: { es: 0.5 },
      watchEnabled: true
    });
    expect(api.saveSlotFilter).toHaveBeenCalledTimes(1);

    await handlers.get(IPC_CHANNELS.resetSlotFilter)!(null, "p1", "gear:Ring 1");
    expect(api.resetSlotFilter).toHaveBeenCalledWith("p1", "gear:Ring 1");

    await handlers.get(IPC_CHANNELS.markListingBought)!(null, "p1", {
      upgradeKey: "gear:Ring 1",
      offerId: "viper"
    });
    expect(api.markListingBought).toHaveBeenCalledWith("p1", {
      upgradeKey: "gear:Ring 1",
      offerId: "viper"
    });

    await handlers.get(IPC_CHANNELS.pasteItem)!(null, "p1", {
      rawText: "Item Class: Rings\nRarity: Rare\nViper Band\nRuby Ring",
      targetUpgradeKey: "gear:Ring 1"
    });
    expect(api.pasteItem).toHaveBeenCalledWith("p1", {
      rawText: "Item Class: Rings\nRarity: Rare\nViper Band\nRuby Ring",
      targetUpgradeKey: "gear:Ring 1"
    });

    await handlers.get(IPC_CHANNELS.completeUpgradeStep)!(null, "p1", "anoint:Amulet");
    expect(api.completeUpgradeStep).toHaveBeenCalledWith("p1", "anoint:Amulet");

    await handlers.get(IPC_CHANNELS.applyMilestoneBundle)!(null, "p1", "bundle-1");
    expect(api.applyMilestoneBundle).toHaveBeenCalledWith("p1", "bundle-1");

    await handlers.get(IPC_CHANNELS.undoLastLocalChange)!(null, "p1");
    expect(api.undoLastLocalChange).toHaveBeenCalledWith("p1");

    await handlers.get(IPC_CHANNELS.revertLocalChanges)!(null, "p1");
    expect(api.revertLocalChanges).toHaveBeenCalledWith("p1");

    expect(() =>
      handlers.get(IPC_CHANNELS.markListingBought)!(null, "p1", { upgradeKey: "", offerId: "v" })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.pasteItem)!(null, "p1", { rawText: 123 })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.pasteItem)!(null, "p1", { rawText: "x".repeat(50_001) })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.pasteItem)!(null, "p1", {
        rawText: "Item Class: Rings\nRarity: Rare\nViper Band\nRuby Ring",
        targetUpgradeKey: "x".repeat(201)
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.applyMilestoneBundle)!(null, "p1", "")
    ).toThrow(TypeError);

    expect(() => handlers.get(IPC_CHANNELS.createProfile)!(null, null)).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.selectProfile)!(null, 123)).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.importSnapshot)!(null, "p1", 456)).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.saveTargetBuild)!(null, "p1", null)).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveTargetBuild)!(null, "p1", {
        rawInput: "x".repeat(MAX_POB2_INPUT_BYTES + 1),
        guideUrl: "",
        guideNotes: ""
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
        name: "Bad",
        notes: "",
        prerequisites: { minSpirit: -10 },
        memberKeys: ["gear:Body Armour"]
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
        name: "Too Many",
        notes: "",
        prerequisites: {},
        memberKeys: Array.from({ length: 101 }, (_, i) => `gear:Slot${i}`)
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
        name: "Bad",
        notes: "",
        prerequisites: {},
        memberKeys: [123]
      })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
        name: "NaN Prereq",
        notes: "",
        prerequisites: { minSpirit: Number.NaN },
        memberKeys: ["gear:Body Armour"]
      })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveMilestoneBundle)!(null, "p1", {
        name: "Huge Prereq",
        notes: "",
        prerequisites: { minSpirit: 100_001 },
        memberKeys: ["gear:Body Armour"]
      })
    ).toThrow(RangeError);
    expect(() => handlers.get(IPC_CHANNELS.createProfile)!(null, [])).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveTargetBuild)!(null, "p1", {
        title: "x".repeat(201),
        guideUrl: "",
        guideNotes: ""
      })
    ).toThrow(RangeError);
    expect(() => handlers.get(IPC_CHANNELS.deleteMilestoneBundle)!(null, "p1", "")).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.refreshMarketData)!(null, "p1", "yes")).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: -5,
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: 10,
        maxPriceCurrency: "mirror",
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: 10,
        maxPriceCurrency: "divine",
        maxPriceAmount: -1,
        maxPriceEquivalent: true,
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: 10,
        customAffixes: [{ statId: "", text: "Life", min: 1 }],
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(TypeError);
    await handlers.get(IPC_CHANNELS.searchTradeStats)!(null, "whirling blades");
    expect(api.searchTradeStats).toHaveBeenCalledWith("whirling blades");
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: null,
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "bogus",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: null,
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "invalid",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(TypeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: null,
        includeInPerson: false,
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "priorities",
        priorities: Array.from({ length: 17 }, () => "life"),
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(RangeError);
    expect(() =>
      handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
        upgradeKey: "gear:Ring 1",
        maxPriceEx: null,
        includeInPerson: "nope",
        minItemLevel: 0,
        minOpenSockets: 0,
        allowCorrupted: true,
        showFirst: "price",
        rankingMode: "",
        priorities: [],
        minScore: 0,
        minStats: {},
        weights: {},
        watchEnabled: false
      })
    ).toThrow(TypeError);
  });

  it("skips afterMutation for read-only searchTradeStats IPC calls", async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipcMain = {
      handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
        handlers.set(channel, listener);
      }
    };
    const afterMutation = vi.fn();
    const api: PlannerApi = {
      getWorkspaceState: vi.fn(async () => EMPTY_STATE),
      exportGuidePreset: vi.fn(async () => null),
      importGuidePreset: vi.fn(async () => ({ ok: false as const, error: "Invalid preset" })),
      createProfile: vi.fn(async () => EMPTY_STATE),
      selectProfile: vi.fn(async () => EMPTY_STATE),
      importSnapshot: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      saveTargetBuild: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      saveMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      deleteMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      refreshMarketData: vi.fn(async () => EMPTY_STATE),
      searchSlotListings: vi.fn(async () => EMPTY_STATE),
      searchTradeStats: vi.fn(async () => []),
      saveSlotFilter: vi.fn(async () => EMPTY_STATE),
      resetSlotFilter: vi.fn(async () => EMPTY_STATE),
      markListingBought: vi.fn(async () => EMPTY_STATE),
      pasteItem: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      })),
      completeUpgradeStep: vi.fn(async () => EMPTY_STATE),
      applyMilestoneBundle: vi.fn(async () => EMPTY_STATE),
      undoLastLocalChange: vi.fn(async () => EMPTY_STATE),
      revertLocalChanges: vi.fn(async () => EMPTY_STATE)
    };

    registerPlannerIpcHandlers(ipcMain as never, api, afterMutation);
    await handlers.get(IPC_CHANNELS.searchTradeStats)!(null, "whirling");
    expect(api.searchTradeStats).toHaveBeenCalledWith("whirling");
    expect(afterMutation).not.toHaveBeenCalled();

    await handlers.get(IPC_CHANNELS.saveSlotFilter)!(null, "p1", {
      upgradeKey: "gear:Ring 1",
      maxPriceEx: 10,
      includeInPerson: false,
      minItemLevel: 0,
      minOpenSockets: 0,
      allowCorrupted: true,
      showFirst: "price",
      rankingMode: "",
      priorities: [],
      minScore: 0,
      minStats: {},
      weights: {},
      watchEnabled: false
    });
    expect(afterMutation).toHaveBeenCalledTimes(1);
  });
});

describe("registerSetupIpcHandlers", () => {
  it("validates secret updates and rejects requests from outside the app document", async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipcMain = {
      handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
        handlers.set(channel, listener);
      }
    };
    const api: SetupApi = {
      getSetupState: vi.fn(),
      saveSetup: vi.fn(),
      verifyPob2Installation: vi.fn(),
      testTradeConnection: vi.fn(),
      sendDiscordTest: vi.fn(),
      openTradeSession: vi.fn(async () => ({ status: "ok" as const, message: "ok" })),
      clearTradeSession: vi.fn(async () => ({
        complete: true,
        secureStorage: true,
        leagues: [],
        pob2Directory: "",
        luaJitPath: "",
        credentials: { poeSession: "missing" as const, discordWebhook: "missing" as const },
        tradeBrowserSession: false
      }))
    };
    const appDocument = {};
    registerSetupIpcHandlers(ipcMain as never, api, (event) => event === appDocument);
    expect([...handlers.keys()].sort()).toEqual(Object.values(SETUP_CHANNELS).sort());
    const save = handlers.get(SETUP_CHANNELS.saveSetup)!;
    const input = { profileId: "p1", league: "Standard", pob2Directory: "", luaJitPath: "", poeSession: null };
    expect(() => save(null, input)).toThrow("Setup is available only from the planner window");
    expect(() => save(appDocument, { ...input, discordWebhook: "x".repeat(513) })).toThrow("512");
    await save(appDocument, input);
    expect(api.saveSetup).toHaveBeenCalledWith(input);
    expect(() => handlers.get(SETUP_CHANNELS.testTradeConnection)!(appDocument, {})).toThrow("must be a string");
    expect(() => handlers.get(SETUP_CHANNELS.openTradeSession)!(null)).toThrow("Setup is available only from the planner window");
    expect(() => handlers.get(SETUP_CHANNELS.clearTradeSession)!(null)).toThrow("Setup is available only from the planner window");
    await handlers.get(SETUP_CHANNELS.openTradeSession)!(appDocument);
    expect(api.openTradeSession).toHaveBeenCalledOnce();
    await handlers.get(SETUP_CHANNELS.clearTradeSession)!(appDocument);
    expect(api.clearTradeSession).toHaveBeenCalledOnce();
  });
});
