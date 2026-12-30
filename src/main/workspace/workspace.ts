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
  type ParsedPob2Build
} from "../../core/pob";
import { DEFAULT_LEAGUE } from "../../shared/constants";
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
import { runWorkspaceMigrations } from "./schema";

export interface OpenPlannerWorkspaceOptions {
  userDataDir: string;
  clock?: () => Date;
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

const DEFAULT_PROFILE_NAME = "Main Character";
const ACTIVE_PROFILE_KEY = "active_profile_id";

const PREREQ_KEYS: Array<keyof MilestoneBundlePrerequisites> = [
  "minSpirit",
  "minFireResist",
  "minColdResist",
  "minLightningResist",
  "minChaosResist",
  "minStr",
  "minDex",
  "minInt"
];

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
    build: parsed.build,
    vitals: parsed.vitals,
    equippedItemCount: parsed.items.length,
    skillGroupCount: parsed.skills.length,
    jewelCount: parsed.jewels.length,
    passiveNodeCount: parsed.passiveTree.nodes.length,
    items: parsed.items,
    skills: parsed.skills,
    jewels: parsed.jewels,
    passiveTree: parsed.passiveTree,
    notes: parsed.notes
  };
}

function buildTargetBuildSummary(
  profileId: string,
  title: string,
  guideUrl: string,
  guideNotes: string,
  updatedAt: string,
  parsed: BuildStateData
): TargetBuildSummary {
  return {
    profileId,
    title,
    guideUrl,
    guideNotes,
    updatedAt,
    build: parsed.build,
    vitals: parsed.vitals,
    equippedItemCount: parsed.items.length,
    skillGroupCount: parsed.skills.length,
    jewelCount: parsed.jewels.length,
    passiveNodeCount: parsed.passiveTree.nodes.length,
    treeTitle: parsed.passiveTree.title,
    notes: parsed.notes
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
    if (val > 0) {
      out[key] = val;
    }
  }
  return out;
}

function runInTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Preserve the original failure if SQLite already rolled back.
    }
    throw err;
  }
}

export function openPlannerWorkspace(options: OpenPlannerWorkspaceOptions): PlannerWorkspace {
  const { userDataDir, clock = () => new Date() } = options;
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

  const readWorkspaceState = (): WorkspaceState => {
    const profiles = listProfilesInternal();
    const activeProfileId = readActiveProfileId(profiles);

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
      targetRow && parsedTarget
        ? buildTargetBuildSummary(
            targetRow.profile_id,
            targetRow.title,
            targetRow.guide_url,
            targetRow.guide_notes,
            targetRow.updated_at,
            parsedTarget
          )
        : null;

    const milestoneBundles = readMilestoneBundles(activeProfileId);
    const upgradePlan =
      parsedSnapshot && parsedTarget
        ? buildUpgradePlan({
            snapshot: parsedSnapshot,
            targetBuild: parsedTarget,
            milestoneBundles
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
      upgradePlan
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

      let rawXml: string;
      let parsedWithoutRaw: BuildStateData;
      let parsedJson: string;

      if (rawTrimmed) {
        const decoded = decodePob2Input(rawTrimmed);
        if (!decoded.ok) {
          return { ok: false, error: decoded.error };
        }
        const { rawXml: decodedXml, ...rest } = decoded.data;
        rawXml = decodedXml;
        parsedWithoutRaw = rest;
        parsedJson = JSON.stringify(rest);
      } else {
        const existing = db
          .prepare("SELECT raw_xml, parsed_json FROM target_builds WHERE profile_id = ?")
          .get(profileId) as { raw_xml: string; parsed_json: string } | undefined;
        if (!existing) {
          return {
            ok: false,
            error: {
              code: "EMPTY_INPUT",
              message: "Paste a Target Build PoB2 share code or raw <PathOfBuilding2> XML."
            }
          };
        }
        rawXml = existing.raw_xml;
        parsedJson = existing.parsed_json;
        parsedWithoutRaw = JSON.parse(existing.parsed_json) as BuildStateData;
      }

      const title = input.title?.trim() || formatFallbackTargetTitle(parsedWithoutRaw);
      const guideUrl = input.guideUrl.trim();
      const guideNotes = input.guideNotes.trim();
      const updatedAt = clock().toISOString();

      runInTransaction(db, () => {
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
      });

      const state = readWorkspaceState();
      const targetBuild = buildTargetBuildSummary(
        profileId,
        title,
        guideUrl,
        guideNotes,
        updatedAt,
        parsedWithoutRaw
      );
      return { ok: true, state, targetBuild };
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
            .prepare("SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM milestone_bundles WHERE profile_id = ?")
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
      });
      return readWorkspaceState();
    },

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    }
  };
}
