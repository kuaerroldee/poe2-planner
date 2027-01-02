import { POB2_VERIFIER_CHANNELS, type Pob2VerifierApi } from "../shared/pob2-verifier-api";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import {
  MAX_DISCORD_WEBHOOK_LENGTH,
  MAX_INSTALLATION_PATH_LENGTH,
  MAX_POE_SESSION_LENGTH,
  SETUP_CHANNELS,
  type Pob2Installation,
  type SetupApi
} from "../shared/setup-api";
import { LIVE_ALERTS_CHANNELS, type LiveAlertsApi } from "../shared/live-alerts-api";
import { MAX_WATCH_CAP } from "../core/watcher/watcher";
import type { MilestoneBundlePrerequisites } from "../core/pob";
import type {
  CustomAffixFilter,
  SlotFilterConfig,
  TradePriceCurrency,
  TradeRankingMode,
  TradeShowFirst,
  TradeStatKey
} from "../core/trade";
import {
  MAX_BUNDLE_MEMBERS,
  MAX_CUSTOM_AFFIXES,
  MAX_FILTER_ITEM_LEVEL,
  MAX_FILTER_PRICE_EX,
  MAX_FILTER_PRIORITIES,
  MAX_FILTER_SOCKETS,
  MAX_FILTER_STAT_VALUE,
  MAX_FILTER_WEIGHT,
  MAX_PASTE_ITEM_LENGTH,
  MAX_POB2_INPUT_BYTES,
  MAX_PREREQ_VALUE,
  MAX_STAT_ID_LENGTH,
  MAX_STAT_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  PREREQ_KEYS,
  TRADE_PRICE_CURRENCIES,
  TRADE_STAT_KEYS
} from "../shared/constants";
import { IPC_CHANNELS } from "../shared/ipc-channels";
import type {
  CreateProfileInput,
  MarkListingBoughtInput,
  PasteItemInput,
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput
} from "../shared/planner-api";

function assertObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function assertNonEmptyString(value: unknown, label: string, maxLength = MAX_TITLE_LENGTH): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
  if (value.length > maxLength) {
    throw new RangeError(`${label} exceeds maximum length (${maxLength} characters).`);
  }
  return value;
}

function assertString(value: unknown, label: string, maxLength = MAX_TEXT_LENGTH): string {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new RangeError(`${label} exceeds maximum length (${maxLength} characters).`);
  }
  return value;
}

function assertCreateProfileInput(value: unknown): CreateProfileInput {
  const candidate = assertObject(value, "Profile input");
  return {
    name: assertNonEmptyString(candidate.name, "Profile name"),
    league: assertNonEmptyString(candidate.league, "League name")
  };
}

