import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import type {
  PlannerApi,
  SnapshotHistoryEntry,
  SnapshotSummary,
  WorkspaceState
} from "../shared/planner-api";
import {
  classifyAttributes,
  classifyResistances,
  classifySpirit,
  formatCompactNumber,
  formatSnapshotAge,
  type VitalDisplayEntry
} from "./format";
import { ModalDialog } from "./ModalDialog";

export interface AppProps {
  api: PlannerApi;
  now?: () => Date;
}

function StatPairs({ entries }: { entries: VitalDisplayEntry[] }) {
  return (
    <div className="stat-inline num">
      {entries.map((entry) => (
        <span
          key={entry.label}
          className={entry.tone === "normal" ? "stat-pair" : `stat-pair ${entry.tone}`}
        >
          <span>{entry.label}</span> <strong>{entry.valueText}</strong>
        </span>
      ))}
    </div>
  );
}

function VitalsStrip({ snapshot, now }: { snapshot: SnapshotSummary | null; now: Date }) {
  const vitals = snapshot?.vitals ?? null;
  const ageText = formatSnapshotAge(snapshot?.importedAt ?? null, now);

  return (
    <section className="vitals-strip" aria-label="Character vitals">
      <div className="vitals-row">
        <div className="vital">
          <span className="vital-label">DPS</span>
          <div className="vital-val num">
            {vitals ? formatCompactNumber(vitals.dps) : "—"}
          </div>
        </div>
        <div className="vital">
          <span className="vital-label">Effective HP</span>
          <div className="vital-val num">
            {vitals ? formatCompactNumber(vitals.ehp) : "—"}
          </div>
        </div>
        <div className="vital">
          <span className="vital-label">Resistances</span>
          {vitals ? (
            <StatPairs entries={classifyResistances(vitals.resistances)} />
          ) : (
            <div className="vital-val vital-sub">—</div>
          )}
        </div>
        <div className="vital">
          <span className="vital-label">Attributes</span>
          {vitals ? (
            <StatPairs entries={classifyAttributes(vitals.attributes)} />
          ) : (
            <div className="vital-val vital-sub">—</div>
          )}
        </div>
        <div className="vital">
          <span className="vital-label">Spirit</span>
          {vitals ? (
            <StatPairs entries={classifySpirit(vitals.spirit)} />
          ) : (
            <div className="vital-val vital-sub">—</div>
          )}
        </div>
      </div>
      <div className="vitals-right">
        <span className="snapshot-meta">{ageText}</span>
      </div>
    </section>
  );
}

