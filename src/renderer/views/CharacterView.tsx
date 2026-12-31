import type { HardDeficit } from "../../core/pob";
import type { SnapshotHistoryEntry, SnapshotSummary } from "../../shared/planner-api";
import { formatCompactNumber, formatSnapshotAge } from "../format";
import { Icon } from "../icons";

export interface CharacterViewProps {
  snapshot: SnapshotSummary | null;
  history: SnapshotHistoryEntry[];
  hardDeficits: HardDeficit[];
  league: string;
  now: Date;
  unverified?: boolean;
  onSyncPob2: () => void;
  onBackToPlan: () => void;
}

export function CharacterView({
  snapshot,
  history,
  hardDeficits,
  league,
  now,
  unverified = false,
  onSyncPob2,
  onBackToPlan
}: CharacterViewProps) {
  if (!snapshot) {
    return (
      <div className="detail">
        <section className="empty-state">
          <h2>Import your character</h2>
          <p>
            In desktop Path of Building 2, import your character via GGG OAuth, then paste the share
            code or raw XML to inspect requirements, gear, skills, and Snapshot history locally.
          </p>
          <button type="button" className="action" onClick={onSyncPob2}>
            <Icon name="sync" /> Sync PoB2
          </button>
        </section>
      </div>
    );
  }

  const { vitals, build } = snapshot;
  const deficitMap = new Map(hardDeficits.map((d) => [d.id, d]));

  const reqRow = (label: string, value: number, req: number | undefined, unit = "", deficitId?: string) => {
    const deficit = deficitId ? deficitMap.get(deficitId) : undefined;
    const isShort = deficit !== undefined || (req !== undefined && value < req);
    const display = req !== undefined ? `${value}${unit} / ${req}${unit}` : `${value}${unit}`;
    return (
      <div key={label}>
        <dt>{label}</dt>
        <dd className={isShort ? "deficit-text" : undefined}>{display}</dd>
      </div>
    );
  };

  return (
    <div className="detail">
      <p>
        Level {build.level} {build.ascendClassName || build.className || "Character"} · {league}
      </p>

      <h2>
        Requirements{" "}
        {unverified ? <span className="muted">(Unverified local projection)</span> : null}
      </h2>
      <dl className="fields">
        {reqRow("Fire resistance", vitals.resistances.fire, 75, "%", "resist-fire")}
        {reqRow("Cold resistance", vitals.resistances.cold, 75, "%", "resist-cold")}
        {reqRow("Lightning resistance", vitals.resistances.lightning, 75, "%", "resist-lightning")}
        {reqRow("Chaos resistance", vitals.resistances.chaos, deficitMap.get("resist-chaos")?.required, "%", "resist-chaos")}
        {reqRow("Strength", vitals.attributes.str, deficitMap.get("attr-str")?.required ?? (vitals.attributes.strReq || undefined), "", "attr-str")}
        {reqRow("Dexterity", vitals.attributes.dex, deficitMap.get("attr-dex")?.required ?? (vitals.attributes.dexReq || undefined), "", "attr-dex")}
        {reqRow("Intelligence", vitals.attributes.int, deficitMap.get("attr-int")?.required ?? (vitals.attributes.intReq || undefined), "", "attr-int")}
        {reqRow("Spirit", vitals.spirit.total, deficitMap.get("spirit")?.required, "", "spirit")}
        <div>
          <dt>Unreserved Spirit</dt>
          <dd className={vitals.spirit.unreserved < 0 ? "deficit-text" : undefined}>
            {vitals.spirit.unreserved}
          </dd>
        </div>
      </dl>

      <h2>Performance</h2>
      <dl className="fields">
        <div>
          <dt>Damage per second</dt>
          <dd>{Math.round(vitals.dps).toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>Effective HP</dt>
          <dd>{Math.round(vitals.ehp).toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>Life</dt>
          <dd>{formatCompactNumber(vitals.life)}</dd>
        </div>
        <div>
          <dt>Energy Shield</dt>
          <dd>{formatCompactNumber(vitals.energyShield)}</dd>
        </div>
      </dl>

      <h2>Equipped items ({snapshot.equippedItemCount})</h2>
      <dl className="fields">
        {snapshot.items.map((item) => (
          <div key={`${item.slot}-${item.id}`}>
            <dt>{item.name || item.baseType}</dt>
            <dd className="muted">{item.slot}</dd>
          </div>
        ))}
      </dl>

      <h2>Skills &amp; gems ({snapshot.skillGroupCount})</h2>
      <dl className="fields">
        {snapshot.skills.map((group, idx) => (
          <div key={`${group.slot}-${group.label}-${idx}`}>
            <dt>
              {group.gems
                .filter((g) => g.nameSpec)
                .map((gem, gemIdx) => (
                  <span key={`${gem.skillId || gem.nameSpec}-${gemIdx}`} className={gem.enabled ? undefined : "gem-disabled"}>
                    {gemIdx > 0 ? ", " : ""}
                    {gem.enabled ? gem.nameSpec : `${gem.nameSpec} (disabled)`}
                  </span>
                ))}
            </dt>
            <dd className="muted">
              {group.slot || "Unassigned"} · {group.socketCount} sockets
            </dd>
          </div>
        ))}
      </dl>

      {snapshot.jewels.length > 0 ? (
        <>
          <h2>Socketed jewels ({snapshot.jewelCount})</h2>
          <dl className="fields">
            {snapshot.jewels.map((jewel) => (
              <div key={`${jewel.nodeId}-${jewel.itemId}`}>
                <dt>{jewel.name || jewel.baseType}</dt>
                <dd className="muted">Node {jewel.nodeId}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}

      <h2>Snapshot history ({history.length})</h2>
      <dl className="fields">
        {history.map((entry) => (
          <div key={entry.id}>
            <dt>
              Lv {entry.level} {entry.className} · {formatCompactNumber(entry.dps)} DPS
            </dt>
            <dd className="muted">{formatSnapshotAge(entry.importedAt, now)}</dd>
          </div>
        ))}
      </dl>

      {snapshot.notes ? (
        <>
          <h2>Build notes</h2>
          <p>{snapshot.notes}</p>
        </>
      ) : null}

      <p className="callout">
        <button type="button" className="text" onClick={onBackToPlan}>
          Back to upgrade plan <Icon name="arrow" />
        </button>
      </p>
    </div>
  );
}
