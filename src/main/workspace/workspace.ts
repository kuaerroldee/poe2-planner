import { isPresetSlotKey, parseGuidePreset, serializeGuidePreset } from "../../core/guide-preset";
import type { GuidePresetDestination, GuidePresetV1, ImportGuidePresetResult } from "../../shared/guide-preset-api";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  applyLocalOverlay,
  buildOfferRawText,
  buildUpgradePlan,
  decodePob2Input,
  parsePastedItem,
  type BuildStateData,
  type LocalOverlayChange,
  type LocalOverlayChangeKind,
  type LocalOverlaySummary,
  type MilestoneBundleDefinition,
  type MilestoneBundlePrerequisites,
  type OverlayItemPayload,
  type ParsedPob2Build,
  type UpgradePlan
} from "../../core/pob";
import {
  Trade2Client,
  buildTrade2SearchPayload,
  clampFilterToRequiredFloors,
  computePriceComparison,
  createDefaultSlotFilter,
  deriveSlotTradeDefaults,
  deriveTargetAffixes,
  matching,
  normalizePriceToExalted,
  orderedMatches,
  resolveMaxPriceEx,
  searchCatalogStats,
  type EconomyRatesSnapshot,
  type SlotFilterConfig,
  type SlotTradeSearchResult,
  type TradeCatalogSnapshot,
  type TradeCatalogStatus,
  type TradeListingOffer
} from "../../core/trade";
import {
  DEFAULT_LEAGUE,
  ECONOMY_RATES_TTL_MS,
  MAX_TITLE_LENGTH,
  PREREQ_KEYS,
  SLOT_SEARCH_TTL_MS,
  TRADE_CATALOG_TTL_MS,
  TRADE_STAT_KEYS
} from "../../shared/constants";
import type { Pob2Installation } from "../../shared/setup-api";
import type { VerifyFinalistsInput } from "../../shared/pob2-verifier-api";
import type { FinalistSource } from "../pob2/verifier";
import { canonicalInstallation } from "../pob2/installation";
import type { StoredSetup } from "../setup/service";
import type {
  CreateProfileInput,
  ImportSnapshotResult,
  MarkListingBoughtInput,
  PasteItemInput,
  PasteItemResult,
  PlannerApi,
  ProfileSummary,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput,
  SaveTargetBuildResult,
  SnapshotHistoryEntry,
  SnapshotSummary,
  TargetBuildSummary,
  WorkspaceState
} from "../../shared/planner-api";
import { eligibleLiveOffer, estimateAlertStatChanges } from "../../core/watcher/alerts";
import { DEFAULT_WATCH_CAP, MAX_WATCH_CAP } from "../../core/watcher/watcher";
import type { LiveAlert, LiveAlertSettings, LiveAlertsState } from "../../shared/live-alerts-api";
import { createLiveAlertStore } from "./live-store";
import { snapshotSlotText, type SlotWatch } from "./live-watch-plan";
import { runInTransaction, runWorkspaceMigrations } from "./schema";

export interface OpenPlannerWorkspaceOptions {
  userDataDir: string;
  clock?: () => Date;
  tradeClient?: Trade2Client;
}

export interface PlannerWorkspace extends PlannerApi {
  readChosenPob2Installation(): Pob2Installation | null;
  choosePob2Installation(paths: Pob2Installation): void;
  adoptSavedPob2Installation(): Promise<void>;
  isCurrentVerification(input: VerifyFinalistsInput): boolean;
  verificationRevision(): number;
  readFinalistSource(input: VerifyFinalistsInput): FinalistSource | null;
  getLiveWatchPlan(): { targets: SlotWatch[]; settings: LiveAlertSettings };
  recordLiveOffers(watch: SlotWatch, offers: TradeListingOffer[]): LiveAlert[];
  readLiveAlerts(): Omit<LiveAlertsState, "session" | "activeCount" | "pendingCount" | "lastError" | "paused">;
  saveLiveAlertSettings(settings: LiveAlertSettings): void;
  resumeLiveWatch(key: string): void;
  markLiveAlertsRead(): void;
  dismissLiveAlert(id: string): void;
  markLiveAlertBought(id: string): Promise<WorkspaceState>;
  refreshSetupLeagues(): Promise<string[]>;
  readSetup(): { settings: StoredSetup | null; leagues: string[] };
  writeSetup(profileId: string, league: string, settings: StoredSetup): WorkspaceState;
  close(): void;
}

interface ProfileRow {
  id: string;
  name: string;
  league: string;
  created_at: string;
  updated_at: string;
  snapshot_count: number;
  latest_snapshot_at: string | null;
}

interface SnapshotRow {
  id: string;
  profile_id: string;
  imported_at: string;
  parsed_json: string;
}

interface SnapshotHistoryRow {
  id: string;
  imported_at: string;
  level: number;
  class_name: string;
  ascend_class_name: string;
  dps: number;
  ehp: number;
}

interface TargetBuildRow {
  profile_id: string;
  title: string;
  guide_url: string;
  guide_notes: string;
  raw_xml: string;
  parsed_json: string;
  updated_at: string;
}