function SnapshotOverview({
  snapshot,
  history,
  now
}: {
  snapshot: SnapshotSummary;
  history: SnapshotHistoryEntry[];
  now: Date;
}) {
  const titleParts = [
    `Lv ${snapshot.build.level}`,
    snapshot.build.className || "Unknown"
  ].join(" ");
  const ascendLabel = snapshot.build.ascendClassName
    ? `${titleParts} · ${snapshot.build.ascendClassName}`
    : titleParts;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{ascendLabel}</h1>
          <div className="page-sub">
            {snapshot.passiveTree.title || "Active Spec"} · {formatSnapshotAge(snapshot.importedAt, now)}
          </div>
        </div>
        <span className="page-sub num">
          {formatCompactNumber(snapshot.vitals.life)} Life · {formatCompactNumber(snapshot.vitals.energyShield)} ES
        </span>
      </div>

      <div className="summary-grid">
        <div className="metric-card">
          <span className="metric-label">Equipped items</span>
          <span className="metric-value num">{snapshot.equippedItemCount}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Skill groups</span>
          <span className="metric-value num">{snapshot.skillGroupCount}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Socketed jewels</span>
          <span className="metric-value num">{snapshot.jewelCount}</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Passive nodes</span>
          <span className="metric-value num">{snapshot.passiveNodeCount}</span>
        </div>
      </div>

      <div className="detail-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>Equipped items</h2>
            <span className="panel-count num">{snapshot.equippedItemCount}</span>
          </div>
          <div className="panel-body">
            {snapshot.items.length === 0 ? (
              <p className="muted-note">No equipped items in active item set.</p>
            ) : (
              <ul className="row-list">
                {snapshot.items.map((item) => (
                  <li key={`${item.slot}-${item.id}`}>
                    <span className="row-main">{item.name || item.baseType}</span>
                    <span className="row-meta">{item.slot}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Skills &amp; gems</h2>
            <span className="panel-count num">{snapshot.skillGroupCount}</span>
          </div>
          <div className="panel-body">
            {snapshot.skills.length === 0 ? (
              <p className="muted-note">No skill groups in active skill set.</p>
            ) : (
              <ul className="row-list">
                {snapshot.skills.map((group, index) => {
                  const gemNames = group.gems.map((g) => g.nameSpec).filter(Boolean).join(", ");
                  return (
                    <li key={`${group.slot}-${group.label}-${index}`}>
                      <span className="row-main">{gemNames || group.label || "Empty group"}</span>
                      <span className="row-meta">{group.slot || "Unassigned"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Socketed jewels</h2>
            <span className="panel-count num">{snapshot.jewelCount}</span>
          </div>
          <div className="panel-body">
            {snapshot.jewels.length === 0 ? (
              <p className="muted-note">No socketed jewels in active passive tree.</p>
            ) : (
              <ul className="row-list">
                {snapshot.jewels.map((jewel) => (
                  <li key={`${jewel.nodeId}-${jewel.itemId}`}>
                    <span className="row-main">{jewel.name || jewel.baseType}</span>
                    <span className="row-meta num">Node {jewel.nodeId}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Snapshot history</h2>
            <span className="panel-count num">{history.length}</span>
          </div>
          <div className="panel-body">
            <ul className="row-list">
              {history.map((entry) => (
                <li key={entry.id}>
                  <span className="row-main num">
                    Lv {entry.level} {entry.className} · {formatCompactNumber(entry.dps)} DPS
                  </span>
                  <span className="row-meta">{formatSnapshotAge(entry.importedAt, now)}</span>
                </li>
              ))}
            </ul>
            {snapshot.notes ? <p className="muted-note">{snapshot.notes}</p> : null}
          </div>
        </section>
      </div>
    </>
  );
}

export function App({ api, now = () => new Date() }: AppProps) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncInput, setSyncInput] = useState("");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileLeague, setProfileLeague] = useState("Dawn of the Hunt");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const syncTitleId = useId();
  const syncInputId = useId();
  const profileTitleId = useId();
  const profileNameId = useId();
  const profileLeagueId = useId();

  useEffect(() => {
    let active = true;
    api
      .getWorkspaceState()
      .then((nextState) => {
        if (active) setState(nextState);
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Failed to load workspace.");
        }
      });
    return () => {
      active = false;
    };
  }, [api]);

  const openSyncModal = useCallback(() => {
    setSyncError(null);
    setSyncOpen(true);
  }, []);

  const closeSyncModal = useCallback(() => {
    setSyncOpen(false);
    setSyncError(null);
  }, []);

  const openProfileModal = useCallback(() => {
    setProfileError(null);
    setProfileOpen(true);
  }, []);

  const closeProfileModal = useCallback(() => {
    setProfileOpen(false);
    setProfileError(null);
  }, []);

  const handleSelectProfile = async (profileId: string) => {
    setLoadError(null);
    try {
      const nextState = await api.selectProfile(profileId);
      setState(nextState);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Failed to switch profile.");
    }
  };

  const handleCreateProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileBusy(true);
    setProfileError(null);
    try {
      const nextState = await api.createProfile({
        name: profileName,
        league: profileLeague
      });
      setState(nextState);
      setProfileName("");
      setProfileLeague("Dawn of the Hunt");
      setProfileOpen(false);
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Failed to create profile.");
    } finally {
      setProfileBusy(false);
    }
  };

  const handleImportSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!state) return;
    setSyncBusy(true);
    setSyncError(null);
    try {
      const result = await api.importSnapshot(state.activeProfileId, syncInput);
      if (!result.ok) {
        setSyncError(result.error.message);
        return;
      }
      setState(result.state);
      setSyncInput("");
      setSyncOpen(false);
    } catch (err: unknown) {
      setSyncError(err instanceof Error ? err.message : "Failed to import PoB2 Snapshot.");
    } finally {
      setSyncBusy(false);
    }
  };

  const currentTime = now();
  const snapshot = state?.activeSnapshot ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg
                className="ico"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 1.5l5.5 3.2v6.6L8 14.5l-5.5-3.2V4.7L8 1.5z" />
                <path d="M8 1.5v13M2.5 4.7l11 6.6M13.5 4.7l-11 6.6" opacity="0.45" />
              </svg>
            </span>
            <span>POE2Planner</span>
          </div>
          <span className="v-sep" aria-hidden="true" />
          <select
            className="profile-select"
            aria-label="Active character profile and league"
            value={state?.activeProfileId ?? ""}
            onChange={(event) => {
              void handleSelectProfile(event.target.value);
            }}
          >
            {state?.profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name} · {profile.league}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost" onClick={openProfileModal}>
            New Profile
          </button>
        </div>
        <div className="topbar-right">
          <button type="button" className="btn btn-primary" onClick={openSyncModal}>
            Sync PoB2
          </button>
        </div>
      </header>

      <VitalsStrip snapshot={snapshot} now={currentTime} />

      <main className="workspace-scroll">
        <div className="workspace-inner">
          {loadError ? (
            <div className="error-banner" role="alert">
              {loadError}
            </div>
          ) : snapshot ? (
            <SnapshotOverview
              snapshot={snapshot}
              history={state?.snapshotHistory ?? []}
              now={currentTime}
            />
          ) : (
            <section className="empty-state">
              <h1>Import your PoB2 Snapshot</h1>
              <p>
                In desktop Path of Building 2, import your character via GGG OAuth, then paste the
                share code or raw XML to track vitals and Snapshot history locally.
              </p>
              <button type="button" className="btn btn-primary" onClick={openSyncModal}>
                Sync PoB2
              </button>
            </section>
          )}
        </div>
      </main>

      <ModalDialog
        open={syncOpen}
        titleId={syncTitleId}
        title="Sync PoB2 Snapshot"
        onClose={closeSyncModal}
        footer={
          <>
            <span className="field-hint">Stored locally in OS AppData SQLite</span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeSyncModal}>
                Cancel
              </button>
              <button
                type="submit"
                form="sync-snapshot-form"
                className="btn btn-primary"
                disabled={syncBusy}
              >
                {syncBusy ? "Importing…" : "Import Snapshot"}
              </button>
            </div>
          </>
        }
      >
        <form id="sync-snapshot-form" onSubmit={handleImportSubmit}>
          <div className="field">
            <label htmlFor={syncInputId}>PoB2 share code or XML</label>
            <textarea
              id={syncInputId}
              className="input mono"
              rows={5}
              value={syncInput}
              onChange={(event) => setSyncInput(event.target.value)}
              placeholder="Paste URL-safe Base64 share code or <PathOfBuilding2> XML"
              autoFocus
            />
            <span className="field-hint">
              Character import uses PoB2&apos;s official GGG OAuth — no account cookies required.
            </span>
          </div>
          {syncError ? (
            <div className="error-banner" role="alert">
              {syncError}
            </div>
          ) : null}
        </form>
      </ModalDialog>

      <ModalDialog
        open={profileOpen}
        titleId={profileTitleId}
        title="Create Profile"
        onClose={closeProfileModal}
        footer={
          <>
            <span className="field-hint">Each profile keeps its own Snapshot history</span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeProfileModal}>
                Cancel
              </button>
              <button
                type="submit"
                form="create-profile-form"
                className="btn btn-primary"
                disabled={profileBusy}
              >
                {profileBusy ? "Creating…" : "Create Profile"}
              </button>
            </div>
          </>
        }
      >
        <form id="create-profile-form" onSubmit={handleCreateProfileSubmit}>
          <div className="field">
            <label htmlFor={profileNameId}>Profile name</label>
            <input
              id={profileNameId}
              type="text"
              className="input"
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
              placeholder="e.g. KaelStorm"
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor={profileLeagueId}>League</label>
            <input
              id={profileLeagueId}
              type="text"
              className="input"
              value={profileLeague}
              onChange={(event) => setProfileLeague(event.target.value)}
              placeholder="e.g. Dawn of the Hunt"
            />
          </div>
          {profileError ? (
            <div className="error-banner" role="alert">
              {profileError}
            </div>
          ) : null}
        </form>
      </ModalDialog>
    </div>
  );
}