function assertRawPob2Input(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${label} must be a string.`);
  }
  if (Buffer.byteLength(value, "utf8") > MAX_POB2_INPUT_BYTES) {
    throw new RangeError(`${label} exceeds the maximum supported size (10 MB).`);
  }
  return value;
}

function assertSaveTargetBuildInput(value: unknown): SaveTargetBuildInput {
  const candidate = assertObject(value, "Target Build input");
  const result: SaveTargetBuildInput = {
    guideUrl: assertString(candidate.guideUrl, "Guide URL", MAX_URL_LENGTH),
    guideNotes: assertString(candidate.guideNotes, "Guide notes", MAX_TEXT_LENGTH)
  };
  if (candidate.rawInput !== undefined) {
    result.rawInput = assertRawPob2Input(candidate.rawInput, "Target Build input");
  }
  if (candidate.title !== undefined) {
    result.title = assertString(candidate.title, "Target Build title", MAX_TITLE_LENGTH);
  }
  return result;
}

function assertPrerequisites(value: unknown): MilestoneBundlePrerequisites {
  const candidate = assertObject(value, "Milestone Bundle prerequisites");
  const out: MilestoneBundlePrerequisites = {};
  for (const key of PREREQ_KEYS) {
    const raw = candidate[key];
    if (raw === undefined) continue;
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      throw new TypeError(`Prerequisite ${key} must be a finite number.`);
    }
    if (raw < 0 || raw > MAX_PREREQ_VALUE) {
      throw new RangeError(`Prerequisite ${key} must be between 0 and ${MAX_PREREQ_VALUE}.`);
    }
    out[key] = raw;
  }
  return out;
}

function assertSaveMilestoneBundleInput(value: unknown): SaveMilestoneBundleInput {
  const candidate = assertObject(value, "Milestone Bundle input");
  if (!Array.isArray(candidate.memberKeys)) {
    throw new TypeError("Milestone Bundle memberKeys must be an array.");
  }
  if (candidate.memberKeys.length > MAX_BUNDLE_MEMBERS) {
    throw new RangeError(`Milestone Bundle cannot contain more than ${MAX_BUNDLE_MEMBERS} pieces.`);
  }
  const memberKeys = candidate.memberKeys.map((entry, idx) =>
    assertNonEmptyString(entry, `Milestone Bundle memberKeys[${idx}]`)
  );

  const result: SaveMilestoneBundleInput = {
    name: assertNonEmptyString(candidate.name, "Milestone Bundle name"),
    notes: assertString(candidate.notes, "Milestone Bundle notes", MAX_TEXT_LENGTH),
    prerequisites: assertPrerequisites(candidate.prerequisites),
    memberKeys
  };
  if (candidate.id !== undefined) {
    result.id = assertNonEmptyString(candidate.id, "Milestone Bundle ID");
  }
  return result;
}

const VALID_TRADE_STAT_KEY_SET = new Set<string>(TRADE_STAT_KEYS);
const VALID_TRADE_PRICE_CURRENCY_SET = new Set<string>(TRADE_PRICE_CURRENCIES);
const VALID_RANKING_MODES = new Set<string>(["", "priorities", "score"]);

function assertOptionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new TypeError(`${label} must be a boolean.`);
  }
  return value;
}

function assertBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new TypeError(`${label} must be a boolean.`);
  }
  return value;
}

function assertBoundedNumber(
  value: unknown,
  label: string,
  min: number,
  max: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
  if (value < min || value > max) {
    throw new RangeError(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function assertTradeStatKey(value: unknown, label: string): TradeStatKey {
  if (typeof value !== "string" || !VALID_TRADE_STAT_KEY_SET.has(value)) {
    throw new TypeError(`${label} must be a valid Trade2 stat key.`);
  }
  return value as TradeStatKey;
}

function assertStatNumberMap(
  value: unknown,
  label: string,
  maxValue: number
): Partial<Record<TradeStatKey, number>> {
  const candidate = assertObject(value, label);
  const out: Partial<Record<TradeStatKey, number>> = {};
  for (const [key, raw] of Object.entries(candidate)) {
    const statKey = assertTradeStatKey(key, `${label}.${key}`);
    if (raw === undefined) continue;
    out[statKey] = assertBoundedNumber(raw, `${label}.${key}`, 0, maxValue);
  }
  return out;
}

function assertCustomAffixes(value: unknown): CustomAffixFilter[] {
  if (!Array.isArray(value)) {
    throw new TypeError("customAffixes must be an array.");
  }
  if (value.length > MAX_CUSTOM_AFFIXES) {
    throw new RangeError(`customAffixes cannot exceed ${MAX_CUSTOM_AFFIXES} entries.`);
  }
  return value.map((entry, idx) => {
    const obj = assertObject(entry, `customAffixes[${idx}]`);
    const statId = assertString(obj.statId, `customAffixes[${idx}].statId`, MAX_STAT_ID_LENGTH).trim();
    if (!statId) throw new TypeError(`customAffixes[${idx}].statId must not be empty.`);
    const text = assertString(obj.text, `customAffixes[${idx}].text`, MAX_STAT_TEXT_LENGTH).trim();
    if (!text) throw new TypeError(`customAffixes[${idx}].text must not be empty.`);
    const min =
      obj.min === null || obj.min === undefined
        ? null
        : assertBoundedNumber(obj.min, `customAffixes[${idx}].min`, -MAX_FILTER_STAT_VALUE, MAX_FILTER_STAT_VALUE);
    const max =
      obj.max === undefined
        ? undefined
        : obj.max === null
          ? null
          : assertBoundedNumber(obj.max, `customAffixes[${idx}].max`, -MAX_FILTER_STAT_VALUE, MAX_FILTER_STAT_VALUE);
    const fromTarget = assertOptionalBoolean(obj.fromTarget, `customAffixes[${idx}].fromTarget`);
    return {
      statId,
      text,
      min,
      ...(max !== undefined ? { max } : {}),
      ...(fromTarget !== undefined ? { fromTarget } : {})
    };
  });
}

function assertSlotFilterConfig(value: unknown): SlotFilterConfig {
  const candidate = assertObject(value, "Slot filter config");
  const maxPriceEx =
    candidate.maxPriceEx === null || candidate.maxPriceEx === undefined
      ? null
      : assertBoundedNumber(candidate.maxPriceEx, "maxPriceEx", 0, MAX_FILTER_PRICE_EX);

  let maxPriceCurrency: TradePriceCurrency | undefined;
  if (candidate.maxPriceCurrency !== undefined) {
    if (
      typeof candidate.maxPriceCurrency !== "string" ||
      !VALID_TRADE_PRICE_CURRENCY_SET.has(candidate.maxPriceCurrency)
    ) {
      throw new TypeError("maxPriceCurrency must be a valid Trade2 price currency.");
    }
    maxPriceCurrency = candidate.maxPriceCurrency as TradePriceCurrency;
  }

  let maxPriceAmount: number | null | undefined;
  if (candidate.maxPriceAmount !== undefined) {
    maxPriceAmount =
      candidate.maxPriceAmount === null
        ? null
        : assertBoundedNumber(candidate.maxPriceAmount, "maxPriceAmount", 0, MAX_FILTER_PRICE_EX);
  }

  const maxPriceEquivalent = assertOptionalBoolean(
    candidate.maxPriceEquivalent,
    "maxPriceEquivalent"
  );

  const customAffixes =
    candidate.customAffixes === undefined
      ? undefined
      : assertCustomAffixes(candidate.customAffixes);

  const showFirstRaw = candidate.showFirst;
  let showFirst: TradeShowFirst;
  if (showFirstRaw === "price") {
    showFirst = "price";
  } else {
    showFirst = assertTradeStatKey(showFirstRaw, "showFirst");
  }

  if (typeof candidate.rankingMode !== "string" || !VALID_RANKING_MODES.has(candidate.rankingMode)) {
    throw new TypeError("rankingMode must be '', 'priorities', or 'score'.");
  }

  if (!Array.isArray(candidate.priorities)) {
    throw new TypeError("priorities must be an array.");
  }
  if (candidate.priorities.length > MAX_FILTER_PRIORITIES) {
    throw new RangeError(`priorities cannot exceed ${MAX_FILTER_PRIORITIES} entries.`);
  }
  const priorities = candidate.priorities.map((entry, idx) =>
    assertTradeStatKey(entry, `priorities[${idx}]`)
  );

  return {
    upgradeKey: assertNonEmptyString(candidate.upgradeKey, "upgradeKey"),
    maxPriceEx,
    ...(maxPriceCurrency !== undefined ? { maxPriceCurrency } : {}),
    ...(maxPriceAmount !== undefined ? { maxPriceAmount } : {}),
    ...(maxPriceEquivalent !== undefined ? { maxPriceEquivalent } : {}),
    ...(customAffixes !== undefined ? { customAffixes } : {}),
    includeInPerson: assertBoolean(candidate.includeInPerson, "includeInPerson"),
    minItemLevel: assertBoundedNumber(candidate.minItemLevel, "minItemLevel", 0, MAX_FILTER_ITEM_LEVEL),
    minOpenSockets: assertBoundedNumber(candidate.minOpenSockets, "minOpenSockets", 0, MAX_FILTER_SOCKETS),
    allowCorrupted: assertBoolean(candidate.allowCorrupted, "allowCorrupted"),
    showFirst,
    rankingMode: candidate.rankingMode as TradeRankingMode,
    priorities,
    minScore: assertBoundedNumber(candidate.minScore, "minScore", 0, MAX_FILTER_STAT_VALUE),
    minStats: assertStatNumberMap(candidate.minStats, "minStats", MAX_FILTER_STAT_VALUE),
    weights: assertStatNumberMap(candidate.weights, "weights", MAX_FILTER_WEIGHT),
    watchEnabled: assertBoolean(candidate.watchEnabled, "watchEnabled")
  };
}

function assertMarkListingBoughtInput(value: unknown): MarkListingBoughtInput {
  const candidate = assertObject(value, "Mark listing bought input");
  return {
    upgradeKey: assertNonEmptyString(candidate.upgradeKey, "upgradeKey"),
    offerId: assertNonEmptyString(candidate.offerId, "offerId")
  };
}

function assertPasteItemInput(value: unknown): PasteItemInput {
  const candidate = assertObject(value, "Paste item input");
  if (typeof candidate.rawText !== "string") {
    throw new TypeError("rawText must be a string.");
  }
  if (candidate.rawText.length > MAX_PASTE_ITEM_LENGTH) {
    throw new RangeError(`rawText cannot exceed ${MAX_PASTE_ITEM_LENGTH} characters.`);
  }
  let targetUpgradeKey: string | undefined;
  if (candidate.targetUpgradeKey !== undefined && candidate.targetUpgradeKey !== null) {
    if (typeof candidate.targetUpgradeKey !== "string") {
      throw new TypeError("targetUpgradeKey must be a string.");
    }
    const trimmed = candidate.targetUpgradeKey.trim();
    if (trimmed.length > MAX_TITLE_LENGTH) {
      throw new RangeError(`targetUpgradeKey cannot exceed ${MAX_TITLE_LENGTH} characters.`);
    }
    if (trimmed) {
      targetUpgradeKey = trimmed;
    }
  }
  return { rawText: candidate.rawText, targetUpgradeKey };
}

export function registerPlannerIpcHandlers(
  ipcMain: Pick<IpcMain, "handle">,
  workspace: PlannerApi,
  afterMutation?: () => void
): void {
  const handle: IpcMain["handle"] = (channel, listener) => ipcMain.handle(channel, (event, ...args) => {
    const result = listener(event, ...args);
    if (!afterMutation || channel === IPC_CHANNELS.getWorkspaceState || channel === IPC_CHANNELS.exportGuidePreset) return result;
    return Promise.resolve(result).then((state) => {
      afterMutation();
      return state;
    });
  });
  handle(IPC_CHANNELS.getWorkspaceState, () => workspace.getWorkspaceState());
  handle(IPC_CHANNELS.exportGuidePreset, (_event, profileId: unknown) =>
    workspace.exportGuidePreset(assertNonEmptyString(profileId, "Profile ID"))
  );
  handle(IPC_CHANNELS.importGuidePreset, (_event, raw: string, input: unknown) => {
    const destination = assertObject(input, "Guide Preset destination");
    if (Object.hasOwn(destination, "profileId") === Object.hasOwn(destination, "newProfile")) {
      throw new Error("Choose an existing or a new profile.");
    }
    return workspace.importGuidePreset(raw, Object.hasOwn(destination, "profileId")
      ? { profileId: assertNonEmptyString(destination.profileId, "Profile ID") }
      : { newProfile: assertCreateProfileInput(destination.newProfile) });
  });
  handle(IPC_CHANNELS.createProfile, (_event, input: unknown) =>
    workspace.createProfile(assertCreateProfileInput(input))
  );
  handle(IPC_CHANNELS.selectProfile, (_event, profileId: unknown) =>
    workspace.selectProfile(assertNonEmptyString(profileId, "Profile ID"))
  );
  handle(
    IPC_CHANNELS.importSnapshot,
    (_event, profileId: unknown, rawInput: unknown) =>
      workspace.importSnapshot(
        assertNonEmptyString(profileId, "Profile ID"),
        assertRawPob2Input(rawInput, "Snapshot input")
      )
  );
  handle(
    IPC_CHANNELS.saveTargetBuild,
    (_event, profileId: unknown, input: unknown) =>
      workspace.saveTargetBuild(
        assertNonEmptyString(profileId, "Profile ID"),
        assertSaveTargetBuildInput(input)
      )
  );
  handle(
    IPC_CHANNELS.saveMilestoneBundle,
    (_event, profileId: unknown, input: unknown) =>
      workspace.saveMilestoneBundle(
        assertNonEmptyString(profileId, "Profile ID"),
        assertSaveMilestoneBundleInput(input)
      )
  );
  handle(
    IPC_CHANNELS.deleteMilestoneBundle,
    (_event, profileId: unknown, bundleId: unknown) =>
      workspace.deleteMilestoneBundle(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(bundleId, "Milestone Bundle ID")
      )
  );
  handle(
    IPC_CHANNELS.refreshMarketData,
    (_event, profileId: unknown, force: unknown) =>
      workspace.refreshMarketData(
        assertNonEmptyString(profileId, "Profile ID"),
        assertOptionalBoolean(force, "force")
      )
  );
  handle(
    IPC_CHANNELS.searchSlotListings,
    (_event, profileId: unknown, upgradeKey: unknown, force: unknown) =>
      workspace.searchSlotListings(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(upgradeKey, "Upgrade key"),
        assertOptionalBoolean(force, "force")
      )
  );
  handle(
    IPC_CHANNELS.searchTradeStats,
    (_event, query: unknown) =>
      workspace.searchTradeStats(assertString(query, "Trade stat search query", MAX_TITLE_LENGTH))
  );
  handle(
    IPC_CHANNELS.saveSlotFilter,
    (_event, profileId: unknown, filter: unknown) =>
      workspace.saveSlotFilter(
        assertNonEmptyString(profileId, "Profile ID"),
        assertSlotFilterConfig(filter)
      )
  );
  handle(
    IPC_CHANNELS.resetSlotFilter,
    (_event, profileId: unknown, upgradeKey: unknown) =>
      workspace.resetSlotFilter(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(upgradeKey, "Upgrade key")
      )
  );
  handle(
    IPC_CHANNELS.markListingBought,
    (_event, profileId: unknown, input: unknown) =>
      workspace.markListingBought(
        assertNonEmptyString(profileId, "Profile ID"),
        assertMarkListingBoughtInput(input)
      )
  );
  handle(
    IPC_CHANNELS.pasteItem,
    (_event, profileId: unknown, input: unknown) =>
      workspace.pasteItem(
        assertNonEmptyString(profileId, "Profile ID"),
        assertPasteItemInput(input)
      )
  );
  handle(
    IPC_CHANNELS.completeUpgradeStep,
    (_event, profileId: unknown, upgradeKey: unknown) =>
      workspace.completeUpgradeStep(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(upgradeKey, "Upgrade key")
      )
  );
  handle(
    IPC_CHANNELS.applyMilestoneBundle,
    (_event, profileId: unknown, bundleId: unknown) =>
      workspace.applyMilestoneBundle(
        assertNonEmptyString(profileId, "Profile ID"),
        assertNonEmptyString(bundleId, "Milestone Bundle ID")
      )
  );
  handle(IPC_CHANNELS.undoLastLocalChange, (_event, profileId: unknown) =>
    workspace.undoLastLocalChange(assertNonEmptyString(profileId, "Profile ID"))
  );
  handle(IPC_CHANNELS.revertLocalChanges, (_event, profileId: unknown) =>
    workspace.revertLocalChanges(assertNonEmptyString(profileId, "Profile ID"))
  );
}

function assertInstallation(input: Record<string, unknown>): Pob2Installation {
  return {
    pob2Directory: assertString(input.pob2Directory, "PoB2 directory", MAX_INSTALLATION_PATH_LENGTH).trim(),
    luaJitPath: assertString(input.luaJitPath, "LuaJIT path", MAX_INSTALLATION_PATH_LENGTH).trim()
  };
}

export function registerSetupIpcHandlers(
  ipcMain: Pick<IpcMain, "handle">,
  setup: SetupApi,
  isPlannerDocument: (event: IpcMainInvokeEvent) => boolean,
  afterSave?: () => void
): void {
  function handle(channel: string, action: (input: unknown) => unknown): void {
    ipcMain.handle(channel, (event, input: unknown) => {
      if (!isPlannerDocument(event)) throw new Error("Setup is available only from the planner window.");
      return action(input);
    });
  }

  handle(SETUP_CHANNELS.getSetupState, (refreshLeagues) =>
    setup.getSetupState(assertOptionalBoolean(refreshLeagues, "Refresh leagues"))
  );
  handle(SETUP_CHANNELS.saveSetup, (value) => {
    const input = assertObject(value, "Setup input");
    const saved = setup.saveSetup({
      ...assertInstallation(input),
      profileId: assertNonEmptyString(input.profileId, "Profile ID"),
      league: assertNonEmptyString(input.league, "League name"),
      poeSession: input.poeSession == null ? input.poeSession : assertString(input.poeSession, "POESESSID", MAX_POE_SESSION_LENGTH),
      discordWebhook: input.discordWebhook == null ? input.discordWebhook : assertString(input.discordWebhook, "Discord webhook", MAX_DISCORD_WEBHOOK_LENGTH)
    });
    return afterSave ? saved.then((state) => {
      afterSave();
      return state;
    }) : saved;
  });
  handle(SETUP_CHANNELS.verifyPob2Installation, (value) =>
    setup.verifyPob2Installation(assertInstallation(assertObject(value, "PoB2 installation")))
  );
  handle(SETUP_CHANNELS.testTradeConnection, (value) =>
    setup.testTradeConnection(value === undefined ? undefined : assertString(value, "POESESSID", MAX_POE_SESSION_LENGTH))
  );
  handle(SETUP_CHANNELS.sendDiscordTest, (value) =>
    setup.sendDiscordTest(value === undefined ? undefined : assertString(value, "Discord webhook", MAX_DISCORD_WEBHOOK_LENGTH))
  );
  handle(SETUP_CHANNELS.openTradeSession, () => {
    if (!setup.openTradeSession) throw new Error("Trade2 browser sign-in is unavailable.");
    const result = setup.openTradeSession();
    return afterSave ? result.then((res) => {
      afterSave();
      return res;
    }) : result;
  });
  handle(SETUP_CHANNELS.clearTradeSession, () => {
    if (!setup.clearTradeSession) throw new Error("Trade2 browser sign-in is unavailable.");
    const result = setup.clearTradeSession();
    return afterSave ? result.then((res) => {
      afterSave();
      return res;
    }) : result;
  });
}


export function registerLiveAlertsIpcHandlers(
  ipcMain: Pick<IpcMain, "handle">,
  api: Omit<LiveAlertsApi, "subscribeLiveAlerts">,
  isPlannerDocument: (event: IpcMainInvokeEvent) => boolean
): void {
  function handle(channel: string, action: (input: unknown) => unknown): void {
    ipcMain.handle(channel, (event, input: unknown) => {
      if (!isPlannerDocument(event)) throw new Error("Live Alerts are available only from the planner window.");
      return action(input);
    });
  }
  handle(LIVE_ALERTS_CHANNELS.get, () => api.getLiveAlerts());
  handle(LIVE_ALERTS_CHANNELS.read, () => api.markLiveAlertsRead());
  handle(LIVE_ALERTS_CHANNELS.saveSettings, (value) => {
    const input = assertObject(value, "Live Alert settings");
    const maxWatches = assertBoundedNumber(input.maxWatches, "Watch limit", 1, MAX_WATCH_CAP);
    if (!Number.isInteger(maxWatches)) throw new Error("Watch limit must be a whole number.");
    return api.saveLiveAlertSettings({ maxWatches, chime: assertBoolean(input.chime, "Audio chime") });
  });
  handle(LIVE_ALERTS_CHANNELS.dismiss, (id) => api.dismissLiveAlert(assertNonEmptyString(id, "Alert ID")));
  handle(LIVE_ALERTS_CHANNELS.bought, (id) => api.markLiveAlertBought(assertNonEmptyString(id, "Alert ID")));
  handle(LIVE_ALERTS_CHANNELS.resume, (key) => api.resumeLiveWatch(assertNonEmptyString(key, "Upgrade key")));
  handle(LIVE_ALERTS_CHANNELS.resumeAll, () => api.resumeAllLiveWatches());
}


export function registerPob2VerifierIpcHandlers(
  ipcMain: Pick<IpcMain, "handle">,
  api: Pob2VerifierApi,
  isPlannerDocument: (event: IpcMainInvokeEvent) => boolean
): void {
  ipcMain.handle(POB2_VERIFIER_CHANNELS.chooseInstallation, (event) => {
    if (!isPlannerDocument(event)) throw new Error("PoB2 setup is available from the planner window.");
    return api.chooseInstallation();
  });
  ipcMain.handle(POB2_VERIFIER_CHANNELS.verifyFinalists, (event, value: unknown) => {
    if (!isPlannerDocument(event)) throw new Error("PoB2 verification is available from the planner window.");
    const input = assertObject(value, "PoB2 verification input");
    return api.verifyFinalists({
      profileId: assertNonEmptyString(input.profileId, "Profile ID"),
      snapshotId: assertNonEmptyString(input.snapshotId, "Snapshot ID"),
      upgradeKey: assertNonEmptyString(input.upgradeKey, "Upgrade key")
    });
  });
}