interface MilestoneBundleRow {
  id: string;
  profile_id: string;
  name: string;
  notes: string;
  prerequisites_json: string;
  member_keys_json: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface CatalogCacheRow {
  payload_json: string;
  fetched_at: string;
}

interface EconomyCacheRow {
  league: string;
  payload_json: string;
  fetched_at: string;
}

interface SlotFilterRow {
  upgrade_key: string;
  filter_json: string;
}

interface SlotResultRow {
  upgrade_key: string;
  league: string;
  search_id: string | null;
  trade_url: string | null;
  raw_offers_json: string;
  warnings_json: string;
  fetched_at: string;
}

interface LocalOverlayRow {
  id: string;
  profile_id: string;
  snapshot_id: string;
  seq: number;
  kind: string;
  upgrade_key: string | null;
  bundle_id: string | null;
  label: string;
  payload_json: string | null;
  created_at: string;
}

const EMPTY_LOCAL_OVERLAY: LocalOverlaySummary = {
  hasChanges: false,
  changeCount: 0,
  changes: [],
  collectedByKey: {},
  equippedKeys: [],
  appliedBundleIds: [],
  unverified: false
};

const DEFAULT_PROFILE_NAME = "Main Character";
const ACTIVE_PROFILE_KEY = "active_profile_id";
const CATALOG_CACHE_KEY = "trade2_catalog";

function extractBuildOverview(parsed: BuildStateData) {
  return {
    build: parsed.build,
    vitals: parsed.vitals,
    equippedItemCount: parsed.items.length,
    skillGroupCount: parsed.skills.length,
    jewelCount: parsed.jewels.length,
    passiveNodeCount: parsed.passiveTree.nodes.length,
    notes: parsed.notes
  };
}

function buildSnapshotSummary(
  id: string,
  profileId: string,
  importedAt: string,
  parsed: BuildStateData
): SnapshotSummary {
  return {
    id,
    profileId,
    importedAt,
    ...extractBuildOverview(parsed),
    items: parsed.items,
    skills: parsed.skills,
    jewels: parsed.jewels,
    passiveTree: parsed.passiveTree
  };
}

function buildTargetBuildSummary(
  row: Pick<TargetBuildRow, "profile_id" | "title" | "guide_url" | "guide_notes" | "updated_at">,
  parsed: BuildStateData
): TargetBuildSummary {
  return {
    profileId: row.profile_id,
    title: row.title,
    guideUrl: row.guide_url,
    guideNotes: row.guide_notes,
    updatedAt: row.updated_at,
    ...extractBuildOverview(parsed),
    treeTitle: parsed.passiveTree.title
  };
}

function formatFallbackTargetTitle(parsed: BuildStateData): string {
  const treeTitle = parsed.passiveTree.title.trim();
  if (treeTitle) return treeTitle;
  const parts = [
    parsed.build.ascendClassName.trim() || parsed.build.className.trim(),
    parsed.build.level > 0 ? `Lv ${parsed.build.level}` : ""
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Target Build";
}

function normalizePrerequisites(
  raw: MilestoneBundlePrerequisites
): MilestoneBundlePrerequisites {
  const out: MilestoneBundlePrerequisites = {};
  for (const key of PREREQ_KEYS) {
    const val = raw[key];
    if (val === undefined) continue;
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      throw new Error(`Prerequisite ${key} must be a non-negative finite number.`);
    }
    out[key] = val;
  }
  return out;
}

export function openPlannerWorkspace(options: OpenPlannerWorkspaceOptions): PlannerWorkspace {
  const { userDataDir, clock = () => new Date(), tradeClient = new Trade2Client({ clock }) } = options;
  mkdirSync(userDataDir, { recursive: true });

  const dbPath = path.join(userDataDir, "poe2planner.sqlite");
  const db = new DatabaseSync(dbPath);
  let closed = false;
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA journal_mode = WAL;");
    runWorkspaceMigrations(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const liveAlerts = createLiveAlertStore(db, clock);

  const getAppState = (key: string): string | null => {
    const row = db
      .prepare("SELECT value FROM app_state WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  };

  let verificationRevision = 0;
  const presetImportRevisions = new Map<string, number>();
  const setAppState = (key: string, value: string): void => {
    if (key === ACTIVE_PROFILE_KEY && getAppState(key) !== value) verificationRevision++;
    db.prepare(
      `INSERT INTO app_state (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(key, value);
  };

  const listProfilesInternal = (): ProfileSummary[] => {
    const rows = db
      .prepare(
        `SELECT
           p.id,
           p.name,
           p.league,
           p.created_at,
           p.updated_at,
           COUNT(s.id) AS snapshot_count,
           MAX(s.imported_at) AS latest_snapshot_at
         FROM profiles p
         LEFT JOIN snapshots s ON s.profile_id = p.id
         GROUP BY p.id
         ORDER BY p.created_at ASC, p.rowid ASC`
      )
      .all() as unknown as ProfileRow[];

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      league: row.league,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      snapshotCount: Number(row.snapshot_count),
      latestSnapshotAt: row.latest_snapshot_at
    }));
  };

  const insertProfile = (name: string, league: string): string => {
    const id = randomUUID();
    const nowIso = clock().toISOString();
    db.prepare(
      "INSERT INTO profiles (id, name, league, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
    ).run(id, name, league, nowIso, nowIso);
    setAppState(ACTIVE_PROFILE_KEY, id);
    return id;
  };

  const ensureDefaultProfile = (): void => {
    const existing = db.prepare("SELECT id FROM profiles LIMIT 1").get() as
      | { id: string }
      | undefined;
    if (!existing) {
      insertProfile(DEFAULT_PROFILE_NAME, DEFAULT_LEAGUE);
    }
  };

  ensureDefaultProfile();

  const readActiveProfileId = (profiles: ProfileSummary[]): string => {
    const stored = getAppState(ACTIVE_PROFILE_KEY);
    if (stored && profiles.some((p) => p.id === stored)) {
      return stored;
    }
    const fallback = profiles[0]!.id;
    setAppState(ACTIVE_PROFILE_KEY, fallback);
    return fallback;
  };

  function readTargetBuildRow(profileId: string): TargetBuildRow | undefined {
    return db.prepare(
      `SELECT profile_id, title, guide_url, guide_notes, raw_xml, parsed_json, updated_at
       FROM target_builds WHERE profile_id = ?`
    ).get(profileId) as TargetBuildRow | undefined;
  }

  function writeTargetBuild(
    profileId: string,
    { title, guideUrl, guideNotes, rawXml, parsedJson, updatedAt }: {
      title: string; guideUrl: string; guideNotes: string; rawXml: string; parsedJson: string; updatedAt: string;
    }
  ): void {
    db.prepare(
      `INSERT INTO target_builds (
         profile_id, title, guide_url, guide_notes, raw_xml, parsed_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(profile_id) DO UPDATE SET
         title = excluded.title,
         guide_url = excluded.guide_url,
         guide_notes = excluded.guide_notes,
         raw_xml = excluded.raw_xml,
         parsed_json = excluded.parsed_json,
         updated_at = excluded.updated_at`
    ).run(profileId, title, guideUrl, guideNotes, rawXml, parsedJson, updatedAt);
  }

  function writeSlotFilter(profileId: string, filter: SlotFilterConfig, updatedAt: string, tunedWeights: readonly string[]): void {
    db.prepare(
      `INSERT INTO slot_trade_filters (profile_id, upgrade_key, filter_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(profile_id, upgrade_key) DO UPDATE SET
         filter_json = excluded.filter_json,
         updated_at = excluded.updated_at`
    ).run(profileId, filter.upgradeKey, JSON.stringify({ ...filter, tunedWeights }), updatedAt);
  }

  function readTunedWeights(profileId: string, upgradeKey: string): string[] {
    const row = db.prepare("SELECT filter_json FROM slot_trade_filters WHERE profile_id = ? AND upgrade_key = ?")
      .get(profileId, upgradeKey) as { filter_json: string } | undefined;
    if (!row) return [];
    try {
      const saved = JSON.parse(row.filter_json);
      if (Array.isArray(saved.tunedWeights)) return TRADE_STAT_KEYS.filter((key) => saved.tunedWeights.includes(key));
      return saved.tunedWeights === true ? TRADE_STAT_KEYS.filter((key) => saved.weights?.[key] !== undefined) : [];
    } catch { return []; }
  }

  function insertMilestoneBundle(
    profileId: string,
    { name, notes, prerequisites, memberKeys }: GuidePresetV1["milestoneBundles"][number],
    sortOrder: number,
    nowIso: string
  ): void {
    db.prepare(
      `INSERT INTO milestone_bundles (
         id, profile_id, name, notes, prerequisites_json, member_keys_json, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      randomUUID(),
      profileId,
      name,
      notes,
      JSON.stringify(prerequisites),
      JSON.stringify(memberKeys),
      sortOrder,
      nowIso,
      nowIso
    );
  }

  const readMilestoneBundles = (profileId: string): MilestoneBundleDefinition[] => {
    const rows = db
      .prepare(
        `SELECT id, profile_id, name, notes, prerequisites_json, member_keys_json, sort_order, created_at, updated_at
         FROM milestone_bundles
         WHERE profile_id = ?
         ORDER BY sort_order ASC, created_at ASC, rowid ASC`
      )
      .all(profileId) as unknown as MilestoneBundleRow[];

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      notes: row.notes,
      prerequisites: JSON.parse(row.prerequisites_json) as MilestoneBundlePrerequisites,
      memberKeys: JSON.parse(row.member_keys_json) as string[]
    }));
  };

  const isFresh = (fetchedAtIso: string | null | undefined, ttlMs: number): boolean => {
    if (!fetchedAtIso) return false;
    const fetchedMs = Date.parse(fetchedAtIso);
    if (Number.isNaN(fetchedMs)) return false;
    return clock().getTime() - fetchedMs < ttlMs;
  };

  const readCatalog = (): TradeCatalogSnapshot | null => {
    const row = db
      .prepare("SELECT payload_json, fetched_at FROM trade_catalog_cache WHERE cache_key = ?")
      .get(CATALOG_CACHE_KEY) as CatalogCacheRow | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload_json) as TradeCatalogSnapshot;
    } catch {
      return null;
    }
  };

  const readEconomyRates = (league: string): EconomyRatesSnapshot | null => {
    const row = db
      .prepare("SELECT league, payload_json, fetched_at FROM economy_rates_cache WHERE league = ?")
      .get(league) as EconomyCacheRow | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload_json) as EconomyRatesSnapshot;
    } catch {
      return null;
    }
  };

  const readSlotFilters = (profileId: string): Record<string, SlotFilterConfig> => {
    const rows = db
      .prepare("SELECT upgrade_key, filter_json FROM slot_trade_filters WHERE profile_id = ?")
      .all(profileId) as unknown as SlotFilterRow[];
    const out: Record<string, SlotFilterConfig> = {};
    for (const row of rows) {
      try {
        const { tunedWeights: _tunedWeights, ...filter } = JSON.parse(row.filter_json);
        out[row.upgrade_key] = filter as SlotFilterConfig;
      } catch {
        // Ignore corrupt cached filter rows safely.
      }
    }
    return out;
  };

  const readRawSlotResults = (profileId: string): SlotResultRow[] => {
    return db
      .prepare(
        `SELECT upgrade_key, league, search_id, trade_url, raw_offers_json, warnings_json, fetched_at
         FROM slot_trade_results_cache
         WHERE profile_id = ?`
      )
      .all(profileId) as unknown as SlotResultRow[];
  };

