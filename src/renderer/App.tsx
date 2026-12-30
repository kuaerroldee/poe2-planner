import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { MilestoneBundleDefinition, UpgradeQueueItem } from "../core/pob";
import type { SlotFilterConfig } from "../core/trade";
import { DEFAULT_LEAGUE } from "../shared/constants";
import type {
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput,
  WorkspaceState
} from "../shared/planner-api";
import { formatSnapshotAge } from "./format";
import { BrandMark, Icon } from "./icons";
import { MilestoneBundleModal } from "./MilestoneBundleModal";
import { ModalDialog } from "./ModalDialog";
import { SyncModal, type SyncModalTab } from "./SyncModal";
import { CharacterView } from "./views/CharacterView";
import { GuideView } from "./views/GuideView";
import { ListingDrawer } from "./views/ListingDrawer";
import { TradeEditorView } from "./views/TradeEditorView";
import { UpgradePlanView } from "./views/UpgradePlanView";

export interface AppProps {
  api: PlannerApi;
  now?: () => Date;
}

type ActiveView = "plan" | "trade" | "character" | "guide";

const AGE_REFRESH_INTERVAL_MS = 30_000;

export function App({ api, now = () => new Date() }: AppProps) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<ActiveView>("plan");
  const [tradeKey, setTradeKey] = useState<string>("");

  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [searchingKey, setSearchingKey] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const selectSeqRef = useRef(0);
  const filterSeqRef = useRef(0);
  const confirmedFilterSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const confirmedFiltersRef = useRef<Record<string, SlotFilterConfig>>({});
  const latestFiltersRef = useRef<Record<string, SlotFilterConfig>>({});
  const deletedFilterKeysRef = useRef<Set<string>>(new Set());

  const applyNonFilterState = useCallback(
    (nextState: WorkspaceState, startedFilterSeq: number) => {
      if (startedFilterSeq === filterSeqRef.current) {
        confirmedFilterSeqRef.current = Math.max(confirmedFilterSeqRef.current, startedFilterSeq);
        confirmedFiltersRef.current = nextState.slotFilters;
        latestFiltersRef.current = nextState.slotFilters;
        deletedFilterKeysRef.current.clear();
        setState(nextState);
        return;
      }
      setState((prev) => {
        if (!prev) return nextState;
        const mergedFilters: Record<string, SlotFilterConfig> = {};
        for (const [key, value] of Object.entries(nextState.slotFilters)) {
          if (key in latestFiltersRef.current) {
            mergedFilters[key] = latestFiltersRef.current[key]!;
          } else if (
            !deletedFilterKeysRef.current.has(key) &&
            !(key in confirmedFiltersRef.current)
          ) {
            mergedFilters[key] = value;
          }
        }
        for (const [key, value] of Object.entries(latestFiltersRef.current)) {
          if (!deletedFilterKeysRef.current.has(key)) {
            mergedFilters[key] = value;
          }
        }
        return {
          ...nextState,
          slotFilters: mergedFilters
        };
      });
    },
    []
  );

  const [syncOpen, setSyncOpen] = useState(false);
  const [syncTab, setSyncTab] = useState<SyncModalTab>("snapshot");

  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<MilestoneBundleDefinition | null>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileLeague, setProfileLeague] = useState(DEFAULT_LEAGUE);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const profileTitleId = useId();
  const profileNameId = useId();
  const profileLeagueId = useId();
  const profileFormId = useId();

  useEffect(() => {
    let active = true;
    api
      .getWorkspaceState()
      .then((nextState) => {
        if (!active) return;
        confirmedFilterSeqRef.current = filterSeqRef.current;
        confirmedFiltersRef.current = nextState.slotFilters;
        latestFiltersRef.current = nextState.slotFilters;
        deletedFilterKeysRef.current.clear();
        setState(nextState);
        // Opportunistically refresh TTL-cached Trade2 catalog and poe.ninja economy rates.
        const initialSeq = selectSeqRef.current;
        const initialFilterSeq = filterSeqRef.current;
        void api
          .refreshMarketData(nextState.activeProfileId, false)
          .then((refreshed) => {
            if (active && initialSeq === selectSeqRef.current) {
              applyNonFilterState(refreshed, initialFilterSeq);
            }
          })
          .catch(() => {
            // Keep app usable offline when Trade2 / poe.ninja cannot be reached.
          });
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Failed to load workspace.");
        }
      });
    return () => {
      active = false;
    };
  }, [api, applyNonFilterState]);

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
    const nextFilterSeq = ++filterSeqRef.current;
    confirmedFilterSeqRef.current = nextFilterSeq;
    searchSeqRef.current += 1;
    confirmedFiltersRef.current = {};
    latestFiltersRef.current = {};
    deletedFilterKeysRef.current.clear();
    setActionError(null);
    setDrawerKey(null);
    setSearchingKey(null);
    setSearchError(null);
    try {
      const nextState = await api.selectProfile(profileId);
      if (seq === selectSeqRef.current) {
        confirmedFiltersRef.current = nextState.slotFilters;
        latestFiltersRef.current = nextState.slotFilters;
        setState(nextState);
        setTradeKey("");
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to switch profile.");
      }
    }
  };

  const handleCreateProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const startSeq = selectSeqRef.current;
    setProfileBusy(true);
    setProfileError(null);
    try {
      const nextState = await api.createProfile({
        name: profileName,
        league: profileLeague
      });
      if (startSeq === selectSeqRef.current) {
        selectSeqRef.current += 1;
        const nextFilterSeq = ++filterSeqRef.current;
        confirmedFilterSeqRef.current = nextFilterSeq;
        searchSeqRef.current += 1;
        confirmedFiltersRef.current = nextState.slotFilters;
        latestFiltersRef.current = nextState.slotFilters;
        deletedFilterKeysRef.current.clear();
        setState(nextState);
        setProfileName("");
        setProfileLeague(DEFAULT_LEAGUE);
        setProfileOpen(false);
        setDrawerKey(null);
        setSearchingKey(null);
        setSearchError(null);
        setTradeKey("");
      }
    } catch (err: unknown) {
      if (startSeq === selectSeqRef.current) {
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
    const startedFilterSeq = filterSeqRef.current;
    const result = await api.importSnapshot(state.activeProfileId, rawInput);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      applyNonFilterState(result.state, startedFilterSeq);
    }
    return { ok: true };
  };

  const handleSaveTargetBuild = async (
    input: SaveTargetBuildInput
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const result = await api.saveTargetBuild(state.activeProfileId, input);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      applyNonFilterState(result.state, startedFilterSeq);
    }
    return { ok: true };
  };

  const handleSaveBundle = async (input: SaveMilestoneBundleInput): Promise<void> => {
    if (!state) {
      throw new Error("Workspace is still loading.");
    }
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const nextState = await api.saveMilestoneBundle(state.activeProfileId, input);
    if (seq === selectSeqRef.current) {
      applyNonFilterState(nextState, startedFilterSeq);
    }
  };

  const handleDeleteBundle = async (bundleId: string): Promise<void> => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.deleteMilestoneBundle(state.activeProfileId, bundleId);
      if (seq === selectSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to remove Milestone Bundle.");
      }
    }
  };

  const handleRefreshMarketData = async () => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    setRefreshingRates(true);
    setActionError(null);
    try {
      const nextState = await api.refreshMarketData(state.activeProfileId, true);
      if (seq === selectSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to refresh Trade2 / poe.ninja data."
        );
      }
    } finally {
      setRefreshingRates(false);
    }
  };

  const handleSearchSlot = async (upgradeKey: string, force: boolean) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const searchSeq = ++searchSeqRef.current;
    setSearchingKey(upgradeKey);
    setSearchError(null);
    try {
      const nextState = await api.searchSlotListings(state.activeProfileId, upgradeKey, force);
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        setSearchError(err instanceof Error ? err.message : "Trade2 search failed.");
      }
    } finally {
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        setSearchingKey(null);
      }
    }
  };

  const restoreConfirmedSlotFilter = useCallback((upgradeKey: string) => {
    const confirmed = confirmedFiltersRef.current[upgradeKey];
    const nextLatest = { ...latestFiltersRef.current };
    if (confirmed) {
      nextLatest[upgradeKey] = confirmed;
    } else {
      delete nextLatest[upgradeKey];
    }
    latestFiltersRef.current = nextLatest;
    setState((prev) => {
      if (!prev) return prev;
      const restored = { ...prev.slotFilters };
      if (confirmed) {
        restored[upgradeKey] = confirmed;
      } else {
        delete restored[upgradeKey];
      }
      return { ...prev, slotFilters: restored };
    });
  }, []);

  const handleSaveSlotFilter = (
    upgradeKey: string,
    patch: Partial<SlotFilterConfig>,
    fallbackFilter: SlotFilterConfig
  ) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const filterSeq = ++filterSeqRef.current;
    const baseFilter =
      latestFiltersRef.current[upgradeKey] ??
      confirmedFiltersRef.current[upgradeKey] ??
      fallbackFilter;
    const nextFilter: SlotFilterConfig = {
      ...baseFilter,
      ...patch,
      minStats: patch.minStats
        ? { ...baseFilter.minStats, ...patch.minStats }
        : baseFilter.minStats,
      weights: patch.weights
        ? { ...baseFilter.weights, ...patch.weights }
        : baseFilter.weights,
      upgradeKey
    };
    deletedFilterKeysRef.current.delete(upgradeKey);
    latestFiltersRef.current = { ...latestFiltersRef.current, [upgradeKey]: nextFilter };
    setState((prev) =>
      prev
        ? {
            ...prev,
            slotFilters: {
              ...prev.slotFilters,
              [upgradeKey]: nextFilter
            }
          }
        : prev
    );
    void api
      .saveSlotFilter(state.activeProfileId, nextFilter)
      .then((nextState) => {
        if (seq !== selectSeqRef.current) return;
        if (filterSeq > confirmedFilterSeqRef.current) {
          confirmedFilterSeqRef.current = filterSeq;
          confirmedFiltersRef.current = nextState.slotFilters;
        }
        if (filterSeq === filterSeqRef.current) {
          latestFiltersRef.current = nextState.slotFilters;
          setState(nextState);
        }
      })
      .catch((err: unknown) => {
        if (seq === selectSeqRef.current && filterSeq === filterSeqRef.current) {
          restoreConfirmedSlotFilter(upgradeKey);
          setActionError(err instanceof Error ? err.message : "Failed to save Trade filter.");
        }
      });
  };

  const handleResetSlotFilter = (upgradeKey: string) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const filterSeq = ++filterSeqRef.current;
    const nextLatest = { ...latestFiltersRef.current };
    delete nextLatest[upgradeKey];
    latestFiltersRef.current = nextLatest;
    deletedFilterKeysRef.current.add(upgradeKey);
    void api
      .resetSlotFilter(state.activeProfileId, upgradeKey)
      .then((nextState) => {
        if (seq !== selectSeqRef.current) return;
        if (filterSeq > confirmedFilterSeqRef.current) {
          confirmedFilterSeqRef.current = filterSeq;
          confirmedFiltersRef.current = nextState.slotFilters;
        }
        if (upgradeKey in nextState.slotFilters) {
          deletedFilterKeysRef.current.delete(upgradeKey);
        }
        if (filterSeq === filterSeqRef.current) {
          latestFiltersRef.current = nextState.slotFilters;
          setState(nextState);
        }
      })
      .catch((err: unknown) => {
        if (seq === selectSeqRef.current && filterSeq === filterSeqRef.current) {
          deletedFilterKeysRef.current.delete(upgradeKey);
          restoreConfirmedSlotFilter(upgradeKey);
          setActionError(err instanceof Error ? err.message : "Failed to reset Trade filter.");
        }
      });
  };

  const handleOpenListings = (item: UpgradeQueueItem) => {
    setDrawerKey(item.key);
    setSearchError(null);
    if (!state?.slotSearchResults[item.key]) {
      void handleSearchSlot(item.key, false);
    } else {
      searchSeqRef.current += 1;
      setSearchingKey(null);
    }
  };

  const handleOpenTradeForSlot = (upgradeKey: string) => {
    setDrawerKey(null);
    setTradeKey(upgradeKey);
    setView("trade");
  };

  void tick;
  const currentTime = now();
  const loading = state === null && !loadError;
  const activeProfile = state?.profiles.find((p) => p.id === state.activeProfileId) ?? null;
  const snapshot = state?.activeSnapshot ?? null;
  const targetBuild = state?.activeTargetBuild ?? null;
  const upgradePlan = state?.upgradePlan ?? null;
  const ageText = loading ? "Loading…" : formatSnapshotAge(snapshot?.importedAt ?? null, currentTime);
  const exaltedPerDivine = state?.economyRates?.exaltedPerDivine ?? null;

  const drawerItem = drawerKey
    ? (upgradePlan?.queue.find((entry) => entry.key === drawerKey) ?? null)
    : null;
  const drawerBundle =
    drawerItem?.bundleId && upgradePlan
      ? (upgradePlan.milestoneBundles.find((b) => b.id === drawerItem.bundleId) ?? null)
      : null;

  const headingTitle =
    view === "plan"
      ? "Next upgrade"
      : view === "character"
        ? "Character"
        : view === "guide"
          ? "Build guide"
          : "Trade search";

  return (
    <div className="planner">
      <header className="bar">
        <div className="line header-inner">
          <div className="brand line">
            <BrandMark />
            <span>PoE 2 Planner</span>
          </div>
          <nav aria-label="Planner views">
            {(
              [
                ["plan", "Upgrade plan"],
                ["trade", "Trade"],
                ["character", "Character"],
                ["guide", "Guide"]
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={view === id ? "page" : undefined}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="tools line">
            {exaltedPerDivine !== null ? (
              <span className="rate-pill" title="poe.ninja economy rate">
                1 Div = {Number(exaltedPerDivine.toFixed(1))} ex
              </span>
            ) : null}
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh economy and Trade2 data"
              title="Refresh economy rates"
              disabled={loading || !state || refreshingRates}
              onClick={() => void handleRefreshMarketData()}
            >
              <Icon name="sync" />
            </button>
            <span className="header-profile">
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
              <Icon name="down" />
            </span>
            <button
              type="button"
              className="quiet"
              disabled={loading || !state}
              onClick={openProfileModal}
            >
              New Profile
            </button>
          </div>
        </div>
      </header>

      <main>
        {actionError ? (
          <div className="error-banner error-banner-row" role="alert">
            <span>{actionError}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActionError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        {loadError ? (
          <div className="error-banner" role="alert">
            {loadError}
          </div>
        ) : null}

        {view !== "trade" ? (
          <div className="heading line spread">
            <h1>{headingTitle}</h1>
            <div className="line sync">
              <span className="muted">{ageText}</span>
              <button
                type="button"
                className="quiet"
                disabled={loading || !state}
                onClick={() => openSyncModal("snapshot")}
              >
                <Icon name="sync" /> Sync PoB2
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <section className="empty-state">
            <h2>Loading workspace…</h2>
          </section>
        ) : view === "trade" ? (
          <TradeEditorView
            upgradePlan={upgradePlan}
            selectedKey={tradeKey}
            slotFilters={state?.slotFilters ?? {}}
            slotSearchResults={state?.slotSearchResults ?? {}}
            searching={searchingKey !== null}
            searchError={searchError}
            onSelectSlot={(key) => {
              searchSeqRef.current += 1;
              setSearchingKey(null);
              setTradeKey(key);
              setSearchError(null);
            }}
            onSaveFilter={handleSaveSlotFilter}
            onResetFilter={handleResetSlotFilter}
            onSearchSlot={(key, force) => void handleSearchSlot(key, force)}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "character" ? (
          <CharacterView
            snapshot={snapshot}
            history={state?.snapshotHistory ?? []}
            hardDeficits={upgradePlan?.hardDeficits ?? []}
            league={activeProfile?.league ?? DEFAULT_LEAGUE}
            now={currentTime}
            onSyncPob2={() => openSyncModal("snapshot")}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "guide" ? (
          <GuideView
            targetBuild={targetBuild}
            bundles={upgradePlan?.milestoneBundles ?? []}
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
            onDeleteBundle={(bundleId) => void handleDeleteBundle(bundleId)}
            onBackToPlan={() => setView("plan")}
          />
        ) : snapshot && targetBuild && upgradePlan ? (
          <UpgradePlanView
            upgradePlan={upgradePlan}
            onOpenListings={handleOpenListings}
            onOpenSteps={(item) => setDrawerKey(item.key)}
            onOpenTrade={handleOpenTradeForSlot}
            onOpenGuide={() => setView("guide")}
          />
        ) : snapshot ? (
          <section className="empty-state">
            <h2>Add a Target Build</h2>
            <p>
              Pair a Target Build PoB2 export with guide URL and notes to generate your
              milestone-gated upgrade plan.
            </p>
            <button type="button" className="action" onClick={() => openSyncModal("target")}>
              Load Target Build <Icon name="arrow" />
            </button>
          </section>
        ) : (
          <section className="empty-state">
            {targetBuild ? (
              <p className="gold">Target saved: {targetBuild.title}</p>
            ) : null}
            <h2>Import your character</h2>
            <p>
              In desktop Path of Building 2, import your character via GGG OAuth, then paste the
              share code or raw XML to track your Snapshot and build requirements locally.
            </p>
            <div className="line" style={{ justifyContent: "center" }}>
              <button type="button" className="action" onClick={() => openSyncModal("snapshot")}>
                <Icon name="sync" /> Sync PoB2
              </button>
              {!targetBuild ? (
                <button type="button" className="quiet" onClick={() => openSyncModal("target")}>
                  Load Target Build
                </button>
              ) : null}
            </div>
          </section>
        )}

        <footer>
          {targetBuild && view !== "guide" ? (
            <button type="button" onClick={() => setView("guide")}>
              <Icon name="book" /> {targetBuild.title}
            </button>
          ) : (
            <span>POE2Planner · Local OS AppData SQLite</span>
          )}
          <span>Read-only Trade2 · Manual purchases</span>
        </footer>
      </main>

      <ListingDrawer
        open={drawerItem !== null}
        item={drawerItem}
        bundle={drawerBundle}
        filter={drawerItem ? (state?.slotFilters[drawerItem.key] ?? null) : null}
        searchResult={drawerItem ? (state?.slotSearchResults[drawerItem.key] ?? null) : null}
        searching={drawerItem !== null && searchingKey === drawerItem.key}
        searchError={searchError}
        onClose={() => setDrawerKey(null)}
        onSearch={(key, force) => void handleSearchSlot(key, force)}
        onEditFilters={handleOpenTradeForSlot}
      />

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
