import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { decodePob2Input, type ParsedPob2Build } from "../../core/pob";
import { DEFAULT_LEAGUE } from "../../shared/constants";
import type {
  CreateProfileInput,
  ImportSnapshotResult,
  PlannerApi,
  ProfileSummary,
  SnapshotHistoryEntry,
  SnapshotSummary,
  WorkspaceState
} from "../../shared/planner-api";
import { WORKSPACE_SCHEMA_SQL } from "./schema";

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

const DEFAULT_PROFILE_NAME = "Main Character";
const ACTIVE_PROFILE_KEY = "active_profile_id";

function buildSnapshotSummary(
  id: string,
  profileId: string,
  importedAt: string,
  parsed: Omit<ParsedPob2Build, "rawXml">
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

function toSnapshotSummary(row: SnapshotRow): SnapshotSummary {
  const parsed = JSON.parse(row.parsed_json) as Omit<ParsedPob2Build, "rawXml">;
  return buildSnapshotSummary(row.id, row.profile_id, row.imported_at, parsed);
}

export function openPlannerWorkspace(options: OpenPlannerWorkspaceOptions): PlannerWorkspace {
  const { userDataDir, clock = () => new Date() } = options;
  mkdirSync(userDataDir, { recursive: true });

  const dbPath = path.join(userDataDir, "poe2planner.sqlite");
  const db = new DatabaseSync(dbPath);
  let closed = false;
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(WORKSPACE_SCHEMA_SQL);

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
      activeSnapshot: latestRow ? toSnapshotSummary(latestRow) : null,
      snapshotHistory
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

      db.exec("BEGIN");
      try {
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
        db.exec("COMMIT");
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Preserve the original failure if SQLite already rolled back.
        }
        throw err;
      }

      const state = readWorkspaceState();
      const snapshot = buildSnapshotSummary(id, profileId, importedAt, parsedWithoutRaw);
      return { ok: true, state, snapshot };
    },

    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    }
  };
}
