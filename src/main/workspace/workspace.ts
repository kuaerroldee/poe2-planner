import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  buildUpgradePlan,
  decodePob2Input,
  type BuildStateData,
  type MilestoneBundleDefinition,
  type MilestoneBundlePrerequisites,
  type ParsedPob2Build,
  type UpgradePlan
} from "../../core/pob";
import {
  Trade2Client,
  buildTrade2SearchPayload,
  clampFilterToRequiredFloors,
  computePriceComparison,
  deriveSlotTradeDefaults,
  matching,
  normalizePriceToExalted,
  orderedMatches,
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
  PREREQ_KEYS,
  SLOT_SEARCH_TTL_MS,
  TRADE_CATALOG_TTL_MS
} from "../../shared/constants";
import type {
  CreateProfileInput,
  ImportSnapshotResult,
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
import { runInTransaction, runWorkspaceMigrations } from "./schema";

export interface OpenPlannerWorkspaceOptions {
  userDataDir: string;
  clock?: () => Date;
  tradeClient?: Trade2Client;
}

export interface PlannerWorkspace extends PlannerApi {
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

  const getAppState = (key: string): string | null => {
    const row = db
      .prepare("SELECT value FROM app_state WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  };

  const setAppState = (key: string, value: string): void => {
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
        out[row.upgrade_key] = JSON.parse(row.filter_json) as SlotFilterConfig;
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

    for (const item of basePlan.queue) {
      if (item.subKind !== "equipment" && item.subKind !== "jewel") continue;
      const defaults = deriveSlotTradeDefaults(item, basePlan.hardDeficits);
      const saved = storedFilters[item.key];
      const effective = saved
        ? clampFilterToRequiredFloors(saved, defaults)
        : defaults.defaultFilter;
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

      const eligibleOffers = matching(offers, defaults, effective);
      const rankedOffers = orderedMatches(offers, defaults, effective);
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

  let lastCatalogError: string | null = null;

  const readWorkspaceState = (): WorkspaceState => {
    const profiles = listProfilesInternal();
    const activeProfileId = readActiveProfileId(profiles);
    const activeProfile = profiles.find((p) => p.id === activeProfileId);
    const league = activeProfile?.league ?? DEFAULT_LEAGUE;

    const latestRow = db
      .prepare(
        `SELECT id, profile_id, imported_at, parsed_json
         FROM snapshots
         WHERE profile_id = ?
         ORDER BY imported_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(activeProfileId) as SnapshotRow | undefined;

    const historyRows = db
      .prepare(
        `SELECT id, imported_at, level, class_name, ascend_class_name, dps, ehp
         FROM snapshots
         WHERE profile_id = ?
         ORDER BY imported_at DESC, rowid DESC`
      )
      .all(activeProfileId) as unknown as SnapshotHistoryRow[];

    const targetRow = db
      .prepare(
        `SELECT profile_id, title, guide_url, guide_notes, raw_xml, parsed_json, updated_at
         FROM target_builds
         WHERE profile_id = ?`
      )
      .get(activeProfileId) as TargetBuildRow | undefined;

    const parsedSnapshot = latestRow
      ? (JSON.parse(latestRow.parsed_json) as Omit<ParsedPob2Build, "rawXml">)
      : null;
    const parsedTarget = targetRow
      ? (JSON.parse(targetRow.parsed_json) as Omit<ParsedPob2Build, "rawXml">)
      : null;

    const activeSnapshot =
      latestRow && parsedSnapshot
        ? buildSnapshotSummary(latestRow.id, latestRow.profile_id, latestRow.imported_at, parsedSnapshot)
        : null;
    const activeTargetBuild =
      targetRow && parsedTarget ? buildTargetBuildSummary(targetRow, parsedTarget) : null;

    const milestoneBundles = readMilestoneBundles(activeProfileId);
    const economyRates = readEconomyRates(league);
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

    const storedFilters = readSlotFilters(activeProfileId);
    const rawSlotResults = readRawSlotResults(activeProfileId);

    const basePlan =
      parsedSnapshot && parsedTarget
        ? buildUpgradePlan({
            snapshot: parsedSnapshot,
            targetBuild: parsedTarget,
            milestoneBundles
          })
        : null;

    const { effectiveFilters, evaluatedResults, slotPricesEx } = deriveEvaluatedTradeState(
      basePlan,
      storedFilters,
      rawSlotResults,
      economyRates
    );

    const upgradePlan =
      parsedSnapshot && parsedTarget
        ? buildUpgradePlan({
            snapshot: parsedSnapshot,
            targetBuild: parsedTarget,
            milestoneBundles,
            pricing:
              economyRates || Object.keys(slotPricesEx).length > 0
                ? {
                    slotPricesEx,
                    itemPricesInExalted: economyRates?.itemPricesInExalted
                  }
                : undefined
          })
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
      milestoneBundles,
      upgradePlan,
      economyRates,
      catalogStatus,
      slotFilters: effectiveFilters,
      slotSearchResults: evaluatedResults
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

  return {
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
        db.prepare("UPDATE profiles SET updated_at = ? WHERE id = ?").run(importedAt, profileId);
        setAppState(ACTIVE_PROFILE_KEY, profileId);
      });

      const state = readWorkspaceState();
      const snapshot = buildSnapshotSummary(id, profileId, importedAt, parsedWithoutRaw);
      return { ok: true, state, snapshot };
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
          db.prepare(
            `INSERT INTO milestone_bundles (
               id, profile_id, name, notes, prerequisites_json, member_keys_json, sort_order, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            randomUUID(),
            profileId,
            name,
            notes,
            prerequisitesJson,
            memberKeysJson,
            sortOrder,
            nowIso,
            nowIso
          );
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
        catalog
      );
      const raw = await tradeClient.searchSlot(league, payload, rates);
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

    async saveSlotFilter(profileId: string, filter: SlotFilterConfig): Promise<WorkspaceState> {
      assertProfileExists(profileId);
      const currentState = readWorkspaceState();
      const item = currentState.upgradePlan?.queue.find((entry) => entry.key === filter.upgradeKey);
      const clamped =
        item && currentState.upgradePlan
          ? clampFilterToRequiredFloors(
              filter,
              deriveSlotTradeDefaults(item, currentState.upgradePlan.hardDeficits)
            )
          : filter;

      const updatedAt = clock().toISOString();
      db.prepare(
        `INSERT INTO slot_trade_filters (profile_id, upgrade_key, filter_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, upgrade_key) DO UPDATE SET
           filter_json = excluded.filter_json,
           updated_at = excluded.updated_at`
      ).run(profileId, clamped.upgradeKey, JSON.stringify(clamped), updatedAt);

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

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    }
  };
}
