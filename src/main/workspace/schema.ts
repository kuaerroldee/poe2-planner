import type { DatabaseSync } from "node:sqlite";

export const WORKSPACE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  league TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  raw_xml TEXT NOT NULL,
  level INTEGER NOT NULL,
  class_name TEXT NOT NULL,
  ascend_class_name TEXT NOT NULL,
  dps REAL NOT NULL,
  ehp REAL NOT NULL,
  parsed_json TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_snapshots_profile_imported
  ON snapshots(profile_id, imported_at DESC);

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const TARGET_AND_MILESTONE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS target_builds (
  profile_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  guide_url TEXT NOT NULL,
  guide_notes TEXT NOT NULL,
  raw_xml TEXT NOT NULL,
  parsed_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS milestone_bundles (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  notes TEXT NOT NULL,
  prerequisites_json TEXT NOT NULL,
  member_keys_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_milestone_bundles_profile_order
  ON milestone_bundles(profile_id, sort_order ASC, created_at ASC);
`;

interface Migration {
  version: number;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  { version: 1, sql: WORKSPACE_SCHEMA_SQL },
  { version: 2, sql: TARGET_AND_MILESTONE_SCHEMA_SQL }
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Preserve the original failure if SQLite already rolled back.
    }
    throw err;
  }
}

export function runWorkspaceMigrations(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  const currentVersion = Number(row?.user_version ?? 0);

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported database schema version ${currentVersion} (app supports up to v${CURRENT_SCHEMA_VERSION}).`
    );
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) continue;
    runInTransaction(db, () => {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version};`);
    });
  }
}