  const readLatestSnapshotRow = (profileId: string): SnapshotRow | undefined => {
    return db
      .prepare(
        `SELECT id, profile_id, imported_at, parsed_json
         FROM snapshots
         WHERE profile_id = ?
         ORDER BY imported_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(profileId) as SnapshotRow | undefined;
  };

  const readLocalOverlayChanges = (
    profileId: string,
    snapshotId: string
  ): LocalOverlayChange[] => {
    const rows = db
      .prepare(
        `SELECT id, profile_id, snapshot_id, seq, kind, upgrade_key, bundle_id, label, payload_json, created_at
         FROM local_overlay_changes
         WHERE profile_id = ? AND snapshot_id = ?
         ORDER BY seq ASC`
      )
      .all(profileId, snapshotId) as unknown as LocalOverlayRow[];
    const changes: LocalOverlayChange[] = [];
    for (const row of rows) {
      let payload: OverlayItemPayload | null = null;
      if (row.payload_json) {
        try {
          payload = JSON.parse(row.payload_json) as OverlayItemPayload;
        } catch {
          payload = null;
        }
      }
      changes.push({
        id: row.id,
        seq: row.seq,
        kind: row.kind as LocalOverlayChangeKind,
        upgradeKey: row.upgrade_key,
        bundleId: row.bundle_id,
        label: row.label,
        payload,
        createdAt: row.created_at
      });
    }
    return changes;
  };

  const appendLocalOverlayChange = (params: {
    profileId: string;
    snapshotId: string;
    kind: LocalOverlayChangeKind;
    upgradeKey: string | null;
    bundleId: string | null;
    label: string;
    payload: OverlayItemPayload | null;
    pauseWatch?: boolean;
  }): void => {
    const createdAt = clock().toISOString();
    runInTransaction(db, () => {
      const seqRow = db
        .prepare(
          `SELECT COALESCE(MAX(seq), 0) AS max_seq
           FROM local_overlay_changes
           WHERE profile_id = ? AND snapshot_id = ?`
        )
        .get(params.profileId, params.snapshotId) as { max_seq: number } | undefined;
      const nextSeq = Number(seqRow?.max_seq ?? 0) + 1;
      if (params.pauseWatch && params.upgradeKey) {
        const filter = readSlotFilters(params.profileId)[params.upgradeKey];
        if (filter?.watchEnabled) liveAlerts.pause(params.profileId, params.upgradeKey);
        liveAlerts.dismissSlot(params.profileId, params.upgradeKey);
      }
      db.prepare(
        `INSERT INTO local_overlay_changes (
           id, profile_id, snapshot_id, seq, kind, upgrade_key, bundle_id, label, payload_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        params.profileId,
        params.snapshotId,
        nextSeq,
        params.kind,
        params.upgradeKey,
        params.bundleId,
        params.label,
        params.payload ? JSON.stringify(params.payload) : null,
        createdAt
      );
    });
  };

  const deriveEvaluatedTradeState = (
    basePlan: UpgradePlan | null,
    storedFilters: Record<string, SlotFilterConfig>,
    rawResults: SlotResultRow[],
    economyRates: EconomyRatesSnapshot | null
  ): {
    effectiveFilters: Record<string, SlotFilterConfig>;
    evaluatedResults: Record<string, SlotTradeSearchResult>;
    slotPricesEx: Record<string, number | null>;
  } => {
    const effectiveFilters: Record<string, SlotFilterConfig> = { ...storedFilters };
    const evaluatedResults: Record<string, SlotTradeSearchResult> = {};
    const slotPricesEx: Record<string, number | null> = {};

    if (!basePlan) {
      return { effectiveFilters, evaluatedResults, slotPricesEx };
    }

    const rawByKey = new Map(rawResults.map((row) => [row.upgrade_key, row]));
    const catalog = readCatalog();

    for (const item of basePlan.queue) {
      if (item.subKind !== "equipment" && item.subKind !== "jewel") continue;
      const defaults = deriveSlotTradeDefaults(item, basePlan.hardDeficits);
      const saved = storedFilters[item.key];
      const baseEffective = saved
        ? clampFilterToRequiredFloors(saved, defaults)
        : defaults.defaultFilter;
      const derivedAffixes =
        baseEffective.customAffixes === undefined
          ? deriveTargetAffixes(item, catalog)
          : undefined;
      const effective =
        derivedAffixes && derivedAffixes.length > 0
          ? { ...baseEffective, customAffixes: derivedAffixes }
          : baseEffective;
      effectiveFilters[item.key] = effective;

      const raw = rawByKey.get(item.key);
      if (!raw) continue;
      let offers: TradeListingOffer[] = [];
      let warnings: string[] = [];
      try {
        offers = (JSON.parse(raw.raw_offers_json) as TradeListingOffer[]).map((offer) => ({
          ...offer,
          normalizedPriceEx: normalizePriceToExalted(
            offer.priceAmount,
            offer.priceCurrency,
            economyRates
          )
        }));
        warnings = JSON.parse(raw.warnings_json) as string[];
      } catch {
        continue;
      }

      const eligibleOffers = matching(offers, defaults, effective, economyRates);
      const rankedOffers = orderedMatches(offers, defaults, effective, economyRates);
      const cheapestEligibleEx = eligibleOffers[0]?.normalizedPriceEx ?? null;
      const priceComparison = computePriceComparison(rankedOffers, defaults, effective);

      evaluatedResults[item.key] = {
        upgradeKey: item.key,
        league: raw.league,
        searchId: raw.search_id,
        tradeUrl: raw.trade_url,
        fetchedAt: raw.fetched_at,
        warnings,
        offers,
        eligibleOffers,
        rankedOffers,
        cheapestEligibleEx,
        priceComparison
      };

      if (cheapestEligibleEx !== null) {
        slotPricesEx[item.key] = cheapestEligibleEx;
      }
    }

    return { effectiveFilters, evaluatedResults, slotPricesEx };
  };

  const readProfilePlanState = (profileId: string) => {
    const profiles = listProfilesInternal();
    const profile = profiles.find((p) => p.id === profileId);
    const league = profile?.league ?? DEFAULT_LEAGUE;
    const latestRow = readLatestSnapshotRow(profileId);
    const targetRow = readTargetBuildRow(profileId);

    const parsedSnapshot = latestRow
      ? (JSON.parse(latestRow.parsed_json) as Omit<ParsedPob2Build, "rawXml">)
      : null;
    const parsedTarget = targetRow
      ? (JSON.parse(targetRow.parsed_json) as Omit<ParsedPob2Build, "rawXml">)
      : null;

    const milestoneBundles = readMilestoneBundles(profileId);
    const overlayChanges =
      latestRow && parsedSnapshot ? readLocalOverlayChanges(profileId, latestRow.id) : [];
    const overlayResult =
      parsedSnapshot && overlayChanges.length > 0
        ? applyLocalOverlay(parsedSnapshot, overlayChanges, parsedTarget, milestoneBundles)
        : null;
    const effectiveSnapshot = overlayResult ? overlayResult.projectedSnapshot : parsedSnapshot;
    const localOverlay: LocalOverlaySummary = overlayResult
      ? overlayResult.summary
      : EMPTY_LOCAL_OVERLAY;
    const overlayInput = overlayResult
      ? {
          completedKeys: overlayResult.completedKeys,
          collectedByKey: overlayResult.collectedByKey,
          appliedBundleIds: overlayResult.appliedBundleIds
        }
      : undefined;

    const economyRates = readEconomyRates(league);
    const storedFilters = readSlotFilters(profileId);
    const rawSlotResults = readRawSlotResults(profileId).filter((row) => row.league === league);

    const basePlan =
      effectiveSnapshot && parsedTarget
        ? buildUpgradePlan({
            snapshot: effectiveSnapshot,
            targetBuild: parsedTarget,
            milestoneBundles,
            overlay: overlayInput
          })
        : null;

    const { effectiveFilters, evaluatedResults, slotPricesEx } = deriveEvaluatedTradeState(
      basePlan,
      storedFilters,
      rawSlotResults,
      economyRates
    );

    const upgradePlan =
      effectiveSnapshot && parsedTarget
        ? buildUpgradePlan({
            snapshot: effectiveSnapshot,
            targetBuild: parsedTarget,
            milestoneBundles,
            pricing:
              economyRates || Object.keys(slotPricesEx).length > 0
                ? {
                    slotPricesEx,
                    itemPricesInExalted: economyRates?.itemPricesInExalted
                  }
                : undefined,
            overlay: overlayInput
          })
        : null;

    return {
      profiles,
      league,
      latestRow,
      targetRow,
      parsedTarget,
      effectiveSnapshot,
      milestoneBundles,
      localOverlay,
      completedKeys: overlayResult ? overlayResult.completedKeys : new Set<string>(),
      economyRates,
      effectiveFilters,
      evaluatedResults,
      upgradePlan
    };
  };

  let lastCatalogError: string | null = null;

  const readWorkspaceState = (): WorkspaceState => {
    const profiles = listProfilesInternal();
    const activeProfileId = readActiveProfileId(profiles);
    const planState = readProfilePlanState(activeProfileId);

    const historyRows = db
      .prepare(
        `SELECT id, imported_at, level, class_name, ascend_class_name, dps, ehp
         FROM snapshots
         WHERE profile_id = ?
         ORDER BY imported_at DESC, rowid DESC`
      )
      .all(activeProfileId) as unknown as SnapshotHistoryRow[];

    const activeSnapshot =
      planState.latestRow && planState.effectiveSnapshot
        ? buildSnapshotSummary(
            planState.latestRow.id,
            planState.latestRow.profile_id,
            planState.latestRow.imported_at,
            planState.effectiveSnapshot
          )
        : null;
    const activeTargetBuild =
      planState.targetRow && planState.parsedTarget
        ? buildTargetBuildSummary(planState.targetRow, planState.parsedTarget)
        : null;

    const catalog = readCatalog();
    const catalogStatus: TradeCatalogStatus | null = catalog
      ? {
          fetchedAt: catalog.fetchedAt,
          leagueCount: catalog.leagues.length,
          statCount: catalog.stats.length,
          itemBaseCount: catalog.itemBases.length,
          stale: !isFresh(catalog.fetchedAt, TRADE_CATALOG_TTL_MS),
          error: lastCatalogError
        }
      : lastCatalogError
        ? {
            fetchedAt: null,
            leagueCount: 0,
            statCount: 0,
            itemBaseCount: 0,
            stale: true,
            error: lastCatalogError
          }
        : null;

    const snapshotHistory: SnapshotHistoryEntry[] = historyRows.map((row) => ({
      id: row.id,
      importedAt: row.imported_at,
      level: row.level,
      className: row.class_name,
      ascendClassName: row.ascend_class_name,
      dps: row.dps,
      ehp: row.ehp
    }));

    return {
      userDataDir,
      activeProfileId,
      profiles,
      activeSnapshot,
      snapshotHistory,
      activeTargetBuild,
      milestoneBundles: planState.milestoneBundles,
      upgradePlan: planState.upgradePlan,
      economyRates: planState.economyRates,
      catalogStatus,
      slotFilters: planState.effectiveFilters,
      slotSearchResults: planState.evaluatedResults,
      localOverlay: planState.localOverlay
    };
  };

  const assertProfileExists = (profileId: string): void => {
    const row = db.prepare("SELECT id FROM profiles WHERE id = ?").get(profileId) as
      | { id: string }
      | undefined;
    if (!row) {
      throw new Error(`Unknown profile: ${profileId}`);
    }
  };

  const currentLiveScope = () => {
    const profiles = listProfilesInternal();
    const profileId = readActiveProfileId(profiles);
    const league = profiles.find((profile) => profile.id === profileId)!.league;
    const snapshotId = readLatestSnapshotRow(profileId)?.id ?? "";
    return { profileId, league, snapshotId };
  };

  const readLiveSettings = (): LiveAlertSettings => {
    const value = getAppState("live_alert_settings");
    return value ? JSON.parse(value) as LiveAlertSettings : { maxWatches: DEFAULT_WATCH_CAP, chime: false };
  };

  const readLiveTargets = (scope: ReturnType<typeof currentLiveScope>, planState: ReturnType<typeof readProfilePlanState>): SlotWatch[] => {
    const plan = planState.upgradePlan;
    if (!plan) return [];
    const paused = new Set(liveAlerts.pausedKeys(scope.profileId));
    const catalog = readCatalog();
    const targets: SlotWatch[] = [];
    for (const item of plan.queue) {
      if (item.subKind !== "equipment" && item.subKind !== "jewel") continue;
      const filter = planState.effectiveFilters[item.key];
      if (!filter?.watchEnabled || item.collected || paused.has(item.key)) continue;
      const currency = filter.maxPriceCurrency ?? "exalted";
      const budgetAmount = currency === "exalted" ? filter.maxPriceEx : (filter.maxPriceAmount ?? null);
      const liveBudgetEx = resolveMaxPriceEx(filter, planState.economyRates);
      const hasBudget =
        liveBudgetEx !== null
          ? liveBudgetEx > 0
          : currency !== "exalted" && budgetAmount !== null && budgetAmount > 0;
      if (!hasBudget) continue;
      const defaults = deriveSlotTradeDefaults(item, plan.hardDeficits);
      const { payload } = buildTrade2SearchPayload(item, defaults, {
        ...filter, minScore: 0, minStats: { ...filter.minStats, physical: 0 }
      }, catalog, planState.economyRates);
      const revision = JSON.stringify([
        scope.profileId, scope.league, scope.snapshotId, payload, filter.weights, filter.minScore,
        filter.minStats, filter.minOpenSockets, filter.customAffixes
      ]);
      targets.push({ ...scope, key: item.key, revision, payload, rates: planState.economyRates });
    }
    return targets;
  };

  function markOfferBought(
    profileId: string, snapshotId: string, upgradeKey: string, offer: TradeListingOffer, fromLiveAlert = false
  ) {
    const planState = readProfilePlanState(profileId);
    const normalizedCostEx = normalizePriceToExalted(
      offer.priceAmount,
      offer.priceCurrency,
      planState.economyRates,
      fromLiveAlert
    );
    const activeBundle =
      planState.upgradePlan?.milestoneBundles.find(
        (b) => b.status !== "complete" && b.members.some((m) => m.upgradeKey === upgradeKey)
      ) ?? null;

    if (activeBundle) {
      const lastCollected = [...planState.localOverlay.changes]
        .reverse()
        .find(
          (c) =>
            c.kind === "collect-bundle-piece" &&
            c.upgradeKey === upgradeKey &&
            c.bundleId === activeBundle.id
        );
      if (lastCollected?.payload?.listingId === offer.id) {
        return readWorkspaceState();
      }
    } else if (planState.completedKeys.has(upgradeKey)) {
      const lastForKey = [...planState.localOverlay.changes]
        .reverse()
        .find((c) => c.upgradeKey === upgradeKey);
      if (
        !lastForKey ||
        lastForKey.kind !== "equip-standalone" ||
        lastForKey.payload?.listingId === offer.id
      ) {
        return readWorkspaceState();
      }
    }

    const kind: LocalOverlayChangeKind = activeBundle
      ? "collect-bundle-piece"
      : "equip-standalone";
    appendLocalOverlayChange({
      profileId,
      snapshotId,
      kind,
      pauseWatch: true,
      upgradeKey,
      bundleId: activeBundle?.id ?? null,
      label: activeBundle ? `${offer.name} collected` : `${offer.name} bought`,
      payload: {
        name: offer.name,
        baseType: offer.baseType,
        rarity: "",
        rawText: buildOfferRawText(offer),
        costEx: normalizedCostEx,
        source: "trade-listing",
        listingId: offer.id,
        dpsDelta: offer.dpsDelta,
        ehpDelta: offer.ehpDelta
      }
    });

    return readWorkspaceState();
  }

  let pendingPob2Installation: Pob2Installation | null = null;

  function isCurrentVerification(input: VerifyFinalistsInput): boolean {
    const profiles = listProfilesInternal();
    return readActiveProfileId(profiles) === input.profileId &&
      readLatestSnapshotRow(input.profileId)?.id === input.snapshotId;
  }

  return {
    readChosenPob2Installation() {
      const stored = getAppState("native_pob2_installation");
      return stored ? JSON.parse(stored) as Pob2Installation : null;
    },

    choosePob2Installation(paths) {
      pendingPob2Installation = paths;
    },

    async adoptSavedPob2Installation() {
      if (getAppState("native_pob2_installation") !== null) return;
      const stored = getAppState("setup_settings");
      const settings = stored === null ? null : JSON.parse(stored) as StoredSetup;
      const paths = settings && await canonicalInstallation(settings).catch(() => null);
      if (getAppState("native_pob2_installation") !== null || getAppState("setup_settings") !== stored) return;
      if (!paths && settings?.pob2Directory && settings.luaJitPath) return;
      runInTransaction(db, () => {
        if (paths) setAppState("setup_settings", JSON.stringify({ ...settings, ...paths }));
        setAppState("native_pob2_installation", JSON.stringify(paths));
      });
    },

    isCurrentVerification,
    verificationRevision: () => verificationRevision,

    readFinalistSource(input) {
      if (!isCurrentVerification(input)) return null;
      const snapshot = db.prepare("SELECT raw_xml FROM snapshots WHERE id = ? AND profile_id = ?")
        .get(input.snapshotId, input.profileId) as { raw_xml: string } | undefined;
      const results = readProfilePlanState(input.profileId).evaluatedResults[input.upgradeKey];
      if (!snapshot || !results?.rankedOffers.length) return null;
      return {
        xml: snapshot.raw_xml,
        offers: results.rankedOffers.map((offer) => ({ offerId: offer.id, itemText: offer.pob2Text ?? null }))
      };
    },

    getLiveWatchPlan() {
      const scope = currentLiveScope();
      const settings = readLiveSettings();
      const targets = scope.snapshotId ? readLiveTargets(scope, readProfilePlanState(scope.profileId)) : [];
      return { targets, settings };
    },

    recordLiveOffers(watch, offers) {
      const scope = currentLiveScope();
      if (watch.profileId !== scope.profileId || watch.snapshotId !== scope.snapshotId || watch.league !== scope.league) return [];
      const planState = readProfilePlanState(scope.profileId);
      const current = readLiveTargets(scope, planState).slice(0, readLiveSettings().maxWatches)
        .find((target) => target.key === watch.key);
      if (current?.revision !== watch.revision) return [];
      const plan = planState.upgradePlan!;
      const item = plan.queue.find((entry) => entry.key === watch.key)!;
      const defaults = deriveSlotTradeDefaults(item, plan.hardDeficits);
      const filter = planState.effectiveFilters[item.key]!;
      const equippedText = planState.effectiveSnapshot ? snapshotSlotText(planState.effectiveSnapshot, item.key) : undefined;
      return offers.flatMap((offer) => {
        const eligible = eligibleLiveOffer({
          ...offer,
          normalizedPriceEx: normalizePriceToExalted(offer.priceAmount, offer.priceCurrency, planState.economyRates, true)
        }, defaults, filter, planState.economyRates);
        if (!eligible?.seller.trim()) return [];
        const statChanges = estimateAlertStatChanges(
          equippedText, eligible
        );
        const alert = liveAlerts.record(scope, item.key, item.slot, eligible, statChanges);
        return alert ? [alert] : [];
      });
    },

    readLiveAlerts() {
      const scope = currentLiveScope();
      return {
        ...liveAlerts.read(scope), profileId: scope.profileId, settings: readLiveSettings(),
        pausedKeys: liveAlerts.pausedKeys(scope.profileId)
      };
    },

    saveLiveAlertSettings(settings) {
      if (!Number.isInteger(settings.maxWatches) || settings.maxWatches < 1 || settings.maxWatches > MAX_WATCH_CAP) {
        throw new Error(`Live Search watch limit must be between 1 and ${MAX_WATCH_CAP}.`);
      }
      setAppState("live_alert_settings", JSON.stringify(settings));
    },

    resumeLiveWatch(key) {
      liveAlerts.resume(currentLiveScope().profileId, key);
    },

    markLiveAlertsRead() {
      liveAlerts.markRead(currentLiveScope());
    },

    dismissLiveAlert(id) {
      liveAlerts.dismiss(currentLiveScope(), id);
    },

    async markLiveAlertBought(id) {
      const scope = currentLiveScope();
      const alert = liveAlerts.find(scope, id);
      if (!alert) throw new Error("This alert is no longer available.");
      const plan = readProfilePlanState(scope.profileId).upgradePlan;
      if (!plan?.queue.some((item) => item.key === alert.upgradeKey && !item.collected)) {
        throw new Error("This slot is no longer waiting for an upgrade.");
      }
      return markOfferBought(scope.profileId, scope.snapshotId, alert.upgradeKey, alert.offer, true);
    },

    refreshSetupLeagues() {
      const catalog = readCatalog();
      return catalog && isFresh(catalog.fetchedAt, TRADE_CATALOG_TTL_MS) && catalog.leagues.length
        ? Promise.resolve(catalog.leagues)
        : tradeClient.syncLeagues();
    },

    readSetup() {
      const stored = getAppState("setup_settings");
      return {
        settings: stored === null ? null : JSON.parse(stored) as StoredSetup,
        leagues: readCatalog()?.leagues ?? []
      };
    },

    writeSetup(profileId, league, settings) {
      assertProfileExists(profileId);
      if (!league) throw new Error("League name is required.");
      runInTransaction(db, () => {
        const profile = db.prepare("SELECT league FROM profiles WHERE id = ?")
          .get(profileId) as { league: string };
        if (profile.league !== league) {
          db.prepare("UPDATE profiles SET league = ?, updated_at = ? WHERE id = ?")
            .run(league, clock().toISOString(), profileId);
          db.prepare("DELETE FROM slot_trade_results_cache WHERE profile_id = ?").run(profileId);
        }
        const previous = getAppState("setup_settings");
        const previousSettings = previous === null ? null : JSON.parse(previous) as StoredSetup;
        if (getAppState("native_pob2_installation") === null &&
            (previousSettings?.pob2Directory !== settings.pob2Directory || previousSettings?.luaJitPath !== settings.luaJitPath)) {
          setAppState("native_pob2_installation", "null");
        }
        setAppState("setup_settings", JSON.stringify(settings));
        if (pendingPob2Installation?.pob2Directory === settings.pob2Directory &&
            pendingPob2Installation.luaJitPath === settings.luaJitPath) {
          setAppState("native_pob2_installation", JSON.stringify(pendingPob2Installation));
        }
      });
      pendingPob2Installation = null;
      return readWorkspaceState();
    },

    async getWorkspaceState(): Promise<WorkspaceState> {
      return readWorkspaceState();
    },

    async createProfile(input: CreateProfileInput): Promise<WorkspaceState> {
      const name = input.name.trim();
      const league = input.league.trim();
      if (!name) {
        throw new Error("Profile name is required.");
      }
      if (!league) {
        throw new Error("League name is required.");
      }
      insertProfile(name, league);
      return readWorkspaceState();
    },

    async selectProfile(profileId: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      setAppState(ACTIVE_PROFILE_KEY, profileId);
      return readWorkspaceState();
    },

    async importSnapshot(profileId: string, rawInput: string): Promise<ImportSnapshotResult> {
      assertProfileExists(profileId);
      const decoded = decodePob2Input(rawInput);
      if (!decoded.ok) {
        return { ok: false, error: decoded.error };
      }

      const id = randomUUID();
      const importedAt = clock().toISOString();
      const { rawXml, ...parsedWithoutRaw } = decoded.data;
      const parsedJson = JSON.stringify(parsedWithoutRaw);
      const previous = readLatestSnapshotRow(profileId);
      const previousBuild = previous ? JSON.parse(previous.parsed_json) as ParsedPob2Build : null;
      const equippedChanged = (key: string) => previousBuild !== null &&
        snapshotSlotText(previousBuild, key) !== snapshotSlotText(parsedWithoutRaw, key);
      const supersededWatches = Object.values(readSlotFilters(profileId))
        .filter((filter) => filter.watchEnabled && equippedChanged(filter.upgradeKey));
      const supersededAlertKeys = liveAlerts.openKeys(profileId).filter(equippedChanged);

      runInTransaction(db, () => {
        db.prepare(
          `INSERT INTO snapshots (
             id, profile_id, imported_at, raw_xml, level, class_name, ascend_class_name, dps, ehp, parsed_json
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          profileId,
          importedAt,
          rawXml,
          decoded.data.build.level,
          decoded.data.build.className,
          decoded.data.build.ascendClassName,
          decoded.data.vitals.dps,
          decoded.data.vitals.ehp,
          parsedJson
        );
        for (const watch of supersededWatches) liveAlerts.pause(profileId, watch.upgradeKey);
        for (const key of supersededAlertKeys) liveAlerts.dismissSlot(profileId, key);
        db.prepare("DELETE FROM local_overlay_changes WHERE profile_id = ?").run(profileId);
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(importedAt, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
      });

      verificationRevision++;
      const state = readWorkspaceState();
      const snapshot = buildSnapshotSummary(id, profileId, importedAt, parsedWithoutRaw);
      return { ok: true, state, snapshot };
    },

    async exportGuidePreset(profileId) {
      assertProfileExists(profileId);
      const target = readTargetBuildRow(profileId);
      if (!target) return null;
      const preset: GuidePresetV1 = {
        schemaVersion: 1,
        targetBuild: {
          title: target.title,
          pob2Export: target.raw_xml,
          guideUrl: target.guide_url,
          guideNotes: target.guide_notes
        },
        milestoneBundles: readMilestoneBundles(profileId).map(({ name, notes, prerequisites, memberKeys }) => ({
          name, notes, prerequisites, memberKeys
        })),
        slotDefaults: Object.entries(readSlotFilters(profileId))
          .filter(([key]) => isPresetSlotKey(key))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([upgradeKey, { maxPriceEx, weights }]) => {
            const tuned = readTunedWeights(profileId, upgradeKey);
            return { upgradeKey, maxPriceEx, weights: Object.fromEntries(TRADE_STAT_KEYS.flatMap((key) => {
              const weight = weights[key];
              return tuned.includes(key) && weight !== undefined
                ? [[key, weight]]
                : [];
            })) };
          })
          .filter(({ maxPriceEx, weights }) => maxPriceEx !== null || Object.keys(weights).length > 0)
      };
      const { preset: validated } = parseGuidePreset(JSON.stringify(preset));
      return serializeGuidePreset(validated);
    },

    async importGuidePreset(raw: string, destination: GuidePresetDestination): Promise<ImportGuidePresetResult> {
      let decoded: ReturnType<typeof parseGuidePreset>;
      try {
        decoded = parseGuidePreset(raw);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Could not read Guide Preset." };
      }
      const { preset, decodedTarget: { rawXml, ...parsed } } = decoded;
      const { title, guideUrl, guideNotes } = preset.targetBuild;
      const updatedAt = clock().toISOString();
      const newProfile = "newProfile" in destination ? destination.newProfile : null;
      const name = newProfile?.name.trim() ?? "";
      const league = newProfile?.league.trim() ?? "";
      if (newProfile && (!name || !league || name.length > MAX_TITLE_LENGTH || league.length > MAX_TITLE_LENGTH)) {
        return { ok: false, error: "Enter a valid profile name and league." };
      }

      const importedProfileId = runInTransaction(db, () => {
        const profileId = "profileId" in destination ? destination.profileId : insertProfile(name, league);
        assertProfileExists(profileId);
        const snapshot = readLatestSnapshotRow(profileId);
        if (snapshot && readLocalOverlayChanges(profileId, snapshot.id).length > 0) return null;
        writeTargetBuild(profileId, { title, guideUrl, guideNotes, rawXml, parsedJson: JSON.stringify(parsed), updatedAt });
        db.prepare("DELETE FROM milestone_bundles WHERE profile_id = ?").run(profileId);
        preset.milestoneBundles.forEach((bundle, index) => insertMilestoneBundle(profileId, bundle, index, updatedAt));

        const currentFilters = readSlotFilters(profileId);
        const defaults = new Map(preset.slotDefaults.map((entry) => [entry.upgradeKey, entry]));
        const keys = new Set([...Object.keys(currentFilters).filter(isPresetSlotKey), ...defaults.keys()]);
        for (const upgradeKey of keys) {
          const local = currentFilters[upgradeKey] ?? createDefaultSlotFilter(upgradeKey);
          const imported = defaults.get(upgradeKey);
          const maxPriceEx = imported?.maxPriceEx ?? null;
          const weights = imported?.weights ?? {};
          writeSlotFilter(profileId, {
            ...local,
            upgradeKey,
            maxPriceEx,
            maxPriceCurrency: "exalted",
            maxPriceAmount: maxPriceEx,
            maxPriceEquivalent: true,
            customAffixes: undefined,
            weights,
            rankingMode: !currentFilters[upgradeKey] && Object.keys(weights).length > 0 ? "score" : local.rankingMode
          }, updatedAt, Object.keys(weights));
        }

        db.prepare("DELETE FROM slot_trade_results_cache WHERE profile_id = ?").run(profileId);
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(updatedAt, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
        return profileId;
      });
      if (importedProfileId === null) {
        return { ok: false, error: "Sync PoB2 or undo unverified local changes in this profile before replacing its guide." };
      }
      presetImportRevisions.set(importedProfileId, (presetImportRevisions.get(importedProfileId) ?? 0) + 1);
      verificationRevision++;
      return { ok: true, state: readWorkspaceState() };
    },

    async saveTargetBuild(
      profileId: string,
      input: SaveTargetBuildInput
    ): Promise<SaveTargetBuildResult> {
      assertProfileExists(profileId);
      const rawTrimmed = input.rawInput?.trim() ?? "";

      let decodedNew: ParsedPob2Build | null = null;
      if (rawTrimmed) {
        const decoded = decodePob2Input(rawTrimmed);
        if (!decoded.ok) {
          return { ok: false, error: decoded.error };
        }
        decodedNew = decoded.data;
      }

      const guideUrl = input.guideUrl.trim();
      const guideNotes = input.guideNotes.trim();
      const updatedAt = clock().toISOString();

      const saved = runInTransaction(db, () => {
        const existing = db
          .prepare("SELECT title, raw_xml, parsed_json FROM target_builds WHERE profile_id = ?")
          .get(profileId) as { title: string; raw_xml: string; parsed_json: string } | undefined;

        let rawXml: string;
        let parsedJson: string;
        let parsedWithoutRaw: BuildStateData;

        if (decodedNew) {
          const { rawXml: nextXml, ...rest } = decodedNew;
          rawXml = nextXml;
          parsedWithoutRaw = rest;
          parsedJson = JSON.stringify(rest);
        } else {
          if (!existing) {
            return null;
          }
          rawXml = existing.raw_xml;
          parsedJson = existing.parsed_json;
          parsedWithoutRaw = JSON.parse(existing.parsed_json) as BuildStateData;
        }

        const title =
          input.title?.trim() ||
          (decodedNew
            ? formatFallbackTargetTitle(parsedWithoutRaw)
            : existing?.title || formatFallbackTargetTitle(parsedWithoutRaw));

        writeTargetBuild(profileId, { title, guideUrl, guideNotes, rawXml, parsedJson, updatedAt });
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(updatedAt, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
        return true;
      });

      if (!saved) {
        return {
          ok: false,
          error: {
            code: "EMPTY_INPUT",
            message: "Paste a Target Build PoB2 share code or raw <PathOfBuilding2> XML."
          }
        };
      }

      const state = readWorkspaceState();
      return { ok: true, state, targetBuild: state.activeTargetBuild! };
    },

    async saveMilestoneBundle(
      profileId: string,
      input: SaveMilestoneBundleInput
    ): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const name = input.name.trim();
      if (!name) {
        throw new Error("Milestone Bundle name is required.");
      }
      const memberKeys = [...new Set(input.memberKeys.map((k) => k.trim()).filter(Boolean))];
      if (memberKeys.length === 0) {
        throw new Error("Select at least one upgrade piece for the Milestone Bundle.");
      }
      const notes = input.notes.trim();
      const prerequisites = normalizePrerequisites(input.prerequisites);
      const nowIso = clock().toISOString();
      const prerequisitesJson = JSON.stringify(prerequisites);
      const memberKeysJson = JSON.stringify(memberKeys);

      runInTransaction(db, () => {
        if (input.id) {
          const existing = db
            .prepare("SELECT id FROM milestone_bundles WHERE id = ? AND profile_id = ?")
            .get(input.id, profileId) as { id: string } | undefined;
          if (!existing) {
            throw new Error(`Unknown Milestone Bundle: ${input.id}`);
          }
          db.prepare(
            `UPDATE milestone_bundles
             SET name = ?, notes = ?, prerequisites_json = ?, member_keys_json = ?, updated_at = ?
             WHERE id = ? AND profile_id = ?`
          ).run(name, notes, prerequisitesJson, memberKeysJson, nowIso, input.id, profileId);
        } else {
          const maxOrderRow = db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM milestone_bundles WHERE profile_id = ?"
            )
            .get(profileId) as { max_order: number } | undefined;
          const sortOrder = Number(maxOrderRow?.max_order ?? -1) + 1;
          insertMilestoneBundle(profileId, { name, notes, prerequisites, memberKeys }, sortOrder, nowIso);
        }
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(nowIso, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
      });

      return readWorkspaceState();
    },

    async deleteMilestoneBundle(profileId: string, bundleId: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const nowIso = clock().toISOString();
      runInTransaction(db, () => {
        db.prepare("DELETE FROM milestone_bundles WHERE id = ? AND profile_id = ?").run(
          bundleId,
          profileId
        );
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(nowIso, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
      });
      return readWorkspaceState();
    },

    async refreshMarketData(profileId: string, force = false): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const profileRow = db
        .prepare("SELECT league FROM profiles WHERE id = ?")
        .get(profileId) as { league: string };
      const league = profileRow.league;

      const existingCatalog = readCatalog();
      if (force || !isFresh(existingCatalog?.fetchedAt, TRADE_CATALOG_TTL_MS)) {
        try {
          const freshCatalog = await tradeClient.syncCatalog();
          lastCatalogError = null;
          db.prepare(
            `INSERT INTO trade_catalog_cache (cache_key, payload_json, fetched_at)
             VALUES (?, ?, ?)
             ON CONFLICT(cache_key) DO UPDATE SET
               payload_json = excluded.payload_json,
               fetched_at = excluded.fetched_at`
          ).run(CATALOG_CACHE_KEY, JSON.stringify(freshCatalog), freshCatalog.fetchedAt);
        } catch (err: unknown) {
          lastCatalogError =
            err instanceof Error ? err.message : "Failed to refresh Trade2 catalog.";
          if (!existingCatalog) {
            throw err;
          }
        }
      }

      const existingRates = readEconomyRates(league);
      if (force || !isFresh(existingRates?.fetchedAt, ECONOMY_RATES_TTL_MS)) {
        const freshRates = await tradeClient.syncEconomyRates(league);
        db.prepare(
          `INSERT INTO economy_rates_cache (league, payload_json, fetched_at)
           VALUES (?, ?, ?)
           ON CONFLICT(league) DO UPDATE SET
             payload_json = excluded.payload_json,
             fetched_at = excluded.fetched_at`
        ).run(league, JSON.stringify(freshRates), freshRates.fetchedAt);
      }

      return readWorkspaceState();
    },

    async searchSlotListings(
      profileId: string,
      upgradeKey: string,
      force = false
    ): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const state = readWorkspaceState();
      const profile = state.profiles.find((p) => p.id === profileId);
      const league = profile?.league ?? DEFAULT_LEAGUE;
      const item = state.upgradePlan?.queue.find((entry) => entry.key === upgradeKey);
      if (!item || (item.subKind !== "equipment" && item.subKind !== "jewel")) {
        throw new Error(`No searchable gear upgrade found for "${upgradeKey}".`);
      }

      const cachedRow = db
        .prepare(
          "SELECT fetched_at, league FROM slot_trade_results_cache WHERE profile_id = ? AND upgrade_key = ?"
        )
        .get(profileId, upgradeKey) as { fetched_at: string; league: string } | undefined;

      if (!force && cachedRow && cachedRow.league === league && isFresh(cachedRow.fetched_at, SLOT_SEARCH_TTL_MS)) {
        return state;
      }

      const defaults = deriveSlotTradeDefaults(item, state.upgradePlan!.hardDeficits);
      const filter = state.slotFilters[upgradeKey] ?? defaults.defaultFilter;
      const catalog = readCatalog();
      const rates = readEconomyRates(league);

      const { payload, warnings: queryWarnings } = buildTrade2SearchPayload(
        item,
        defaults,
        filter,
        catalog,
        rates
      );
      const presetRevision = presetImportRevisions.get(profileId);
      const raw = await tradeClient.searchSlot(league, payload, rates);
      const current = db.prepare("SELECT league FROM profiles WHERE id = ?")
        .get(profileId) as { league: string };
      if (current.league !== league || presetImportRevisions.get(profileId) !== presetRevision) {
        return readWorkspaceState();
      }
      const allWarnings = [...queryWarnings, ...raw.warnings];

      db.prepare(
        `INSERT INTO slot_trade_results_cache (
           profile_id, upgrade_key, league, search_id, trade_url, raw_offers_json, warnings_json, fetched_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, upgrade_key) DO UPDATE SET
           league = excluded.league,
           search_id = excluded.search_id,
           trade_url = excluded.trade_url,
           raw_offers_json = excluded.raw_offers_json,
           warnings_json = excluded.warnings_json,
           fetched_at = excluded.fetched_at`
      ).run(
        profileId,
        upgradeKey,
        league,
        raw.searchId,
        raw.tradeUrl,
        JSON.stringify(raw.offers),
        JSON.stringify(allWarnings),
        raw.fetchedAt
      );

      return readWorkspaceState();
    },

    async searchTradeStats(query: string) {
      return searchCatalogStats(readCatalog(), query, 25);
    },

    async saveSlotFilter(profileId: string, filter: SlotFilterConfig): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const currentState = readProfilePlanState(profileId);
      const item = currentState.upgradePlan?.queue.find((entry) => entry.key === filter.upgradeKey);
      const clamped =
        item && currentState.upgradePlan
          ? clampFilterToRequiredFloors(
              filter,
              deriveSlotTradeDefaults(item, currentState.upgradePlan.hardDeficits)
            )
          : filter;

      const derivedAffixes = item ? deriveTargetAffixes(item, readCatalog()) : [];
      const matchesDerived =
        derivedAffixes.length > 0 &&
        clamped.customAffixes !== undefined &&
        clamped.customAffixes.length === derivedAffixes.length &&
        clamped.customAffixes.every((entry, idx) => {
          const derived = derivedAffixes[idx]!;
          return (
            entry.fromTarget === true &&
            entry.statId === derived.statId &&
            entry.text === derived.text &&
            entry.min === derived.min
          );
        });
      const persistedFilter = matchesDerived
        ? { ...clamped, customAffixes: undefined }
        : clamped;

      const updatedAt = clock().toISOString();
      const previous = currentState.effectiveFilters[filter.upgradeKey]?.weights ?? readSlotFilters(profileId)[filter.upgradeKey]?.weights ?? {};
      const tuned = new Set(readTunedWeights(profileId, filter.upgradeKey));
      for (const key of TRADE_STAT_KEYS) {
        if (previous[key] !== clamped.weights[key]) {
          if (clamped.weights[key] === undefined) tuned.delete(key);
          else tuned.add(key);
        }
      }
      writeSlotFilter(profileId, persistedFilter, updatedAt, [...tuned]);

      return readWorkspaceState();
    },

    async resetSlotFilter(profileId: string, upgradeKey: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const currentState = readWorkspaceState();
      const item = currentState.upgradePlan?.queue.find((entry) => entry.key === upgradeKey);
      const existingWatch = currentState.slotFilters[upgradeKey]?.watchEnabled ?? false;

      if (item && currentState.upgradePlan) {
        const defaults = deriveSlotTradeDefaults(item, currentState.upgradePlan.hardDeficits);
        const resetFilter: SlotFilterConfig = {
          ...defaults.defaultFilter,
          watchEnabled: existingWatch
        };
        const updatedAt = clock().toISOString();
        db.prepare(
          `INSERT INTO slot_trade_filters (profile_id, upgrade_key, filter_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(profile_id, upgrade_key) DO UPDATE SET
             filter_json = excluded.filter_json,
             updated_at = excluded.updated_at`
        ).run(profileId, upgradeKey, JSON.stringify(resetFilter), updatedAt);
      } else {
        db.prepare(
          "DELETE FROM slot_trade_filters WHERE profile_id = ? AND upgrade_key = ?"
        ).run(profileId, upgradeKey);
      }

      return readWorkspaceState();
    },

    async markListingBought(
      profileId: string,
      input: MarkListingBoughtInput
    ): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (!latestRow) {
        throw new Error("Import a PoB2 Snapshot before recording a purchased item.");
      }

      const cachedRow = db
        .prepare(
          `SELECT raw_offers_json FROM slot_trade_results_cache
           WHERE profile_id = ? AND upgrade_key = ?`
        )
        .get(profileId, input.upgradeKey) as { raw_offers_json: string } | undefined;
      if (!cachedRow) {
        throw new Error(`No cached Trade2 listings found for ${input.upgradeKey}.`);
      }

      const offers = JSON.parse(cachedRow.raw_offers_json) as TradeListingOffer[];
      const offer = offers.find((entry) => entry.id === input.offerId);
      if (!offer) {
        throw new Error(`Listing ${input.offerId} was not found in cached results for ${input.upgradeKey}.`);
      }

      return markOfferBought(profileId, latestRow.id, input.upgradeKey, offer);
    },

    async pasteItem(profileId: string, input: PasteItemInput): Promise<PasteItemResult> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (!latestRow) {
        return {
          ok: false,
          error: {
            code: "NO_SNAPSHOT",
            message: "Import a PoB2 Snapshot before pasting an item."
          }
        };
      }

      const parsed = parsePastedItem(input.rawText);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }

      const planState = readProfilePlanState(profileId);
      let upgradeKey = input.targetUpgradeKey?.trim() ?? "";

      if (upgradeKey) {
        const isGearKey = upgradeKey.startsWith("gear:") && upgradeKey.length > "gear:".length;
        const isFlaskKey =
          upgradeKey.startsWith("flask-charm:") && upgradeKey.length > "flask-charm:".length;
        const jewelRaw = upgradeKey.startsWith("jewel:")
          ? upgradeKey.slice("jewel:".length)
          : "";
        const isJewelKey =
          jewelRaw.length > 0 && /^\d+$/.test(jewelRaw) && Number.isSafeInteger(Number(jewelRaw));
        if (!isGearKey && !isFlaskKey && !isJewelKey) {
          return {
            ok: false,
            error: {
              code: "UNSUPPORTED_SLOT",
              message: `Invalid target slot "${upgradeKey}" for pasted item.`
            }
          };
        }
      } else {
        let candidateKeys: string[] = [];
        if (parsed.item.isJewel) {
          const queueJewels =
            planState.upgradePlan?.queue
              .filter((item) => item.subKind === "jewel")
              .map((item) => item.key) ?? [];
          candidateKeys =
            queueJewels.length > 0
              ? queueJewels
              : (planState.effectiveSnapshot?.jewels.map((j) => `jewel:${j.nodeId}`) ?? []);
        } else {
          const allSlotKeys = parsed.item.inferredSlots.map((slot) =>
            slot.startsWith("Flask ") || slot.startsWith("Charm ")
              ? `flask-charm:${slot}`
              : `gear:${slot}`
          );
          const matchingQueueKeys =
            planState.upgradePlan?.queue
              .filter((item) => allSlotKeys.includes(item.key))
              .map((item) => item.key) ?? [];
          candidateKeys = matchingQueueKeys.length > 0 ? matchingQueueKeys : allSlotKeys;
        }

        if (candidateKeys.length === 0) {
          return {
            ok: false,
            error: {
              code: "UNSUPPORTED_SLOT",
              message: `Could not map ${parsed.item.itemClass || parsed.item.baseType} to an equipped slot.`
            }
          };
        }
        if (candidateKeys.length > 1) {
          return {
            ok: false,
            error: {
              code: "AMBIGUOUS_SLOT",
              message: "Select which slot should receive this pasted item.",
              candidateKeys
            }
          };
        }
        upgradeKey = candidateKeys[0]!;
      }

      const activeBundle =
        planState.upgradePlan?.milestoneBundles.find(
          (b) => b.status !== "complete" && b.members.some((m) => m.upgradeKey === upgradeKey)
        ) ?? null;
      const mode: "equip-standalone" | "collect-bundle-piece" = activeBundle
        ? "collect-bundle-piece"
        : "equip-standalone";
      const bundleId = activeBundle?.id ?? null;

      const lastForTarget = [...planState.localOverlay.changes]
        .reverse()
        .find(
          (c) =>
            c.kind === mode &&
            c.upgradeKey === upgradeKey &&
            c.bundleId === bundleId
        );
      if (lastForTarget?.payload?.rawText === parsed.item.rawText) {
        return {
          ok: true,
          state: readWorkspaceState(),
          mode,
          upgradeKey,
          bundleId
        };
      }

      appendLocalOverlayChange({
        profileId,
        snapshotId: latestRow.id,
        kind: mode,
        upgradeKey,
        bundleId,
        label: activeBundle ? `${parsed.item.name} collected` : `${parsed.item.name} equipped`,
        payload: {
          name: parsed.item.name,
          baseType: parsed.item.baseType,
          rarity: parsed.item.rarity,
          rawText: parsed.item.rawText,
          costEx: null,
          source: "pasted-item"
        }
      });

      const state = readWorkspaceState();
      return {
        ok: true,
        state,
        mode,
        upgradeKey,
        bundleId
      };
    },

    async completeUpgradeStep(profileId: string, upgradeKey: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (!latestRow) {
        throw new Error("Import a PoB2 Snapshot before marking a step complete.");
      }

      const planState = readProfilePlanState(profileId);
      if (planState.completedKeys.has(upgradeKey)) {
        return readWorkspaceState();
      }
      const blockingBundle = planState.upgradePlan?.milestoneBundles.find(
        (b) => b.status !== "complete" && b.members.some((m) => m.upgradeKey === upgradeKey)
      );
      if (blockingBundle) {
        throw new Error(
          `Apply ${blockingBundle.name} together rather than marking ${upgradeKey} complete individually.`
        );
      }
      const item = planState.upgradePlan?.queue.find((entry) => entry.key === upgradeKey);
      const label = item ? `${item.title} complete` : `${upgradeKey} complete`;

      appendLocalOverlayChange({
        profileId,
        snapshotId: latestRow.id,
        kind: "complete-step",
        upgradeKey,
        bundleId: null,
        label,
        payload: null
      });

      return readWorkspaceState();
    },

    async applyMilestoneBundle(profileId: string, bundleId: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (!latestRow) {
        throw new Error("Import a PoB2 Snapshot before applying a Milestone Bundle.");
      }

      const planState = readProfilePlanState(profileId);
      const bundle = planState.upgradePlan?.milestoneBundles.find((b) => b.id === bundleId);
      if (!bundle) {
        throw new Error(`Unknown Milestone Bundle: ${bundleId}`);
      }
      if (bundle.status === "complete") {
        return readWorkspaceState();
      }
      if (!bundle.canApplyTogether) {
        throw new Error(
          bundle.unmetPrerequisites.length > 0
            ? `${bundle.name} is still locked: ${bundle.unmetPrerequisites.join(", ")}.`
            : `Collect all required pieces of ${bundle.name} before applying together.`
        );
      }

      appendLocalOverlayChange({
        profileId,
        snapshotId: latestRow.id,
        kind: "apply-bundle",
        upgradeKey: null,
        bundleId: bundle.id,
        label: `${bundle.name} applied`,
        payload: null
      });

      return readWorkspaceState();
    },

    async undoLastLocalChange(profileId: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (!latestRow) {
        return readWorkspaceState();
      }
      const last = db
        .prepare(
          `SELECT id FROM local_overlay_changes
           WHERE profile_id = ? AND snapshot_id = ?
           ORDER BY seq DESC
           LIMIT 1`
        )
        .get(profileId, latestRow.id) as { id: string } | undefined;
      if (last) {
        db.prepare("DELETE FROM local_overlay_changes WHERE id = ?").run(last.id);
      }
      return readWorkspaceState();
    },

    async revertLocalChanges(profileId: string): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const latestRow = readLatestSnapshotRow(profileId);
      if (latestRow) {
        db.prepare(
          "DELETE FROM local_overlay_changes WHERE profile_id = ? AND snapshot_id = ?"
        ).run(profileId, latestRow.id);
      }
      return readWorkspaceState();
    },

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    }
  };
}
