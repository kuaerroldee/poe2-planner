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
