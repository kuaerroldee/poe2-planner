import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { TradeListingOffer } from "../../core/trade/types";
import type { LiveAlert } from "../../shared/live-alerts-api";

export const LIVE_ALERT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS live_watch_pauses (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  upgrade_key TEXT NOT NULL,
  PRIMARY KEY (profile_id, upgrade_key)
);

CREATE TABLE IF NOT EXISTS live_alert_history (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  league TEXT NOT NULL,
  snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  upgrade_key TEXT NOT NULL,
  slot TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  seller_key TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  offer_json TEXT NOT NULL,
  stat_changes_json TEXT NOT NULL,
  unread INTEGER NOT NULL DEFAULT 1,
  dismissed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (profile_id, league, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_live_alert_seller
  ON live_alert_history(profile_id, league, seller_key, created_ms);
CREATE INDEX IF NOT EXISTS idx_live_alert_feed
  ON live_alert_history(profile_id, league, dismissed, created_ms);
`;

const SELLER_COOLDOWN_MS = 60_000;
const MAX_VISIBLE_ALERTS_PER_SLOT = 100;

export interface LiveAlertScope {
  profileId: string;
  league: string;
  snapshotId: string;
}

interface AlertRow {
  id: string;
  upgrade_key: string;
  slot: string;
  created_ms: number;
  unread: number;
  offer_json: string;
  stat_changes_json: string;
}

function rowToAlert(row: AlertRow): LiveAlert {
  return {
    id: row.id, upgradeKey: row.upgrade_key, slot: row.slot,
    createdAt: new Date(row.created_ms).toISOString(), unread: Boolean(row.unread),
    offer: JSON.parse(row.offer_json) as TradeListingOffer,
    statChanges: JSON.parse(row.stat_changes_json) as string[]
  };
}

export function createLiveAlertStore(db: DatabaseSync, clock: () => Date) {
  const scopeValues = (scope: LiveAlertScope) => [scope.profileId, scope.league] as const;
  return {
    pause(profileId: string, key: string) {
      db.prepare("INSERT OR IGNORE INTO live_watch_pauses (profile_id, upgrade_key) VALUES (?, ?)")
        .run(profileId, key);
    },
    resume(profileId: string, key: string) {
      db.prepare("DELETE FROM live_watch_pauses WHERE profile_id = ? AND upgrade_key = ?")
        .run(profileId, key);
    },
    pausedKeys(profileId: string) {
      const rows = db.prepare("SELECT upgrade_key FROM live_watch_pauses WHERE profile_id = ?")
        .all(profileId) as Array<{ upgrade_key: string }>;
      return rows.map((row) => row.upgrade_key);
    },
    record(scope: LiveAlertScope, key: string, slot: string, offer: TradeListingOffer, statChanges: string[]): LiveAlert | null {
      const id = randomUUID();
      const now = clock();
      const seller = offer.seller.trim().toLowerCase();
      const result = db.prepare(`
        INSERT INTO live_alert_history
          (id, profile_id, league, snapshot_id, upgrade_key, slot, listing_id, seller_key, created_ms, offer_json, stat_changes_json)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM live_alert_history
          WHERE profile_id = ? AND league = ? AND seller_key = ? AND created_ms > ?
        )
        ON CONFLICT(profile_id, league, listing_id) DO NOTHING
      `).run(id, ...scopeValues(scope), scope.snapshotId, key, slot, offer.id, seller, now.getTime(), JSON.stringify(offer), JSON.stringify(statChanges),
        scope.profileId, scope.league, seller, now.getTime() - SELLER_COOLDOWN_MS);
      return result.changes ? { id, upgradeKey: key, slot, createdAt: now.toISOString(), unread: true, offer, statChanges } : null;
    },
    read(scope: LiveAlertScope) {
      const rows = db.prepare(`
        SELECT id, upgrade_key, slot, created_ms, unread, offer_json, stat_changes_json FROM (
          SELECT *, rowid AS sequence, ROW_NUMBER() OVER (
            PARTITION BY upgrade_key
            ORDER BY json_extract(offer_json, '$.normalizedPriceEx'), created_ms DESC, rowid DESC
          ) AS price_rank
          FROM live_alert_history
          WHERE profile_id = ? AND league = ? AND dismissed = 0
        )
        WHERE price_rank <= ?
        ORDER BY created_ms DESC, sequence DESC
      `).all(...scopeValues(scope), MAX_VISIBLE_ALERTS_PER_SLOT) as unknown as AlertRow[];
      const count = db.prepare(`
        SELECT COUNT(*) AS total FROM live_alert_history
        WHERE profile_id = ? AND league = ? AND dismissed = 0 AND unread = 1
      `).get(...scopeValues(scope)) as { total: number };
      return { alerts: rows.map(rowToAlert), unreadCount: count.total };
    },
    find(scope: LiveAlertScope, id: string) {
      const row = db.prepare(`
        SELECT id, upgrade_key, slot, created_ms, unread, offer_json, stat_changes_json FROM live_alert_history
        WHERE profile_id = ? AND league = ? AND id = ? AND dismissed = 0
      `).get(...scopeValues(scope), id) as AlertRow | undefined;
      return row ? rowToAlert(row) : null;
    },
    markRead(scope: LiveAlertScope) {
      db.prepare(`UPDATE live_alert_history SET unread = 0
        WHERE profile_id = ? AND league = ? AND unread = 1`).run(...scopeValues(scope));
    },
    openKeys(profileId: string) {
      const rows = db.prepare("SELECT DISTINCT upgrade_key FROM live_alert_history WHERE profile_id = ? AND dismissed = 0")
        .all(profileId) as Array<{ upgrade_key: string }>;
      return rows.map((row) => row.upgrade_key);
    },
    dismissSlot(profileId: string, upgradeKey: string) {
      db.prepare(`UPDATE live_alert_history SET dismissed = 1, unread = 0
        WHERE profile_id = ? AND upgrade_key = ? AND dismissed = 0`)
        .run(profileId, upgradeKey);
    },
    dismiss(scope: LiveAlertScope, id: string) {
      db.prepare(`UPDATE live_alert_history SET dismissed = 1, unread = 0
        WHERE profile_id = ? AND league = ? AND id = ?`).run(...scopeValues(scope), id);
    }
  };
}
