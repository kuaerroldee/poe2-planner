import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { MilestoneBundleDefinition } from "../core/pob";
import { DEFAULT_LEAGUE } from "../shared/constants";
import type {
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput,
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
import { MilestoneBundleModal } from "./MilestoneBundleModal";
import { ModalDialog } from "./ModalDialog";
import { SyncModal, type SyncModalTab } from "./SyncModal";
import { isSafeHttpUrl } from "./ui-helpers";
import { UpgradeQueueView } from "./UpgradeQueueView";

export interface AppProps {
  api: PlannerApi;
  now?: () => Date;
}

const AGE_REFRESH_INTERVAL_MS = 30_000;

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

function SectionPanel({
  title,
  count,
  children
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {count !== undefined ? <span className="panel-count num">{count}</span> : null}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function VitalsStrip({
  snapshot,
  now,
  loading
}: {
  snapshot: SnapshotSummary | null;
  now: Date;
  loading: boolean;
}) {
  const vitals = snapshot?.vitals ?? null;
  const ageText = loading ? "Loading…" : formatSnapshotAge(snapshot?.importedAt ?? null, now);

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

function formatCharacterLabel(level: number, className: string, ascendClassName: string): string {
  const base = [`Lv ${level}`, className.trim()].filter(Boolean).join(" ");
  return ascendClassName.trim() ? `${base} · ${ascendClassName.trim()}` : base;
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
  const ascendLabel = formatCharacterLabel(
    snapshot.build.level,
    snapshot.build.className || "Unknown",
    snapshot.build.ascendClassName
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{ascendLabel}</h1>
          <div className="page-sub">{snapshot.passiveTree.title || "Active Spec"}</div>
        </div>
        <span className="page-sub num">
          {formatCompactNumber(snapshot.vitals.life)} Life ·{" "}
          {formatCompactNumber(snapshot.vitals.energyShield)} ES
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
        <SectionPanel title="Equipped items" count={snapshot.equippedItemCount}>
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
        </SectionPanel>

        <SectionPanel title="Skills & gems" count={snapshot.skillGroupCount}>
          {snapshot.skills.length === 0 ? (
            <p className="muted-note">No skill groups in active skill set.</p>
          ) : (
            <ul className="row-list">
              {snapshot.skills.map((group, index) => {
                const visibleGems = group.gems.filter((gem) => gem.nameSpec);
                return (
                  <li key={`${group.slot}-${group.label}-${index}`}>
                    <span className="row-main">
                      {visibleGems.length === 0
                        ? group.label || "Empty group"
                        : visibleGems.map((gem, gemIndex) => (
                            <span
                              key={`${gem.skillId || gem.nameSpec}-${gemIndex}`}
                              className={gem.enabled ? undefined : "gem-disabled"}
                            >
                              {gemIndex > 0 ? ", " : ""}
                              {gem.enabled ? gem.nameSpec : `${gem.nameSpec} (disabled)`}
                            </span>
                          ))}
                    </span>
                    <span className="row-meta">
                      {group.slot || "Unassigned"} · {group.socketCount} sockets
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionPanel>

        <SectionPanel title="Socketed jewels" count={snapshot.jewelCount}>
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
        </SectionPanel>

        <SectionPanel title="Snapshot history" count={history.length}>
          <ul className="row-list">
            {history.map((entry) => (
              <li key={entry.id}>
                <span className="row-main num">
                  {formatCharacterLabel(entry.level, entry.className, "")} ·{" "}
                  {formatCompactNumber(entry.dps)} DPS
                </span>
                <span className="row-meta">{formatSnapshotAge(entry.importedAt, now)}</span>
              </li>
            ))}
          </ul>
        </SectionPanel>
      </div>

      {snapshot.notes ? (
        <SectionPanel title="Build notes">
          <p className="muted-note">{snapshot.notes}</p>
        </SectionPanel>
      ) : null}
    </>
  );
}

export function App({ api, now = () => new Date() }: AppProps) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const selectSeqRef = useRef(0);

  const [syncOpen, setSyncOpen] = useState(false);
  const [syncTab, setSyncTab] = useState<SyncModalTab>("snapshot");

  const [notesOpen, setNotesOpen] = useState(false);
  const [showSnapshotDetails, setShowSnapshotDetails] = useState(false);

  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<MilestoneBundleDefinition | null>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileLeague, setProfileLeague] = useState(DEFAULT_LEAGUE);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const notesTitleId = useId();
  const profileTitleId = useId();
  const profileNameId = useId();
  const profileLeagueId = useId();
  const profileFormId = useId();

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

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((prev) => prev + 1);
    }, AGE_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
    };
  }, []);

  const openSyncModal = useCallback((initialTab: SyncModalTab = "snapshot") => {
    setSyncTab(initialTab);
    setSyncOpen(true);
  }, []);

  const closeSyncModal = useCallback(() => {
    setSyncOpen(false);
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
    const seq = ++selectSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.selectProfile(profileId);
      if (seq === selectSeqRef.current) {
        setState(nextState);
        setShowSnapshotDetails(false);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to switch profile.");
      }
    }
  };

  const handleCreateProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const seq = ++selectSeqRef.current;
    setProfileBusy(true);
    setProfileError(null);
    try {
      const nextState = await api.createProfile({
        name: profileName,
        league: profileLeague
      });
      if (seq === selectSeqRef.current) {
        setState(nextState);
        setProfileName("");
        setProfileLeague(DEFAULT_LEAGUE);
        setProfileOpen(false);
        setShowSnapshotDetails(false);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setProfileError(err instanceof Error ? err.message : "Failed to create profile.");
      }
    } finally {
      setProfileBusy(false);
    }
  };

  const handleImportSnapshot = async (
    rawInput: string
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const result = await api.importSnapshot(state.activeProfileId, rawInput);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      setState(result.state);
    }
    return { ok: true };
  };

  const handleSaveTargetBuild = async (
    input: SaveTargetBuildInput
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const result = await api.saveTargetBuild(state.activeProfileId, input);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      setState(result.state);
    }
    return { ok: true };
  };

  const handleSaveBundle = async (input: SaveMilestoneBundleInput): Promise<void> => {
    if (!state) {
      throw new Error("Workspace is still loading.");
    }
    const seq = selectSeqRef.current;
    const nextState = await api.saveMilestoneBundle(state.activeProfileId, input);
    if (seq === selectSeqRef.current) {
      setState(nextState);
    }
  };

  const handleDeleteBundle = async (bundleId: string): Promise<void> => {
    if (!state) return;
    const seq = selectSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.deleteMilestoneBundle(state.activeProfileId, bundleId);
      if (seq === selectSeqRef.current) {
        setState(nextState);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to remove Milestone Bundle.");
      }
    }
  };

  // Reading tick ensures periodic re-renders refresh relative Snapshot age labels.
  void tick;
  const currentTime = now();
  const loading = state === null && !loadError;
  const snapshot = state?.activeSnapshot ?? null;
  const targetBuild = state?.activeTargetBuild ?? null;
  const upgradePlan = state?.upgradePlan ?? null;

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
            disabled={loading || !state}
            value={state?.activeProfileId ?? ""}
            onChange={(event) => {
              void handleSelectProfile(event.target.value);
            }}
          >
            {loading ? <option value="">Loading profiles…</option> : null}
            {state?.profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name} · {profile.league}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={loading || !state}
            onClick={openProfileModal}
          >
            New Profile
          </button>
        </div>
        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !state}
            onClick={() => openSyncModal("snapshot")}
          >
            Sync PoB2
          </button>
        </div>
      </header>

      <VitalsStrip snapshot={snapshot} now={currentTime} loading={loading} />

      <main className="workspace-scroll">
        <div className="workspace-inner">
          {actionError ? (
            <div className="error-banner error-banner-row" role="alert">
              <span>{actionError}</span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setActionError(null)}
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {loadError ? (
            <div className="error-banner" role="alert">
              {loadError}
            </div>
          ) : loading ? (
            <section className="empty-state">
              <h1>Loading workspace…</h1>
            </section>
          ) : snapshot && targetBuild && upgradePlan ? (
            <>
              <UpgradeQueueView
                targetBuild={targetBuild}
                upgradePlan={upgradePlan}
                onOpenGuideNotes={() => setNotesOpen(true)}
                onEditTarget={() => openSyncModal("target")}
                onCreateBundle={() => {
                  setEditingBundle(null);
                  setBundleModalOpen(true);
                }}
                onEditBundle={(bundleId) => {
                  const bundle = state?.milestoneBundles.find((b) => b.id === bundleId) ?? null;
                  if (bundle) {
                    setEditingBundle(bundle);
                    setBundleModalOpen(true);
                  }
                }}
                onDeleteBundle={(bundleId) => {
                  void handleDeleteBundle(bundleId);
                }}
                onToggleSnapshotDetails={() => setShowSnapshotDetails((prev) => !prev)}
                showingSnapshotDetails={showSnapshotDetails}
              />
              {showSnapshotDetails ? (
                <div className="snapshot-details-divider">
                  <SnapshotOverview
                    snapshot={snapshot}
                    history={state?.snapshotHistory ?? []}
                    now={currentTime}
                  />
                </div>
              ) : null}
            </>
          ) : snapshot ? (
            <>
              <section className="target-callout" aria-label="Target Build setup">
                <div>
                  <strong>No Target Build loaded</strong>
                  <p className="target-callout-sub">
                    Add a Target Build PoB2 export plus guide URL and notes to generate your
                    milestone-gated Upgrade Queue.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => openSyncModal("target")}
                >
                  Load Target Build
                </button>
              </section>
              <SnapshotOverview
                snapshot={snapshot}
                history={state?.snapshotHistory ?? []}
                now={currentTime}
              />
            </>
          ) : (
            <>
              {targetBuild ? (
                <section className="target-callout" aria-label="Saved Target Build">
                  <div>
                    <strong>Target saved: {targetBuild.title}</strong>
                    <p className="target-callout-sub">
                      {formatCharacterLabel(
                        targetBuild.build.level,
                        targetBuild.build.className || "Unknown",
                        targetBuild.build.ascendClassName
                      )}{" "}
                      · {targetBuild.equippedItemCount} items · {targetBuild.skillGroupCount} skill
                      groups · {targetBuild.passiveNodeCount} nodes
                    </p>
                  </div>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setNotesOpen(true)}
                    >
                      Guide notes
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => openSyncModal("target")}
                    >
                      Edit Target
                    </button>
                  </div>
                </section>
              ) : null}
              <section className="empty-state">
                <h1>Import your PoB2 Snapshot</h1>
                <p>
                  In desktop Path of Building 2, import your character via GGG OAuth, then paste the
                  share code or raw XML to track vitals and Snapshot history locally.
                </p>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => openSyncModal("snapshot")}
                  >
                    Sync PoB2
                  </button>
                  {!targetBuild ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => openSyncModal("target")}
                    >
                      Load Target Build
                    </button>
                  ) : null}
                </div>
              </section>
            </>
          )}
        </div>
      </main>

      <SyncModal
        open={syncOpen}
        initialTab={syncTab}
        activeTargetBuild={targetBuild}
        disabled={!state}
        onClose={closeSyncModal}
        onImportSnapshot={handleImportSnapshot}
        onSaveTargetBuild={handleSaveTargetBuild}
      />

      <MilestoneBundleModal
        open={bundleModalOpen}
        editingBundle={editingBundle}
        availableUpgrades={upgradePlan?.queue ?? []}
        onClose={() => {
          setBundleModalOpen(false);
          setEditingBundle(null);
        }}
        onSave={handleSaveBundle}
      />

      <ModalDialog
        open={notesOpen}
        titleId={notesTitleId}
        title="Guide Notes"
        onClose={() => setNotesOpen(false)}
        footer={
          <>
            <span className="field-hint">Target: {targetBuild?.title ?? "—"}</span>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setNotesOpen(false);
                  openSyncModal("target");
                }}
              >
                Edit Target
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setNotesOpen(false)}>
                Close
              </button>
            </div>
          </>
        }
      >
        {targetBuild ? (
          <div className="field">
            <span className="notes-label">Target PoB2 summary</span>
            <p className="muted-note notes-body num">
              {formatCharacterLabel(
                targetBuild.build.level,
                targetBuild.build.className || "Unknown",
                targetBuild.build.ascendClassName
              )}{" "}
              · {formatCompactNumber(targetBuild.vitals.dps)} DPS ·{" "}
              {formatCompactNumber(targetBuild.vitals.ehp)} EHP · {targetBuild.equippedItemCount}{" "}
              items · {targetBuild.skillGroupCount} skill groups · {targetBuild.jewelCount} jewels ·{" "}
              {targetBuild.passiveNodeCount} nodes
            </p>
          </div>
        ) : null}
        {targetBuild?.guideUrl ? (
          <div className="field">
            <span className="notes-label">Guide URL</span>
            {isSafeHttpUrl(targetBuild.guideUrl) ? (
              <a
                href={targetBuild.guideUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="guide-link mono"
              >
                {targetBuild.guideUrl}
              </a>
            ) : (
              <span className="mono">{targetBuild.guideUrl}</span>
            )}
          </div>
        ) : null}
        <div className="field">
          <span className="notes-label">Progression &amp; Milestone Bundle notes</span>
          <p className="muted-note notes-body">
            {targetBuild?.guideNotes || "No progression notes saved for this Target Build."}
          </p>
        </div>
        {targetBuild?.notes ? (
          <div className="field">
            <span className="notes-label">PoB2 embedded notes</span>
            <p className="muted-note notes-body">{targetBuild.notes}</p>
          </div>
        ) : null}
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
                form={profileFormId}
                className="btn btn-primary"
                disabled={profileBusy}
              >
                {profileBusy ? "Creating…" : "Create Profile"}
              </button>
            </div>
          </>
        }
      >
        <form id={profileFormId} onSubmit={handleCreateProfileSubmit}>
          <div className="field">
            <label htmlFor={profileNameId}>Profile name</label>
            <input
              id={profileNameId}
              type="text"
              className="input"
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
              placeholder="e.g. KaelStorm"
              data-initial-focus=""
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
              placeholder={`e.g. ${DEFAULT_LEAGUE}`}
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
